// node test_salsicha.mjs — cortar a chicane de Monza tem que jogar o carro no ar e tirar velocidade
import assert from 'node:assert';
process.env.PISTA = 'italy';
const { buildTrack } = await import('./js/track.js');
const { createCar, stepCar, SAUSAGE } = await import('./js/physics.js');
const track = buildTrack(), S = track.samples;
const marked = S.filter(p => p.sausage);
assert(marked.length > 20, 'zebras marcadas nas chicanes');
const spot = marked[2], input = { throttle: 1, brake: 0, steer: 0, boost: false, aero: false };
const run = offset => {
  const car = createCar(track), d = offset * spot.sausage;
  Object.assign(car, { x: spot.x + spot.nx * d, z: spot.z + spot.nz * d, y: spot.y, index: S.indexOf(spot), s: spot.s, lateral: d, heading: spot.heading, course: spot.heading, v: 40 });
  let top = 0, grip = false;
  for (let i = 0; i < 6; i++) { stepCar(car, input, track, 1 / 120); top = Math.max(top, car.air); }
  return { car, top };
};
const cut = run(track.width / 2 + SAUSAGE.at - 0.4), clean = run(0);
assert.equal(cut.car.sausageHits, 1);
assert(cut.top > 0.02 && cut.car.v < clean.car.v - 2, 'pula e perde velocidade');
assert.equal(clean.car.sausageHits, 0);
for (let i = 0; i < 240; i++) stepCar(cut.car, input, track, 1 / 120);
assert.equal(cut.car.air, 0, 'volta ao chão');
console.log(`salsicha OK · ${marked.length} trechos, altura ${(cut.top * 100).toFixed(0)} cm no começo do pulo`);
