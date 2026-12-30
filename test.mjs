// node test.mjs — um piloto automático dá voltas e confere física e cronômetro
import { buildTrack, wrapAngle } from './js/track.js';
import { ERS_MODES } from './js/config.js';
import { createCar, stepCar, createTimer, stepTimer, formatTime } from './js/physics.js';

const track = buildTrack(), S = track.samples, n = S.length;
const car = createCar(track), timer = createTimer();
const dt = 1 / 120;
let t = 0, top = 0, off = 0, minBatt = 4e6;

function drive(c) {
  const look = S[(c.index + Math.round((8 + c.v * 0.35) / track.step)) % n];
  const err = wrapAngle(Math.atan2(look.x - c.x, look.z - c.z) - c.heading);
  // velocidade segura para as curvas à frente
  let target = 110;
  for (let d = 0; d < 250; d += 8) {
    const k = Math.abs(S[(c.index + Math.round(d / track.step)) % n].curv);
    if (k > 1e-4) target = Math.min(target, Math.sqrt(16 / k + 2 * 20 * d));
  }
  stepCar(c, {
    throttle: c.v < target ? 1 : 0,
    brake: c.v > target + 1 ? 1 : 0,
    steer: Math.max(-1, Math.min(1, -err * 3)),
    boost: false, aero: true,
  }, track, dt);
}

while (timer.lap < 4 && t < 600) {
  drive(car);
  const lap = timer.lap;
  stepTimer(timer, car, track, dt);
  if (timer.lap !== lap && timer.last) console.log('volta', formatTime(timer.last), timer.message);
  top = Math.max(top, car.v * 3.6);
  minBatt = Math.min(minBatt, car.battery);
  if (car.offTrack) off += dt;
  t += dt;
}
// gasto de bateria em uma volta lançada, por modo
for (const [mode, m] of ERS_MODES.entries()) {
  const c = createCar(track), tm = createTimer();
  c.mode = mode;
  if (m.id === 'recarga') c.battery = 1.2e6;   // começa em 30% para ver quanto carrega
  let start = null, low = 4e6, time = 0;
  while (tm.lap < 2 && time < 400) {
    drive(c);
    stepTimer(tm, c, track, dt);
    if (tm.lap === 1) { start ??= c.battery; low = Math.min(low, c.battery); }
    time += dt;
  }
  console.log(m.name.padEnd(14), 'volta', formatTime(tm.last), 'bateria', Math.round(start / 4e4), '->', Math.round(c.battery / 4e4), '% (mín', Math.round(low / 4e4), '%)');
}

console.log({ pista: Math.round(track.length), zonas: track.zones.map(z => Math.round(z.length)), topKmh: Math.round(top), foraDaPistaS: +off.toFixed(1), desnivel: Math.round(Math.max(...S.map(p => p.y)) - Math.min(...S.map(p => p.y))), bateriaMin: Math.round(minBatt / 4e4), voltas: timer.lap, melhor: formatTime(timer.best) });
if (timer.best === null) { console.error('FALHOU: nenhuma volta válida'); process.exit(1); }
