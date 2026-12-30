// node test_weekend.mjs — simula os dois formatos de fim de semana e confere as regras
import { buildTrack } from './js/track.js';
import { speedProfile, createSession, fastForward, standings, DIFFICULTY } from './js/bots.js';
import { createWeekend, sessionList, currentSession, participants, finishSession } from './js/weekend.js';
import { formatTime } from './js/physics.js';

const track = buildTrack(), profile = speedProfile(track);
const assert = (ok, msg) => { if (!ok) { console.error('FALHOU:', msg); process.exit(1); } };

for (const difficulty of Object.keys(DIFFICULTY)) {
  const w = createWeekend({ sprint: false, laps: 5, difficulty, team: 0, seed: 3 });
  const s = createSession(track, profile, { kind: 'quali', drivers: w.drivers, duration: 240, difficulty });
  fastForward(s, track);
  const t = standings(s).map(e => e.best);
  console.log(difficulty.padEnd(8), 'pole', formatTime(t[0]), 'último', formatTime(t[21]));
}

for (const sprint of [false, true]) {
  const w = createWeekend({ sprint, laps: 6, difficulty: 'medio', team: 2, seed: 9 });
  while (currentSession(w)) {
    const info = currentSession(w), drivers = participants(w);
    const s = createSession(track, profile, { ...info, drivers, difficulty: w.difficulty, seed: w.seed + w.index, twoCompounds: info.id === 'GP' && info.laps >= 5 });
    fastForward(s, track);
    const order = standings(s);
    if (info.kind === 'race') {
      const moved = order.filter((e, i) => drivers[i].id !== e.id).length;
      console.log(info.id.padEnd(4), 'voltas', info.laps, 'trocaram de posição', moved, 'vencedor', order[0].driver.name, 'tempo', formatTime(order[0].finish), 'último +', (order[21].finish - order[0].finish).toFixed(1), 'voltas', order[21].laps);
      const stops = order.reduce((a, e) => a + e.stops, 0);
      console.log('     paradas', stops, 'punidos', order.filter(e => e.penalty).length, 'desgaste máx', Math.max(...order.map(e => e.tyre.wear)).toFixed(2));
      assert(order.every(e => e.done), 'alguém não terminou');
      if (info.id === 'GP') assert(order.every(e => e.stops >= 1 && !e.penalty), 'bot sem parada obrigatória');
    } else {
      console.log(info.id.padEnd(4), drivers.length, 'carros, melhor', formatTime(order[0].best), 'sem tempo:', order.filter(e => e.best === null).length);
      assert(order.every(e => e.best !== null), 'bot sem tempo');
    }
    if (info.kind === 'quali') assert(drivers.length === [22, 16, 10][info.part - 1], 'corte errado');
    finishSession(w, s);
  }
  assert(sessionList(w).length === (sprint ? 9 : 7), 'número de sessões');
  assert(new Set(w.grids.Q).size === 22, 'grid incompleto');
  const total = Object.values(w.points).reduce((a, b) => a + b, 0);
  assert(total === (sprint ? 137 : 101), 'pontos ' + total);
  console.log(sprint ? 'sprint OK' : 'normal OK', '· pontos distribuídos', total);
}
