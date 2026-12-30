// Pit lane ao lado da reta principal (lane negativo = à esquerda, como em Interlagos).
import { TRACK } from './config.js';
// O carro é conduzido sozinho, com limitador de 80 km/h.
export const PIT = { entry: -260, limitStart: -170, limitEnd: 170, exit: 260, lane: -12.5, boxLane: -15.5, wall: 8.5, limit: 80 / 3.6 };

// cada pista pode ter os boxes de outro jeito; wall = distância da mureta até o meio da pista
Object.assign(PIT, TRACK.pit);
PIT.side = Math.sign(PIT.lane);   // -1 à esquerda, 1 à direita

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const smooth = t => { const k = clamp(t, 0, 1); return k * k * (3 - 2 * k); };

// posição relativa à linha de chegada (negativa antes dela)
export const relative = (s, length) => (s > length / 2 ? s - length : s);
export const boxPosition = team => -60 + team * 12;

export function laneOffset(rel) {
  if (rel < PIT.limitStart) return PIT.lane * smooth((rel - PIT.entry) / (PIT.limitStart - PIT.entry));
  if (rel > PIT.limitEnd) return PIT.lane * (1 - smooth((rel - PIT.limitEnd) / (PIT.exit - PIT.limitEnd)));
  return PIT.lane;
}

export function createStop(team, rnd = Math.random) {
  return { box: boxPosition(team), phase: 'in', timer: 2.1 + rnd() * 0.9, elapsed: 0, serviced: false };
}

// avança a parada: devolve a nova velocidade, posição lateral e se os pneus acabaram de ser trocados
export function stepStop(stop, rel, v, lateral, dt) {
  stop.elapsed += dt;
  let changed = false, done = false;
  if (stop.phase === 'in') {
    const ahead = stop.box - rel;
    const approach = rel >= PIT.limitStart ? PIT.limit : Math.sqrt(PIT.limit ** 2 + 2 * 30 * (PIT.limitStart - rel));
    const target = Math.min(approach, Math.sqrt(2 * 9 * Math.max(ahead, 0)) + 1.5);
    v = v > target ? Math.max(target, v - 45 * dt) : Math.min(target, v + 8 * dt);
    if (ahead < 0.8) { v = 0; stop.phase = 'stop'; }
  } else if (stop.phase === 'stop') {
    v = 0;
    stop.timer -= dt;
    if (stop.timer <= 0) { stop.phase = 'out'; changed = true; stop.serviced = true; }
  } else {
    const target = rel < PIT.limitEnd ? PIT.limit : 70;
    v = Math.min(target, v + 9 * dt);
    done = rel >= PIT.exit;
  }
  const nearBox = 1 - smooth((Math.abs(rel - stop.box) - 1) / 9);
  const goal = laneOffset(rel) + (PIT.boxLane - PIT.lane) * nearBox;
  lateral += clamp(goal - lateral, -7 * dt, 7 * dt) * (v > 0.1 ? 1 : 0);
  return { v, lateral, changed, done };
}

/* ---------- parada feita pelo jogador: ele freia, entra, para no box e sai ---------- */

const SERVICE_AT = 4, SERVICE_WIDE = 2.5;   // folga para parar no box (m)

export const createVisit = () => ({ phase: 'out', timer: 0, served: false, fined: false, inLane: false, toBox: 0 });

// na faixa de boxes: do outro lado da mureta, dentro da zona de limite de velocidade
export const inPitLane = (rel, lateral) => rel > PIT.limitStart && rel < PIT.limitEnd && lateral * PIT.side > PIT.wall;

// quanto se pode abrir para o lado dos boxes neste ponto (entrada, faixa e saída)
export function pitReach(rel) {
  if (rel <= PIT.entry - 30 || rel >= PIT.exit + 60) return 0;
  if (rel > PIT.limitStart - 20 && rel < PIT.limitEnd + 20) return Math.abs(PIT.boxLane) + 2.5;
  // a saída fecha devagar, para não espremer o carro no muro
  const fade = rel > PIT.exit ? 1 - smooth((rel - PIT.exit) / 60) : 1;
  return (Math.abs(laneOffset(clamp(rel, PIT.entry, PIT.exit))) + 4.5) * fade;
}

// um passo da visita; devolve o que aconteceu: 'arrive' | 'done' | 'speeding' | null
export function stepVisit(visit, { rel, lateral, v, box, damaged, rnd = Math.random }, dt) {
  visit.inLane = inPitLane(rel, lateral);
  visit.toBox = box - rel;
  if (visit.phase === 'service') {
    visit.timer -= dt;
    if (visit.timer > 0) return null;
    visit.phase = 'out';
    visit.served = true;
    return 'done';
  }
  if (!visit.inLane) {
    if (rel < PIT.entry - 40 || rel > PIT.exit) { visit.served = false; visit.fined = false; }
    return null;
  }
  if (!visit.served && v < 0.6 && Math.abs(visit.toBox) < SERVICE_AT && Math.abs(lateral * PIT.side - Math.abs(PIT.boxLane)) < SERVICE_WIDE) {
    visit.phase = 'service';
    visit.timer = 2.1 + rnd() * 0.9 + (damaged ? 5 : 0);
    return 'arrive';
  }
  if (!visit.fined && v > PIT.limit + 1.4) { visit.fined = true; return 'speeding'; }
  return null;
}
