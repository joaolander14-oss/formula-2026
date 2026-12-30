// Física do carro e cronometragem, sem three.js.
import { CAR, ERS_MODES } from './config.js';
import { locate, heightAt, wrapAngle } from './track.js';
import { PIT, relative, pitReach } from './pit.js';
import { createTyre, stepTyre, gripFactor } from './tyres.js';

const G = 9.81;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

// velocidade máxima (km/h) de cada uma das 8 marchas
export const TOPS = [0, 90, 130, 170, 210, 250, 290, 330, 400];

// câmbio manual: sobe (+1) ou desce (-1); recusa reduzir se o motor fosse passar do giro
export function shift(car, dir) {
  const g = car.gear + dir;
  if (g < 1 || g > 8) return false;
  if (dir < 0 && car.v * 3.6 > TOPS[g] * 1.08) return false;
  car.gear = g;
  return true;
}

// força do motor conforme a marcha: alta demais, o motor "engasga"; no limite do giro, corta
function gearPower(car) {
  const x = car.v * 3.6 / TOPS[car.gear];
  if (x >= 1) return 0;
  return car.gear === 1 ? 1 : clamp((x - 0.25) / 0.4, 0.2, 1);
}

// pedais: o dedo vai de 0 a 100% aos poucos (car.pedals guarda onde o pé está)
export function pressPedals(car, input, dt) {
  const p = car.pedals ??= { throttle: 0, brake: 0 };
  const move = (name, up, down) => { p[name] += clamp(input[name] - p[name], -down * dt, up * dt); };
  move('throttle', 1.25, 7);   // 0,8 s até o fundo
  move('brake', 2.2, 9);       // 0,45 s até o fundo
  return { ...input, throttle: p.throttle, brake: p.brake };
}

export function createCar(track, offset = -30) {
  const n = track.samples.length;
  const i = (Math.round(offset / track.step) % n + n) % n;
  const p = track.samples[i];
  return {
    x: p.x, z: p.z, y: p.y, heading: p.heading, course: p.heading, slip: 0, pitch: Math.atan(p.slope), roll: 0, push: 0, kerb: 0, rumble: 0, air: 0, lift: 0, onSausage: false, sausageHits: 0, water: 0, v: 0, steer: 0, yawRate: 0,
    battery: CAR.battery, aeroX: false, aero: 0, power: 0, gear: 1, rpm: 4000,
    mode: 1, overtakeReady: true, overtake: 0,
    tyre: createTyre(), raceLaps: 10, pit: null,
    index: i, s: p.s, lateral: 0, offTrack: false, boosting: false, harvesting: false,
  };
}

// batida: conta a velocidade com que se chegou contra o muro, só no primeiro toque
function crash(car, direction, key) {
  const hit = car.v * Math.cos(car.course - direction);
  if (!car[key] && hit > 2) {
    car.impact = { speed: hit, front: Math.cos(direction - car.heading), side: Math.sin(direction - car.heading) };
    car.v *= Math.max(0.2, 1 - hit / 45);
  }
  car[key] = true;
}

// zebra salsicha: distância do meio dela até a borda do asfalto, e meia largura do carro
export const SAUSAGE = { at: 1.55, halfCar: 0.95 };

