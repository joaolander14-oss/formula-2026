// piloto de teste: freia, entra nos boxes, para no box, sai e volta à pista (PISTA=monaco node test_pit.mjs)
import { buildTrack, wrapAngle } from './js/track.js';
import { createCar, stepCar } from './js/physics.js';
import { PIT, relative, createVisit, stepVisit, laneOffset, boxPosition } from './js/pit.js';
const track = buildTrack(), L = track.length, dt = 1 / 120, result = [];
for (const team of [0, 5, 10]) {
  const car = createCar(track, PIT.entry - 90); car.v = 30; car.limiter = false;
  const visit = createVisit(), box = boxPosition(team), events = [];
  let hits = 0, off = 0, done = false, worst = 0, served = false;
  for (let t = 0; t < 90; t += dt) {
    const rel = relative(car.s, L);
    const near = r => Math.max(0, Math.min(1, 1 - (Math.abs(r - box) - 4) / 16));
    const way = r => (r < PIT.entry - 60 || r > PIT.exit + 40 ? 0 : laneOffset(Math.max(PIT.entry, Math.min(PIT.exit, r + (r < PIT.limitStart ? 12 : 0))))) + (PIT.boxLane - PIT.lane) * near(r);
    const ahead = 6 + car.v * 0.25;
    const i = (car.index + Math.round(ahead / track.step)) % track.samples.length, p = track.samples[i];
    const l = way(rel + ahead);
    const want = Math.atan2(p.x + p.nx * l - car.x, p.z + p.nz * l - car.z);
    const steer = Math.max(-1, Math.min(1, -wrapAngle(want - car.heading) * 2.5));
    const slowIn = Math.sqrt((PIT.limit - 1) ** 2 + 2 * 8 * Math.max(0, PIT.limitStart - 5 - rel));
    let target = rel < PIT.limitStart ? Math.min(45, slowIn) : rel < PIT.limitEnd ? PIT.limit - 0.8 : 25;
    if (!served && rel < box + 3 && rel > PIT.limitStart - 40) target = Math.min(target, Math.sqrt(2 * 6 * Math.max(0, box - rel - 1)));
    for (let d = 0; d < 80; d += 4) { const k = Math.abs(track.samples[(car.index + Math.round(d / track.step)) % track.samples.length].curv); if (k > 0.012) target = Math.min(target, Math.sqrt(12 / k + 12 * d)); }
    if (visit.phase === 'service') target = 0;
    const input = { throttle: car.v < target - 0.3 ? 0.5 : 0, brake: car.v > target + 0.3 || target < 0.3 ? 1 : 0, steer };
    stepCar(car, input, track, dt);
    if (car.impact) { hits++; worst = Math.max(worst, car.impact.speed); if (process.env.LOG && team === 0) console.log(" batida rel", Math.round(rel), "lat", (car.lateral * PIT.side).toFixed(1), "v", Math.round(car.v), car.impact.speed.toFixed(1), car.onPitWall ? "mureta" : "muro", "alcance", (track.width/2+track.wall-1).toFixed(1)); car.impact = null; }
    if (car.offTrack) off += dt;
    const ev = stepVisit(visit, { rel: relative(car.s, L), lateral: car.lateral, v: car.v, box, rnd: () => 0.5 }, dt);
    if (ev) events.push(ev);
    if (ev === "done") served = true;
    if (served && relative(car.s, L) > PIT.exit + 100) { done = true; break; }
  }
  result.push({ box, eventos: events.join(','), saiu: done, batidas: hits, maisForte: +worst.toFixed(1), foraS: +off.toFixed(1), parou: Math.round(relative(car.s, L)) });
}
console.table(result);
