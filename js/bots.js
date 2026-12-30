// Adversários e sessões em pista, sem three.js (roda no Node).
// Os bots seguem a pista com um perfil de velocidade calculado pela mesma aderência do jogador.
import { CAR } from './config.js';
import { createTyre, stepTyre, gripFactor, WEATHERS } from './tyres.js';
import { heightAt } from './track.js';
import { PIT, relative, createStop, stepStop } from './pit.js';

const G = 9.81;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

export const DIFFICULTY = { facil: 0.835, medio: 0.878, dificil: 0.93 };
// ritmo por tipo de sessão: nos treinos e na corrida há mais combustível
export const SESSION_PACE = { practice: 0.99, quali: 1, race: 0.978 };

export function mulberry(seed) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const gripAt = (v, mu) => mu * (G + 0.5 * CAR.rho * v * v * CAR.downZ / CAR.mass);

// velocidade máxima em cada ponto: limite da curva e depois a frenagem de trás para frente
export function speedProfile(track) {
  const S = track.samples, n = S.length, mu = CAR.mu * 0.98;
  const down = 0.5 * CAR.rho * CAR.downZ / CAR.mass;
  const v = S.map((p, i) => {
    const c = Math.max(...[-1, 0, 1].map(k => Math.abs(S[(i + k + n) % n].curv)));
    const free = c - mu * down;
    return free <= 0 ? 120 : Math.min(120, Math.sqrt(mu * G / free));
  });
  for (let k = 2 * n; k >= 0; k--) {
    const i = k % n, next = v[(i + 1) % n];
    v[i] = Math.min(v[i], Math.sqrt(next * next + 2 * gripAt(next, mu) * 0.86 * track.step));
  }
  return v;
}

function accel(v, zone, extra, slope = 0, grip = 1) {
  const electric = (extra ? 260e3 : 110e3) * clamp((CAR.taperEnd - v) / (CAR.taperEnd - CAR.taperStart), 0, 1);
  const wheel = (CAR.icePower + electric) * CAR.efficiency;
  const traction = Math.min(wheel / Math.max(v, 8), CAR.mass * gripAt(v, CAR.mu) * grip * CAR.tractionLimit * 0.92);
  const drag = 0.5 * CAR.rho * v * v * (zone ? CAR.dragX : CAR.dragZ) + CAR.rolling;
  const a = (traction - drag) / CAR.mass;
  return (a > 0 ? a * CAR.accelScale : a) - G * slope;
}

function pose(e, track) {
  const L = track.length, S = track.samples;
  e.s = ((e.dist % L) + L) % L;
  const f = e.s / track.step, i = Math.floor(f) % S.length, k = f - Math.floor(f);
  const a = S[i], b = S[(i + 1) % S.length];
  e.index = i;
  e.x = a.x + (b.x - a.x) * k + a.nx * e.lat;
  e.z = a.z + (b.z - a.z) * k + a.nz * e.lat;
  e.y = heightAt(track, e.s);
  e.pitch = Math.atan(a.slope);
  e.heading = a.heading + Math.atan2(Math.sin(b.heading - a.heading), Math.cos(b.heading - a.heading)) * k;
}