// input: { throttle 0..1, brake 0..1, steer -1..1 (direita +), boost, aero (pedido de modo X) }
export function stepCar(car, input, track, dt) {
  const { throttle, brake, steer, boost } = input;
  const here = track.samples[car.index];
  car.walled = false;   // encostou em muro neste passo

  car.aeroX = !!(input.aero && here.zone && brake < 0.05);
  car.aero += clamp((car.aeroX ? 1 : 0) - car.aero, -dt * 6, dt * 4);
  const fx = car.damageFx;   // o que está quebrado
  const CdA = CAR.dragZ + (CAR.dragX - CAR.dragZ) * car.aero;
  const ClA = (CAR.downZ + (CAR.downX - CAR.downZ) * car.aero) * (fx?.down ?? 1);

  const surface = car.offTrack ? 0.55 : 1;
  const q = 0.5 * CAR.rho * car.v * car.v;
  const water = car.water ?? 0;
  // tinta molhada da zebra é sabão; no seco ela só agarra um pouco menos
  const paint = 1 - car.kerb * (0.08 + 0.3 * water);
  // no fundo do vale o carro é esmagado contra o chão, na crista ele fica leve
  const weight = G + clamp(car.v * car.v * here.vcurv, -4, 6);
  // surfaceGrip: pista já gasta pelos pneus que passaram ali
  // no ar (depois da zebra salsicha) o pneu quase não segura
  const grip = (car.air > 0.03 ? 0.25 : 1) * CAR.mu * surface * (fx?.grip ?? 1) * (car.surfaceGrip ?? 1) * paint * gripFactor(car.tyre, water, car.v) * (weight + q * ClA / CAR.mass);   // m/s² disponíveis

  // energia elétrica
  const mode = ERS_MODES[car.mode];
  if (input.overtake && car.overtakeReady) {
    car.overtakeReady = false;
    car.overtake = CAR.overtakeTime;
    car.battery = Math.min(CAR.battery, car.battery + CAR.overtakeBonus);
  }
  car.overtake = Math.max(0, car.overtake - dt);
  const full = boost || car.overtake > 0;   // potência elétrica total
  const corner = Math.abs(here.curv) > 1 / 300;
  const from = car.overtake > 0 ? CAR.overtakeTaper : CAR.taperStart;
  const taper = clamp((CAR.taperEnd - car.v) / (CAR.taperEnd - from), 0, 1);
  // fora do Boost, os modos não gastam bateria no meio da curva (só Classificação)
  const share = full ? 1 : corner && mode.deploy < 1 ? 0 : mode.deploy;
  let electric = 0;
  if (throttle > 0 && brake === 0 && car.battery > 0) {
    electric = Math.min(CAR.ersPower * share * taper * throttle, car.battery / dt);
  }
  car.boosting = !!boost && electric > 0;
  let harvest = 0, drain = 0;   // drain: potência que o motor a combustão cede à bateria
  if (car.v > 8) {
    if (brake > 0) harvest = CAR.harvestBrake;
    else if (throttle === 0) harvest = mode.lift;
    else if (!full && electric === 0) {
      harvest = (corner ? mode.corner : mode.full) * throttle;
      if (!corner) drain = harvest;
    }
  }
  car.harvesting = harvest > 0 && car.battery < CAR.battery;
  if (!car.harvesting) drain = 0;
  car.battery = clamp(car.battery - electric * dt + harvest * dt, 0, CAR.battery);
  car.power = electric;

  // longitudinal
  const gearing = car.manual ? gearPower(car) : 1;
  const wheelPower = (CAR.icePower * throttle + electric - drain) * gearing * CAR.efficiency * (fx?.power ?? 1);
  // derrapando (ou pedindo curva demais) o pedal continua em 100%, mas rende menos
  const slide = car.slide ?? 0;
  const traction = Math.min(wheelPower / Math.max(car.v, 8), CAR.mass * grip * CAR.tractionLimit) * (1 - 0.4 * slide);
  const drag = q * CdA + CAR.rolling + (car.offTrack ? 2500 + car.v * 90 : 0);
  let a = (traction - drag) / CAR.mass;
  if (a > 0) a *= CAR.accelScale;
  a -= brake * grip * (fx?.brake ?? 1) * (1 - 0.35 * slide) + G * here.slope;   // subida freia, descida embala
  // marcha baixa demais para a velocidade: o motor segura o carro
  if (car.manual) a -= clamp((car.v * 3.6 / TOPS[car.gear] - 1) * 60, 0, 12);
  car.v = Math.max(0, car.v + a * dt);
  // limitador dos boxes: corta a força ao chegar em 80 (frear é com você)
  if (car.limiter && car.v > PIT.limit) car.v = Math.min(car.v, Math.max(PIT.limit, car.v - Math.max(0, a) * dt));
  if (fx && car.v > fx.vmax) car.v = Math.max(fx.vmax, car.v - 18 * dt);   // arrastando peça, não passa disso

  // direção: o volante pede uma curva, o pneu limita (subesterço)
  const wheel = clamp(steer + (fx?.pull ?? 0) * clamp(car.v / 15, 0, 1), -1, 1);
  // o volante gira aos poucos: depressa em baixa velocidade, devagar em alta; voltar ao centro é mais rápido
  const turning = 2.8 - 1.8 * clamp((car.v - 8) / 70, 0, 1);
  const back = Math.abs(wheel) < Math.abs(car.steer) || wheel * car.steer < 0;
  const travel = turning * (back ? 1.8 : 1) * dt;
  car.steer += clamp(wheel - car.steer, -travel, travel);
  // quanto mais devagar, mais o volante vira (até o dobro abaixo de 18 km/h)
  const lock = CAR.maxSteer * (1 + clamp((40 - car.v) / 35, 0, 1));
  const want = car.v * Math.tan(car.steer * lock) / CAR.wheelbase;
  const latLimit = grip * (brake > 0 ? 1 - 0.35 * brake : 1);
  const limit = latLimit / Math.max(car.v, 1);
  // o volante pede mais do que a aderência dá: o carro abre a curva em vez de rodar
  // no seco o bico não passa do que o pneu segura (sai de frente); na chuva a traseira ainda escapa um pouco
  const spare = 1 + 0.15 * water;
  car.yawRate = clamp(want, -limit * spare, limit * spare);
  // no sistema x/z do three.js, virar à direita diminui o ângulo
  car.heading -= car.yawRate * dt;
  // course é para onde o carro anda de fato; ele persegue o bico só até onde a aderência deixa
  let slip = wrapAngle(car.course - car.heading);
  if (car.v < 3 || Math.abs(slip) > 1.2) slip = 0;
  slip = clamp(slip, -0.55, 0.55);
  const follow = clamp(slip * (18 - 13 * water), -limit * 1.1, limit * 1.1);
  car.course = car.heading + slip - follow * dt;
  car.slip = slip;
  car.sliding = car.v > 14 && (Math.abs(slip) > 0.14 + 0.02 * water || Math.abs(want) > limit * 1.8);
  if (car.sliding) car.v = Math.max(0, car.v - (2 + Math.abs(slip) * 14) * dt);
  // quanto o carro está escorregando agora (0 a 1)
  const loose = car.v > 14 ? Math.max((Math.abs(slip) - 0.06) / 0.18, (Math.abs(want) / Math.max(limit, 1e-3) - 1.8) * 0.5) : 0;
  car.slide = clamp(loose, 0, 1);
  car.x += Math.sin(car.course) * car.v * dt;
  car.z += Math.cos(car.course) * car.v * dt;

  // zebra: a rampa empurra o carro de volta para a pista, tanto mais quanto mais inclinada
  const ramp = track.samples[car.index], side = Math.sign(car.lateral);
  const out = Math.abs(car.lateral) - (track.width / 2 - 0.9);
  const on = ramp.kerb > 0 && out > 0 && out < ramp.kerbW + 1.4 && car.v > 2;
  car.kerb = on ? clamp(out / 1.2, 0, 1) : 0;
  // quanto mais inclinada e quanto mais fundo na zebra, mais forte o empurrão
  const depth = on ? 1 + clamp((out - 1.2) / 1.5, 0, 1) : 0;
  car.push += car.kerb * depth * G * Math.sin(ramp.kerb) * 4.5 * dt;
  car.push -= car.push * 3 * dt;
  car.x -= ramp.nx * side * car.push * dt;
  car.z -= ramp.nz * side * car.push * dt;
  car.rumble = car.kerb * clamp(car.v / 30, 0, 1);

  // zebra salsicha: a roda de dentro bate, o carro pula, perde velocidade e aderência
  const over = ramp.sausage !== 0 && car.lateral * ramp.sausage + SAUSAGE.halfCar > track.width / 2 + SAUSAGE.at
    && car.lateral * ramp.sausage < track.width / 2 + SAUSAGE.at + 2.2;
  if (over && !car.onSausage && car.air <= 0 && car.v > 8) {
    car.lift = clamp(car.v * 0.05, 0.7, 2.4);
    car.v *= 0.9;
    car.heading += ramp.sausage * clamp(car.v / 60, 0.2, 1) * 0.035;   // a traseira chacoalha
    car.sausageHits++;
  }
  car.onSausage = over;
  if (car.air > 0 || car.lift > 0) {
    car.lift -= G * dt;
    car.air = Math.max(0, car.air + car.lift * dt);
    if (car.air === 0) car.lift = 0;
  }
  if (over || car.air > 0) car.rumble = 1;

  let loc = locate(track, car.x, car.z, car.index);
  // mureta dos boxes: não dá para atravessar, nem de um lado nem do outro
  const rel = relative(loc.s, track.length);
  let touching = false;
  if (rel > PIT.limitStart + 10 && rel < PIT.limitEnd - 10) {
    // u cresce para o lado dos boxes
    const side = PIT.side, u = loc.lateral * side, inside = car.lateral * side < PIT.wall;
    const limit = inside ? PIT.wall - 0.9 : PIT.wall + 0.9;
    touching = inside ? u > limit - 0.4 : u < limit + 0.4;
    if (inside ? u > limit : u < limit) {
      const p = track.samples[loc.index], fix = (limit - u) * side;
      car.x += p.nx * fix; car.z += p.nz * fix;
      const dir = inside ? side : -side;   // para que lado fica a mureta
      crash(car, Math.atan2(p.nx * dir, p.nz * dir), 'onPitWall');
      car.walled = true;
      car.v *= Math.max(0, 1 - 1.5 * dt);
      loc = locate(track, car.x, car.z, loc.index);
    }
  }
  if (!touching) car.onPitWall = false;
  car.index = loc.index;
  car.s = loc.s;
  car.lateral = loc.lateral;
  // limite de pista: fora só quando mais da metade do carro (o meio dele) passa da zebra, ou do asfalto onde não há zebra
  // a faixa, a entrada e a saída dos boxes também são pista
  const pitting = loc.lateral * PIT.side > 0 && loc.lateral * PIT.side <= pitReach(relative(loc.s, track.length));
  car.offTrack = !pitting && Math.abs(loc.lateral) > track.width / 2 + ramp.kerbW;
  car.y = heightAt(track, loc.s) + (on ? clamp(Math.abs(loc.lateral) - track.width / 2 + 0.4, 0, ramp.kerbW) * Math.tan(ramp.kerb) * 0.85 : 0);
  const here2 = track.samples[loc.index];
  car.y += car.air;
  car.pitch = Math.atan(here2.slope * Math.cos(car.heading - here2.heading)) + clamp(car.lift * 0.03, -0.05, 0.07);
  car.roll = -side * car.kerb * ramp.kerb * 0.5;

  // pneus: esquentam e gastam conforme o quanto são exigidos
  const load = clamp(Math.max(Math.abs(car.yawRate) * car.v / grip, brake, throttle * 0.3), 0, 1);
  stepTyre(car.tyre, {
    distance: car.v * dt, load, abuse: car.offTrack ? 2.5 : car.sliding ? 2.2 : 1,
    raceLaps: car.raceLaps, lapLength: track.length, water,
  }, dt);

  // muro
  let wall = track.width / 2 + track.wall - 1;
  const where = relative(loc.s, track.length);
  if (Math.sign(loc.lateral) === PIT.side) wall = Math.max(wall, pitReach(where));
  if (Math.abs(loc.lateral) > wall) {
    const p = track.samples[loc.index], excess = loc.lateral - Math.sign(loc.lateral) * wall;
    car.x -= p.nx * excess; car.z -= p.nz * excess;
    crash(car, Math.atan2(p.nx * Math.sign(loc.lateral), p.nz * Math.sign(loc.lateral)), 'onWall');
    car.walled = true;
    // onde o muro vem antes do limite (ruas), bater nele não é sair da pista
    if (wall <= track.width / 2 + ramp.kerbW + 0.05) car.offTrack = false;
    car.v *= Math.max(0, 1 - 2.5 * dt);
  } else if (Math.abs(loc.lateral) < wall - 0.4) car.onWall = false;

  // marcha (no automático) e giro do motor
  const kmh = car.v * 3.6;
  let g = car.gear;
  if (!car.manual) for (g = 1; g < 8 && kmh > TOPS[g];) g++;
  car.gear = g;
  car.rpm = 6000 + 6000 * clamp((kmh - TOPS[g - 1] * 0.75) / (TOPS[g] - TOPS[g - 1] * 0.75), 0, 1);
  return car;
}

