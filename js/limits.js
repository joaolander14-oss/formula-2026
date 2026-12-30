// Limite de pista com vantagem: sair não anula a volta sozinho. O trecho até o ponto final da curva
// é comparado com o melhor jeito de fazê-lo por dentro da pista; só há punição se você ganhou tempo.
import { CAR } from './config.js';
import { gripFactor } from './tyres.js';

const G = 9.81;
// quanto da aderência um piloto muito bom usa de verdade (o limite teórico ninguém faz)
const USE = 0.82;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

// o traçado ideal dentro da pista (o mais suave possível) e a curvatura e o comprimento de cada passo dele
export function idealLine(track) {
  const S = track.samples, n = S.length, off = new Float64Array(n);
  const px = i => S[i].x + S[i].nx * off[i], pz = i => S[i].z + S[i].nz * off[i];
  const at = i => (i + n) % n;
  // do grosso para o fino, para as curvas longas assentarem depressa
  for (const [stride, rounds] of [[8, 150], [4, 150], [2, 200], [1, 200]]) {
    for (let r = 0; r < rounds; r++) {
      for (let i = 0; i < n; i++) {
        const a = at(i - 2 * stride), b = at(i - stride), c = at(i + stride), d = at(i + 2 * stride), p = S[i];
        const x = (4 * (px(b) + px(c)) - px(a) - px(d)) / 6, z = (4 * (pz(b) + pz(c)) - pz(a) - pz(d)) / 6;
        const room = track.width / 2 + Math.min(p.kerbW, 0.6) - 0.2;
        const want = (x - p.x) * p.nx + (z - p.z) * p.nz;
        off[i] = clamp(off[i] + (want - off[i]) * 0.6, -room, room);
      }
    }
  }
  const step = new Float64Array(n), curv = new Float64Array(n);
  for (let i = 0; i < n; i++) step[i] = Math.hypot(px(at(i + 1)) - px(i), pz(at(i + 1)) - pz(i));
  for (let i = 0; i < n; i++) {
    const a = at(i - 3), b = at(i + 3);
    const h0 = Math.atan2(px(i) - px(a), pz(i) - pz(a)), h1 = Math.atan2(px(b) - px(i), pz(b) - pz(i));
    const turn = Math.atan2(Math.sin(h1 - h0), Math.cos(h1 - h0));
    const len = (Math.hypot(px(i) - px(a), pz(i) - pz(a)) + Math.hypot(px(b) - px(i), pz(b) - pz(i))) / 2;
    curv[i] = Math.abs(turn) / (len || 1);
  }
  return { step, curv, off };
}

// melhor tempo possível entre duas distâncias, entrando na velocidade v0, sem sair da pista
export function idealTime(track, line, from, to, v0, { tyre = null, water = 0 } = {}) {
  const S = track.samples, n = S.length, ds = track.step;
  const first = Math.floor(from / ds), last = Math.ceil(to / ds), end = last + Math.round(160 / ds);   // olha além, para a próxima freada
  const index = k => ((k % n) + n) % n;
  const mu = v => USE * CAR.mu * (tyre ? gripFactor(tyre, water, v) : 1);
  const grip = v => mu(v) * (G + 0.5 * CAR.rho * v * v * CAR.downZ / CAR.mass);
  const top = 98;
  const corner = k => {
    const c = line.curv[index(k)], m = mu(50), spare = c - m * 0.5 * CAR.rho * CAR.downZ / CAR.mass;
    return spare <= 0 ? top : Math.min(top, Math.sqrt(m * G / spare));
  };
  const drag = (v, zone) => (0.5 * CAR.rho * v * v * (zone ? CAR.dragX : CAR.dragZ) + CAR.rolling) / CAR.mass;
  const limit = [];
  for (let k = first; k <= end; k++) limit.push(corner(k));
  for (let k = end - 1; k >= first; k--) {   // freando para a curva que vem
    const i = k - first, v = limit[i + 1], p = S[index(k)];
    const brake = grip(v) + drag(v) + G * p.slope;
    limit[i] = Math.min(limit[i], Math.sqrt(v * v + 2 * Math.max(2, brake) * line.step[index(k)]));
  }
  let v = Math.max(v0, 5), time = 0;
  for (let k = first; k < last; k++) {
    const p = S[index(k)], want = limit[k + 1 - first], len = line.step[index(k)];
    const power = (CAR.icePower + CAR.ersPower * 0.7) * CAR.efficiency;
    let a = Math.min(power / Math.max(v, 8), CAR.mass * grip(v) * CAR.tractionLimit) / CAR.mass - drag(v, p.zone);
    if (a > 0) a *= CAR.accelScale;
    a -= G * p.slope;
    let next = Math.sqrt(Math.max(1, v * v + 2 * a * len));
    if (next > want) next = Math.max(want, Math.sqrt(Math.max(1, v * v - 2 * (grip(v) + drag(v)) * len)));
    const part = (Math.min(to, (k + 1) * ds) - Math.max(from, k * ds)) / ds;   // as pontas contam só o pedaço
    time += part * len / ((v + next) / 2);
    v = next;
  }
  return time;
}