// opts: { kind: 'practice'|'quali'|'race', drivers, playerId, duration, laps, difficulty, seed }
export function createSession(track, profile, opts) {
  const rnd = mulberry(opts.seed ?? 1);
  const race = opts.kind === 'race';
  const weather = WEATHERS[opts.weather] ?? WEATHERS.dry;
  const session = {
    ...opts, race, rnd, water: weather.water, clock: 0, winnerLaps: null, entries: [],
    pace: DIFFICULTY[opts.difficulty] * SESSION_PACE[opts.kind],
  };
  opts.drivers.forEach((d, pos) => {
    const e = {
      id: d.id, driver: d, player: d.id === opts.playerId,
      v: 0, lat: 0, aero: 0, steer: 0, harvesting: false, otk: false,
      dist: 0, lapStart: null, last: null, best: null, done: false, finish: null, laps: 0,
      offset: (rnd() - 0.5) * 2.4, reaction: 0.12 + rnd() * 0.35, form: 1,
    };
    if (race) {
      e.dist = -(9 + pos * 8);
      e.lat = pos % 2 ? 2.8 : -2.8;
    } else if (!e.player) {
      e.dist = -(40 + rnd() * track.length * 1.4);   // saem em momentos diferentes
      e.v = 45;
    } else {
      e.dist = -30;
    }
    // estratégia: composto de largada, volta da parada e o segundo composto
    const names = ['soft', 'medium', 'hard'];
    const first = opts.compounds?.[d.id] ?? weather.tyre ?? (race ? names[Math.floor(rnd() * 3)] : 'soft');
    e.tyre = createTyre(first);
    e.used = [first];
    e.stops = 0;
    e.penalty = 0;
    e.pit = null;
    if (race && opts.laps >= 5 && !weather.tyre) {
      const at = { soft: 0.4, medium: 0.52, hard: 0.64 }[first] ?? 0.55;
      e.pitLap = Math.max(1, Math.min(opts.laps - 1, Math.round(opts.laps * at + (rnd() - 0.5) * 1.6)));
      e.nextCompound = first === 'hard' ? 'medium' : first === 'soft' ? 'hard' : opts.laps - e.pitLap <= 2 ? 'soft' : 'hard';
    }
    newForm(session, e);
    pose(e, track);
    session.entries.push(e);
  });
  // um ou outro adversário roda durante a corrida (é o que levanta a bandeira amarela)
  session.incidents = !race ? [0.2, 0.5, 0.75].map(f => f * opts.duration + session.rnd() * 10)
    : opts.laps >= 3 ? [0.3, 0.7].map(f => f * opts.laps * track.length / 60 + session.rnd() * 20) : [];
  session.profile = profile;
  return session;
}

function newForm(session, e) {
  e.form = session.pace * e.driver.pace * (1 + (session.rnd() - 0.5) * 0.014);
}

function lineCrossed(session, track, e, before) {
  const L = track.length;
  const line = Math.floor(e.dist / L);
  if (line === Math.floor(before / L) || line < 0) return false;
  // instante exato em que passou pela linha
  const at = session.clock - (e.dist - line * L) / Math.max(e.v, 1);
  if (e.lapStart !== null) {
    e.last = at - e.lapStart;
    const counts = session.race || e.lapStart <= session.duration;
    if (counts && !e.player && (e.best === null || e.last < e.best)) e.best = e.last;
  }
  e.lapStart = at;
  e.laps = line;
  if (session.race && line >= 1 && (line >= session.laps || session.winnerLaps !== null)) {
    session.winnerLaps ??= line;
    e.done = true;
    // obrigação de usar dois compostos: quem não usou leva 30 s
    // com chuva a regra dos dois compostos não vale
    if (session.twoCompounds && !session.water && new Set(e.used).size < 2) e.penalty += 30;
    e.finish = at + e.penalty;
  }
  if (!session.race && at > session.duration) e.done = true;
  return true;
}

// distância até o carro à frente (na pista) e quem é
export function carAhead(session, track, e) {
  const L = track.length;
  let best = null, gap = Infinity;
  for (const o of session.entries) {
    if (o === e || o.done || o.pit) continue;
    const d = ((o.s - e.s) % L + L) % L;
    if (d < gap) { gap = d; best = o; }
  }
  return { car: best, gap };
}

function stepBotStop(session, track, e, dt) {
  const r = stepStop(e.pit, relative(e.s, track.length), e.v, e.lat, dt);
  e.v = r.v;
  e.lat = r.lateral;
  e.dist += e.v * dt;
  e.steer = 0;
  e.aero = 0;
  e.harvesting = false;
  pose(e, track);
  if (r.changed) {
    const compound = e.nextCompound ?? (session.water ? e.tyre.compound : 'medium');
    e.tyre = createTyre(compound);
    e.used.push(compound);
    e.stops++;
  }
  if (r.done) e.pit = null;
}

