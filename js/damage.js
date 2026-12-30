// Peças que quebram, por batida ou por passar do limite de temperatura (sem three.js).
import { WHEELS, INFO } from './thermal.js';

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const BODY = {
  wingF: 'Asa dianteira', wingR: 'Asa traseira', floor: 'Assoalho', sideL: 'Radiador esq.',
  sideR: 'Radiador dir.', engine: 'Motor', exhaust: 'Escapamento',
};

export function createDamage() {
  const no = () => Object.fromEntries(WHEELS.map(w => [w, false]));
  return { hp: Object.fromEntries(Object.keys(BODY).map(k => [k, 1])), tyre: no(), wheel: no(), brake: no(), seen: new Set(), events: [] };
}

function hurt(d, id, amount) {
  if (!(amount > 0) || d.hp[id] <= 0) return;
  d.hp[id] = Math.max(0, d.hp[id] - amount);
  if (d.hp[id] === 0) d.events.push({ id, name: BODY[id] });
}

const NAMES = { tyre: 'Pneu', wheel: 'Roda', brake: 'Freio' };
function lose(d, kind, w) {
  if (d[kind][w]) return;
  d[kind][w] = true;
  d.events.push({ id: kind + w, name: `${NAMES[kind]} ${w}` });
}

// speed: velocidade do choque em m/s; front: +1 bateu de frente, -1 de traseira; side: +1 pela esquerda, -1 pela direita
export function applyImpact(d, { speed, front, side }) {
  if (speed < 6) return;   // encostada: só raspa
  const k = (speed - 6) / 14;
  if (front > 0.5) hurt(d, 'wingF', k * 1.3);
  else if (front < -0.5) { hurt(d, 'wingR', k * 1.2); hurt(d, 'exhaust', k * 0.7); }
  else { hurt(d, side > 0 ? 'sideL' : 'sideR', k * 1.1); hurt(d, 'floor', k * 0.7); }
  const w = (front >= 0 ? 'D' : 'T') + (side >= 0 ? 'E' : 'D');
  if (Math.abs(side) > 0.25) {
    if (speed > 28) lose(d, 'wheel', w);
    else if (speed > 13) lose(d, 'tyre', w);
  }
  if (speed > 30) { hurt(d, 'wingF', front > 0 ? 1 : 0); hurt(d, 'floor', 0.5); hurt(d, side > 0 ? 'sideL' : 'sideR', 0.6); }
  if (speed > 45) hurt(d, 'engine', 1);
}

// peças que passaram do limite do material
export function applyMelted(d, melted) {
  for (const id of melted) {
    if (d.seen.has(id)) continue;
    d.seen.add(id);
    const w = id.slice(-2);
    if (id.startsWith('tyre')) lose(d, 'tyre', w);
    else if (id.startsWith('disc')) lose(d, 'brake', w);
    else if (id.startsWith('rim')) lose(d, 'wheel', w);
    else if (id in d.hp) hurt(d, id, 1);
    else if (INFO[id]) d.events.push({ id, name: INFO[id].name });
  }
}

// o que o estrago faz com o carro
export function effects(d) {
  const fx = { grip: 1, down: 1, power: 1, brake: 1, pull: 0, vmax: Infinity };
  for (const w of WHEELS) {
    const left = w[1] === 'E' ? 1 : -1;
    if (d.wheel[w]) { fx.grip *= 0.55; fx.vmax = Math.min(fx.vmax, 22); fx.pull -= left * 0.16; }
    else if (d.tyre[w]) { fx.grip *= 0.72; fx.vmax = Math.min(fx.vmax, 45); fx.pull -= left * 0.07; }
    if (d.brake[w]) fx.brake *= 0.75;
  }
  const lost = id => 1 - d.hp[id];
  fx.down *= (1 - 0.35 * lost('wingF')) * (1 - 0.35 * lost('wingR')) * (1 - 0.25 * lost('floor'));
  fx.grip *= (1 - 0.08 * lost('wingF')) * (1 - 0.06 * lost('wingR'));
  if (d.hp.exhaust <= 0) fx.power *= 0.8;
  if (d.hp.engine <= 0) { fx.power *= 0.12; fx.vmax = Math.min(fx.vmax, 20); }
  // puxa para o lado do pneu estourado (no volante, direita é positivo)
  fx.pull = clamp(fx.pull, -0.3, 0.3);
  return fx;
}

export const broken = d => [
  ...Object.keys(BODY).filter(k => d.hp[k] <= 0).map(k => BODY[k]),
  ...WHEELS.filter(w => d.wheel[w]).map(w => 'Roda ' + w),
  ...WHEELS.filter(w => d.tyre[w] && !d.wheel[w]).map(w => 'Pneu ' + w),
  ...WHEELS.filter(w => d.brake[w]).map(w => 'Freio ' + w),
];
export const isDamaged = d => broken(d).length > 0 || Object.values(d.hp).some(h => h < 1);