export function createTimer() {
  return { lap: 0, time: 0, last: null, best: null, sector: 0, sectors: [], valid: true, prevS: null, message: '' };
}

// verdict: resultado de js/limits.js; sair da pista só anula a volta se deu vantagem
export function stepTimer(t, car, track, dt, verdict = null) {
  const s = car.s, L = track.length;
  if (t.lap > 0) t.time += dt;
  if (verdict?.advantage && t.lap > 0) t.valid = false;
  if (t.prevS !== null) {
    const crossed = t.prevS > L * 0.8 && s < L * 0.2;
    if (crossed) {
      // só conta volta completa se passou pelos 3 setores
      if (t.lap > 0 && t.sector === 2) {
        t.sectors[2] = t.time - t.sectors[0] - t.sectors[1];
        t.last = t.time;
        if (t.valid && (t.best === null || t.time < t.best)) t.best = t.time;
        t.message = t.valid ? 'volta' : 'anulada';
      }
      if (t.lap === 0 || t.sector === 2) t.lap++;
      car.overtakeReady = true;   // um uso por volta
      t.time = 0; t.sector = 0; t.valid = true;
    } else if (t.lap > 0 && t.sector < 2) {
      const mark = L * (t.sector + 1) / 3;
      if (t.prevS < mark && s >= mark) {
        t.sectors[t.sector] = t.time - (t.sector ? t.sectors[0] : 0);
        t.sector++;
      }
    }
  }
  t.prevS = s;
}

export function formatTime(t) {
  if (t === null || t === undefined) return '-:--.---';
  const ms = Math.round(t * 1000);
  return `${Math.floor(ms / 60000)}:${String(Math.floor(ms / 1000) % 60).padStart(2, '0')}.${String(ms % 1000).padStart(3, '0')}`;
}