// car: o carro do jogador (objeto da física) ou null quando ninguém está pilotando
export function stepSession(session, track, dt, car = null) {
  session.clock += dt;
  const L = track.length, limit = track.width / 2 - 1.3;
  if (session.clock > session.incidents?.[0]) {
    session.incidents.shift();
    const running = session.entries.filter(e => !e.player && !e.done && !e.pit);
    const e = running[Math.floor(session.rnd() * running.length)];
    if (e) { e.trouble = session.clock + 6; e.side = session.rnd() < 0.5 ? -1 : 1; }
  }
  const me = session.entries.find(e => e.player);
  if (me && car) {
    const before = me.dist;
    let delta = car.s - me.s;
    delta -= Math.round(delta / L) * L;
    me.dist += delta;
    me.s = car.s; me.lat = car.lateral; me.v = car.v; me.index = car.index;
    if (!me.done && lineCrossed(session, track, me, before)) checkOvertake(session, track, me, car);
  }
  for (const e of session.entries) {
    if (e.done && !session.race) continue;
    if (e.player && car) continue;
    if (session.race && session.clock < e.reaction) continue;
    const before = e.dist;
    if (e.pit) {
      stepBotStop(session, track, e, dt);
      if (!e.done && lineCrossed(session, track, e, before)) newForm(session, e);
      continue;
    }
    let target = session.profile[e.index] * e.form * Math.sqrt(gripFactor(e.tyre, session.water, e.v) * (session.surface?.grip(e.s, e.lat) ?? 1));
    if (e.done) target = Math.min(target, 45);        // volta de desaceleração
    const zone = track.samples[e.index].zone;
    let v = e.v < target ? Math.min(target, e.v + accel(e.v, zone, e.otk, track.samples[e.index].slope, gripFactor(e.tyre, session.water)) * e.form ** 2 * dt)
      : Math.max(target, e.v - 55 * dt);
    let lat = e.offset;
    if (session.clock < e.trouble) { target = 5; lat = e.side * limit; }   // rodou: quase para, no canto da pista
    else if (session.entries.some(o => o !== e && session.clock < o.trouble && ((o.s - e.s) % L + L) % L < 220)) target *= 0.8;   // amarela
    if (session.race && !(session.clock < e.trouble)) {
      const { car: o, gap } = carAhead(session, track, e);
      if (o && gap < 22) {
        const side = Math.abs(e.lat - o.lat);
        const faster = target > o.v + 0.4 || e.v > o.v + 0.4;
        if (faster) lat = clamp(o.lat + (e.lat >= o.lat ? 2.7 : -2.7), -limit, limit);
        if (Math.abs(lat - o.lat) < 2) lat = clamp(o.lat - (o.lat > 0 ? 2.7 : -2.7), -limit, limit);
        if (side < 2 && gap < 14) v = Math.min(v, Math.max(0, o.v + (gap - 6.2) * 0.9));
      }
    }
    e.harvesting = v < e.v - 0.2;
    e.v = v;
    const move = clamp(lat - e.lat, -3.2 * dt, 3.2 * dt) * Math.min(1, e.v / 15);
    e.lat += move;
    e.steer = clamp(track.samples[e.index].curv * 45 + move / dt * 0.05, -1, 1);
    e.aero += clamp((zone && !e.harvesting ? 1 : 0) - e.aero, -dt * 6, dt * 4);
    e.dist += e.v * dt;
    pose(e, track);
    session.surface?.mark(e.s, e.lat, e.harvesting ? 0.03 : 0.006, e.v * dt);
    if (session.race && !e.done) {
      stepTyre(e.tyre, {
        distance: e.v * dt, load: Math.min(1, Math.abs(track.samples[e.index].curv) * e.v * e.v / 30 + (e.harvesting ? 0.6 : 0.1)),
        raceLaps: session.laps, lapLength: L, water: session.water,
      }, dt);
      // entra nos boxes ao passar pela entrada na volta planejada (ou com o pneu no fim)
      const enter = L + PIT.entry, was = ((before % L) + L) % L;
      const wants = (e.pitLap !== undefined && !e.stops && e.laps >= e.pitLap - 1) || (e.tyre.wear > 0.85 && session.laps - e.laps > 1);
      if (!e.done && before > 0 && wants && was < enter && was + e.v * dt >= enter) e.pit = createStop(e.driver.team, session.rnd);
    }
    if (!e.done && lineCrossed(session, track, e, before)) {
      newForm(session, e);
      checkOvertake(session, track, e, null);
    }
  }
  if (session.race) contacts(session, track, car);
}

