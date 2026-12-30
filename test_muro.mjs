// node test_muro.mjs — bater no muro nunca anula a volta nem dá aviso (PISTA=monaco...)
import assert from 'node:assert';
import { buildTrack } from './js/track.js';
import { createCar, stepCar, createTimer, stepTimer } from './js/physics.js';
import { createLimits } from './js/limits.js';

const track = buildTrack(), S = track.samples, limits = createLimits(track), dt = 1 / 120;
let hits = 0;
const bad = [];
for (let start = 100; start < track.length - 400; start += 60) {
  for (const side of [-1, 1]) {
    for (const angle of [0.1, 0.3, 0.7]) {
      limits.reset();
      const i = Math.floor(start / track.step), p = S[i], car = createCar(track), timer = createTimer();
      const heading = p.heading - side * angle;   // apontado para o muro
      Object.assign(car, { x: p.x, z: p.z, y: p.y, index: i, s: p.s, heading, course: heading, v: 55 });
      timer.lap = 1;
      let walled = false;
      for (let k = 0; k < 120 * 8; k++) {
        // bate e depois o piloto endireita o carro, acelerando
        const here = S[car.index];
        const err = Math.atan2(Math.sin(here.heading - car.heading), Math.cos(here.heading - car.heading));
        stepCar(car, { throttle: 1, brake: 0, steer: walled ? Math.max(-1, Math.min(1, -err * 2 + car.lateral * 0.1)) : 0, boost: false, aero: false }, track, dt);
        walled ||= car.walled;
        const e = limits.step(car, dt);
        stepTimer(timer, car, track, dt, e?.verdict ? e : null);
        if (walled && e?.verdict && e.advantage) { bad.push([Math.round(start), side, angle, +e.gain.toFixed(2)]); break; }
        if (!walled && e?.verdict) break;   // saiu sem tocar em muro nenhum: outra história
      }
      if (walled) hits++;
    }
  }
}
assert(hits > 20, 'poucas batidas para valer: ' + hits);
assert.equal(bad.length, 0, 'batidas punidas: ' + JSON.stringify(bad.slice(0, 8)) + ` (${bad.length})`);
console.log(`muro OK · ${hits} batidas, nenhuma punida`);