// cada curva vira um trecho com começo (antes da freada) e ponto final (depois da saída), sem um invadir o outro
export function cornerSections(track) {
  const S = track.samples, n = S.length, turns = [];
  let start = null, side = 0;
  for (let i = 0; i <= n; i++) {
    const c = i < n ? S[i].curv : 0, turning = Math.abs(c) > 1 / 220;
    if (start !== null && (!turning || Math.sign(c) !== side)) { turns.push([start, i * track.step]); start = null; }
    if (turning && start === null) { start = i * track.step; side = Math.sign(c); }
  }
  // chicanes (duas viradas quase coladas) ficam juntas, até um tamanho de trecho razoável
  const groups = [];
  for (const [a, b] of turns) {
    if (b - a < 12) continue;   // ondulação do mapa, não é curva
    const prev = groups.at(-1);
    if (prev && a - prev[1] < 35 && b - prev[0] < 220) prev[1] = b;
    else groups.push([a, b]);
  }
  const list = groups.map(([a, b]) => ({ from: Math.max(0, a - 70), to: Math.min(track.length, b + 110) }));
  for (let i = 1; i < list.length; i++) {
    if (list[i].from >= list[i - 1].to) continue;
    const middle = (groups[i - 1][1] + groups[i][0]) / 2;
    list[i - 1].to = list[i].from = middle;
  }
  return list;
}

export function createLimits(track) {
  const L = track.length, line = idealLine(track), sections = cornerSections(track);
  const best = new Map();   // seu melhor tempo limpo em cada trecho
  const paces = [];         // seu ritmo nas últimas passagens limpas (tempo ÷ ideal)
  // o ideal é ajustado ao seu ritmo: sem passagens limpas ainda, supõe 10 % acima
  const pace = () => (paces.length ? clamp([...paces].sort((a, b) => a - b)[paces.length >> 1], 1.03, 1.25) : 1.1);
  let history, clock, dist, pending, lastS, watching, hit;
  const reset = () => { history = []; clock = 0; dist = null; pending = null; lastS = null; watching = null; hit = 0; };
  reset();

  // quando o carro passou pela distância d
  const when = d => {
    for (let i = history.length - 1; i > 0; i--) {
      const a = history[i - 1], b = history[i];
      if (a.d <= d && b.d >= d) {
        const f = (d - a.d) / ((b.d - a.d) || 1);
        return { t: a.t + (b.t - a.t) * f, v: a.v + (b.v - a.v) * f, d };
      }
    }
    return history[0];
  };
  const compare = (from, to, car) => {
    const a = when(from), b = when(to);
    return { time: b.t - a.t, ideal: idealTime(track, line, a.d, to, a.v, { tyre: car.tyre, water: car.water ?? 0 }) };
  };

  // um passo de física; devolve null, { left: true } ao sair ou o veredito no ponto final
  function step(car, dt, inPit = false) {
    clock += dt;
    if (dist === null) dist = car.s;
    else {
      let d = car.s - lastS;
      d -= Math.round(d / L) * L;
      if (Math.abs(d) > 30) { reset(); dist = car.s; }   // o carro foi recolocado: começa de novo
      else dist += d;
    }
    lastS = car.s;
    if (!history.length || dist > history.at(-1).d + 0.5) history.push({ d: dist, t: clock, v: car.v });
    if (history.length > 6000) history.splice(0, 1000);
    if (inPit) { pending = null; watching = null; return null; }
    // bateu no muro: a batida já é o castigo, não há vantagem a julgar
    hit = car.walled ? 3 : Math.max(0, hit - dt);
    if (hit > 0) { pending = null; watching = null; return null; }

    const lap = Math.floor(dist / L) * L, here = dist - lap;
    const section = sections.find(x => here >= x.from && here <= x.to);
    let event = null;
    if (car.offTrack && car.v > 8) {
      if (!pending) {
        const from = lap + (section ? section.from : here - 80);
        const to = Math.min(lap + (section ? section.to : here + 150), lap + L - 3);   // decide antes da linha de chegada
        pending = { from: Math.max(from, history[0].d), to: Math.max(to, Math.min(dist + 60, lap + L - 1)) };
        event = { left: true };
      } else pending.to = Math.max(pending.to, Math.min(dist + 60, Math.floor(pending.to / L) * L + L - 1));
    }
    if (dist > (history.at(-1)?.d ?? -Infinity) && ((pending && dist >= pending.to) || (watching && dist >= watching.to))) history.push({ d: dist, t: clock, v: car.v });
    if (pending && dist >= pending.to) {
      const { time, ideal } = compare(pending.from, pending.to, car);
      const own = best.get(Math.round(pending.from % L)) ?? 0;
      // referência: o melhor jeito por dentro da pista no seu ritmo, ou o seu melhor limpo se ele for mais folgado
      const reference = Math.max(ideal * pace(), Math.min(own, ideal * 1.25));
      event = { verdict: true, advantage: reference - time > 0.1, gain: reference - time, time, reference };
      pending = null; watching = null;
    }
    // passagens limpas viram a sua referência
    if (!pending) {
      if (section && !watching) watching = { from: lap + section.from, to: lap + section.to };
      if (watching && dist >= watching.to) {
        if (history[0].d <= watching.from) {
          const t = when(watching.to).t - when(watching.from).t, key = Math.round(watching.from % L);
          if (t > 0.5 && t < (best.get(key) ?? Infinity)) best.set(key, t);
          const ideal = idealTime(track, line, watching.from, watching.to, when(watching.from).v, { tyre: car.tyre, water: car.water ?? 0 });
          if (t > 0.5 && t < ideal * 1.6) { paces.push(t / ideal); if (paces.length > 15) paces.shift(); }
        }
        watching = null;
      }
    } else watching = null;
    return event;
  }

  return { step, reset: () => reset(), sections, line, get pending() { return !!pending; } };
}