// modo ultrapassagem: só na corrida, a menos de 1 s do carro da frente, da 2ª volta em diante
function checkOvertake(session, track, e, car) {
  if (!session.race) return;
  const { car: o, gap } = carAhead(session, track, e);
  e.otk = !!o && e.laps >= 1 && gap / Math.max(e.v, 1) < 1;
  if (car) car.overtakeReady = e.otk;
}

function contacts(session, track, car) {
  const L = track.length, list = session.entries.filter(e => !e.done && !e.pit && !(e.player && car?.inPit));
  for (let i = 0; i < list.length; i++) {
    for (let j = i + 1; j < list.length; j++) {
      const a = list[i], b = list[j];
      let d = b.s - a.s;
      d -= Math.round(d / L) * L;
      const side = b.lat - a.lat;
      if (Math.abs(d) > 5 || Math.abs(side) > 1.9) continue;
      const push = (1.9 - Math.abs(side)) / 2 * (side >= 0 ? 1 : -1) * 0.25;
      const rear = d > 0 ? a : b, front = d > 0 ? b : a;
      // batida forte contigo conta como choque: quem vem atrás chegou muito mais rápido
      const me = a.player ? a : b.player ? b : null;
      if (me && car) {
        const other = me === a ? b : a, closing = rear.v - front.v;
        if (closing > 6 && !(session.clock < other.touchUntil)) {
          const p = track.samples[car.index], gap = other.lat - me.lat;
          const left = gap * (p.nx * Math.cos(car.heading) - p.nz * Math.sin(car.heading));
          const f = me === rear ? 1 : -1, l = left / 1.9, n = Math.hypot(f, l);
          car.impact = { speed: closing, front: f / n, side: l / n };
          other.touchUntil = session.clock + 1.2;
        }
      }
      for (const [e, amount] of [[a, -push], [b, push]]) {
        if (e.player && car) {
          const p = track.samples[car.index];
          car.x += p.nx * amount; car.z += p.nz * amount;
          if (e === rear && Math.abs(side) < 1.4) car.v = Math.min(car.v, front.v * 0.985);
        } else {
          e.lat += amount;
          if (e === rear && Math.abs(side) < 1.4) e.v = Math.min(e.v, front.v * 0.985);
        }
      }
    }
  }
}

export function standings(session) {
  const list = [...session.entries];
  if (session.race) {
    return list.sort((a, b) => (b.done - a.done) || (a.done ? b.laps - a.laps || a.finish - b.finish : b.dist - a.dist));
  }
  return list.sort((a, b) => (a.best ?? Infinity) - (b.best ?? Infinity));
}

export function finished(session) {
  if (session.race) return session.entries.every(e => e.done);
  return session.clock >= session.duration && session.entries.every(e => e.done || e.player);
}

// simula até o fim sem piloto humano (o jogador, se não terminou, vira bot só na corrida)
export function fastForward(session, track, car = null) {
  const me = session.entries.find(e => e.player);
  if (me && car && session.race && !me.done) pose(me, track);
  for (let i = 0; i < 100000 && !finished(session); i++) stepSession(session, track, 0.1, null);
}
