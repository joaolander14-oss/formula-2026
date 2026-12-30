// Formato do fim de semana: sessões, cortes da classificação, grid e pontos.
import { TEAMS, TEAM_PACE, DRIVER_NAMES, TRACK } from './config.js';
import { mulberry, standings } from './bots.js';

// pistas longas ganham sessões mais longas, para caber a volta de saída e a volta rápida
const time = seconds => Math.round(seconds * (TRACK.sessionScale ?? 1));
const practice = n => ({ id: 'TL' + n, name: 'Treino livre ' + n, kind: 'practice', duration: time(240) });
const quali = (p, n, name, duration) => ({ id: p + n, name: `${name} ${p}${n}`, kind: 'quali', duration: time(duration), block: p, part: n });

const QUALI = [quali('Q', 1, 'Classificação', 240), quali('Q', 2, 'Classificação', 210), quali('Q', 3, 'Classificação', 180)];
const SPRINT_QUALI = [quali('SQ', 1, 'Classificação sprint', 200), quali('SQ', 2, 'Classificação sprint', 180), quali('SQ', 3, 'Classificação sprint', 160)];

export const POINTS = [25, 18, 15, 12, 10, 8, 6, 4, 2, 1];
export const SPRINT_POINTS = [8, 7, 6, 5, 4, 3, 2, 1];
export const ADVANCE = { 1: 16, 2: 10 };   // quantos passam de Q1 e de Q2 (22 carros)

export function sessionList(w) {
  const race = { id: 'GP', name: 'Corrida (Grande Prêmio)', kind: 'race', laps: w.laps, grid: 'Q', points: POINTS };
  if (!w.sprint) return [practice(1), practice(2), practice(3), ...QUALI, race];
  const sprint = { id: 'SPR', name: 'Corrida sprint', kind: 'race', laps: Math.max(2, Math.round(w.laps / 3)), grid: 'SQ', points: SPRINT_POINTS };
  return [practice(1), ...SPRINT_QUALI, sprint, ...QUALI, race];
}

export function createWeekend({ sprint, laps, difficulty, team, weather = 'dry', seed = Date.now() % 100000 }) {
  const rnd = mulberry(seed);
  const drivers = DRIVER_NAMES.map((name, i) => ({
    id: i, name, team: Math.floor(i / 2), pace: TEAM_PACE[Math.floor(i / 2)] * (0.992 + rnd() * 0.016),
  }));
  const playerId = team * 2;
  drivers[playerId] = { ...drivers[playerId], name: 'Você' };
  return { sprint, laps, difficulty, weather, seed, playerId, drivers, index: 0, results: {}, grids: {}, points: {} };
}

export const currentSession = w => sessionList(w)[w.index] ?? null;

// quem corre a sessão atual, já na ordem do grid quando for corrida
export function participants(w) {
  const s = currentSession(w);
  if (s.kind === 'race') return (w.grids[s.grid] ?? w.drivers.map(d => d.id)).map(id => w.drivers[id]);
  if (s.kind === 'quali' && s.part > 1) {
    return w.results[s.block + (s.part - 1)].slice(0, ADVANCE[s.part - 1]).map(r => w.drivers[r.id]);
  }
  return w.drivers;
}

export function finishSession(w, session) {
  const s = currentSession(w);
  w.results[s.id] = standings(session).map(e => ({
    id: e.id, best: e.best, laps: e.laps, time: e.finish, stops: e.stops, penalty: e.penalty,
  }));
  if (s.kind === 'quali' && s.part === 3) {
    // grid: top 10 do Q3, depois os eliminados do Q2 e do Q1
    w.grids[s.block] = [
      ...w.results[s.block + 3],
      ...w.results[s.block + 2].slice(ADVANCE[2]),
      ...w.results[s.block + 1].slice(ADVANCE[1]),
    ].map(r => r.id);
  }
  if (s.kind === 'race') {
    w.results[s.id].forEach((r, i) => { w.points[r.id] = (w.points[r.id] ?? 0) + (s.points[i] ?? 0); });
  }
  w.index++;
}
