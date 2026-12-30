// node test_vantagem.mjs — sair da pista só pune quando dá vantagem (PISTA=italy, china...)
import assert from 'node:assert';
import { buildTrack, wrapAngle } from './js/track.js';
import { createCar, stepCar, createTimer, stepTimer } from './js/physics.js';
import { createLimits, idealTime } from './js/limits.js';

const track = buildTrack(), S = track.samples, n = S.length, dt = 1 / 120;
const limits = createLimits(track);
const car = createCar(track), timer = createTimer();
function drive(c) {
  const look = S[(c.index + Math.round((8 + c.v * 0.35) / track.step)) % n];
  const err = wrapAngle(Math.atan2(look.x - c.x, look.z - c.z) - c.heading);
  let target = 110;
  for (let d = 0; d < 250; d += 8) {
    const k = Math.abs(S[(c.index + Math.round(d / track.step)) % n].curv);
    if (k > 1e-4) target = Math.min(target, Math.sqrt(16 / k + 2 * 20 * d));
  }
  stepCar(c, { throttle: c.v < target ? 1 : 0, brake: c.v > target + 1 ? 1 : 0, steer: Math.max(-1, Math.min(1, -err * 3)), boost: false, aero: true }, track, dt);
}
let t = 0, verdicts = [], start = null;
while (timer.lap < 3 && t < 600) {
  drive(car);
  const e = limits.step(car, dt);
  if (e?.verdict) verdicts.push(e);
  const lap = timer.lap;
  stepTimer(timer, car, track, dt, e?.verdict ? e : null);
  if (timer.lap !== lap) {
    if (lap === 1) {
      const lapIdeal = idealTime(track, limits.line, 0, track.length, start, { tyre: car.tyre });
      console.log(`volta do piloto ${timer.last.toFixed(2)} s · ideal ${lapIdeal.toFixed(2)} s`);
      assert(lapIdeal < timer.last * 1.02, 'o ideal não pode ser mais lento que o piloto de teste');
      assert(lapIdeal > timer.last * 0.7, 'o ideal não pode ser impossível');
    }
    start = car.v;
  }
  t += dt;
}
assert(verdicts.every(v => !v.advantage), 'volta limpa não pode ser punida: ' + JSON.stringify(verdicts));

// finge uma saída em cada curva: devagar não ganha nada; um atalho muito rápido é pego, e sempre no ponto final
const fake = (section, speed) => {
  limits.reset();
  const middle = (section.from + section.to) / 2;
  let s = Math.max(0, section.from - 100), got = null;
  while (!got && s < section.to + 400) {
    s += speed * dt;
    const e = limits.step({ s: s % track.length, v: speed, offTrack: s > middle - 15 && s < middle + 15, tyre: car.tyre, water: 0 }, dt);
    if (e?.verdict) got = { ...e, at: s };
  }
  return got;
};
let longest = 0;
const wrong = [];
for (const section of limits.sections) {
  if (section.from < 5 || section.to > track.length - 60) continue;   // em cima da linha de chegada
  longest = Math.max(longest, section.to - section.from);
  const slow = fake(section, 12), fast = fake(section, 97);
  if (!slow || slow.advantage || !fast || !fast.advantage) wrong.push([Math.round(section.from), Math.round(section.to), slow?.advantage, fast?.advantage]);
  else if (fast.at > section.to + 80) wrong.push(['tarde', Math.round(section.from), Math.round(fast.at - section.to)]);
}
assert.equal(wrong.length, 0, 'trechos com erro: ' + JSON.stringify(wrong));
assert(longest < 650, 'trecho comprido demais: ' + longest);
console.log(`vantagem OK · ${limits.sections.length} trechos · o maior tem ${Math.round(longest)} m`);
