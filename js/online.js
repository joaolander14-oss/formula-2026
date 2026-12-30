// Corrida online de 2 jogadores (PeerJS): sala por código, carro do adversário e toques entre os carros.
// Cada jogador simula o próprio carro e manda onde está; nada aqui usa three.js (testa no Node).
import { locate, heightAt, wrapAngle } from './track.js';

const PREFIX = 'f1-2026-sala-';
const LETTERS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
export const SEND_EVERY = 0.05;   // 20 mensagens por segundo

export const newCode = (random = Math.random) => Array.from({ length: 5 }, () => LETTERS[Math.floor(random() * LETTERS.length)]).join('');
export const cleanCode = text => String(text ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 5);

const ERRORS = {
  'peer-unavailable': 'Sala não encontrada. Confira o código.',
  'network': 'Sem conexão com o servidor de salas. Confira a internet.',
  'server-error': 'O servidor de salas não respondeu. Tente de novo.',
  'browser-incompatible': 'Este navegador não permite jogar online.',
  'webrtc': 'Não foi possível ligar os dois computadores.',
};

// ligação entre os dois: quem cria a sala é o "host"
export function createLink(PeerClass, { onStatus = () => {}, onOpen = () => {}, onData = () => {}, onClose = () => {} } = {}) {
  let peer = null, conn = null;
  const link = { role: null, code: '', connected: false };

  function attach(c) {
    conn = c;
    c.on('open', () => { link.connected = true; onOpen(); });
    c.on('data', data => { if (conn === c && data && typeof data === 'object') onData(data); });
    const gone = () => {
      if (conn !== c) return;
      const was = link.connected;
      conn = null;
      link.connected = false;
      if (link.role === 'guest') { link.leave(); onStatus(was ? 'O dono da sala saiu.' : 'Não foi possível entrar na sala.'); }
      else onStatus('O adversário saiu. A sala continua aberta.');
      onClose();
    };
    c.on('close', gone);
    c.on('error', gone);
  }

  function open(id) {
    link.leave();
    peer = id ? new PeerClass(id) : new PeerClass();
    peer.on('error', e => {
      if (e.type === 'unavailable-id' && link.role === 'host') { link.host(); return; }   // código já em uso: sorteia outro
      onStatus(ERRORS[e.type] ?? 'Erro de conexão.');
      if (link.role === 'guest') link.leave();
      onClose();
    });
    return peer;
  }

  link.host = (code = newCode()) => {
    open(PREFIX + code);
    Object.assign(link, { role: 'host', code });
    onStatus('Criando a sala...');
    peer.on('open', () => onStatus(`Sala criada. Passe o código ${code} para o outro jogador.`));
    peer.on('connection', c => {
      if (conn) { c.on('open', () => c.close()); return; }   // sala cheia
      attach(c);
    });
  };
  link.join = code => {
    open();
    Object.assign(link, { role: 'guest', code });
    onStatus('Procurando a sala...');
    peer.on('open', () => attach(peer.connect(PREFIX + code, { reliable: true })));
  };
  link.send = message => { if (link.connected) conn.send(message); };
  link.leave = () => {
    const old = peer;
    peer = conn = null;
    Object.assign(link, { role: null, code: '', connected: false });
    old?.destroy();
  };
  return link;
}

/* ---------- o carro do adversário ---------- */

const num = (v, limit = 1e5) => (Number.isFinite(v) ? Math.max(-limit, Math.min(limit, v)) : 0);

// o que se manda sobre o próprio carro
export const snapshot = (car, lap) => ({
  t: 's', x: car.x, z: car.z, course: car.course, heading: car.heading, v: car.v, steer: car.steer, aero: car.aero,
  lap, compound: car.tyre.compound, pit: !!car.inPit,
  damage: car.damage && { hp: car.damage.hp, tyre: car.damage.tyre, wheel: car.damage.wheel, brake: car.damage.brake },
});

export function createRival() {
  return { seen: false, age: 0, x: 0, z: 0, y: 0, heading: 0, course: 0, v: 0, steer: 0, aero: 0, pitch: 0, roll: 0, index: -1, s: 0, lateral: 0, lap: 0, compound: 'medium', pit: false, damage: null, rumble: 0, net: null };
}

// o que vem de fora é conferido antes de usar
export function receive(rival, m, compounds) {
  rival.net = { x: num(m.x), z: num(m.z), course: num(m.course, 100), heading: num(m.heading, 100), v: Math.max(0, num(m.v, 120)) };
  rival.steer = num(m.steer, 1);
  rival.aero = num(m.aero, 1);
  rival.lap = Math.max(0, Math.floor(num(m.lap, 999)));
  if (Object.hasOwn(compounds, m.compound)) rival.compound = m.compound;
  rival.pit = m.pit === true;
  const d = m.damage;
  rival.damage = d && typeof d.hp === 'object' && typeof d.tyre === 'object' && typeof d.wheel === 'object'
    ? { hp: { ...d.hp }, tyre: { ...d.tyre }, wheel: { ...d.wheel }, brake: { ...d.brake } } : null;
  rival.age = 0;
}

// entre uma mensagem e outra o carro segue em frente e é puxado para a posição certa
export function stepRival(rival, track, dt) {
  const n = rival.net;
  if (!n) return;
  rival.age += dt;
  const ahead = Math.min(rival.age, 0.35);
  const x = n.x + Math.sin(n.course) * n.v * ahead, z = n.z + Math.cos(n.course) * n.v * ahead;
  const jump = !rival.seen || Math.hypot(x - rival.x, z - rival.z) > 15;
  const k = jump ? 1 : 1 - Math.exp(-dt * 14);
  if (!jump) { rival.x += Math.sin(n.course) * n.v * dt; rival.z += Math.cos(n.course) * n.v * dt; }
  rival.x += (x - rival.x) * k;
  rival.z += (z - rival.z) * k;
  rival.heading += wrapAngle(n.heading - rival.heading) * k;
  rival.course = n.course;
  rival.v = n.v;
  const loc = locate(track, rival.x, rival.z, rival.seen && !jump ? rival.index : -1);
  rival.index = loc.index;
  rival.s = loc.s;
  rival.lateral = loc.lateral;
  rival.y = heightAt(track, loc.s);
  rival.pitch = Math.atan(track.samples[loc.index].slope);
  rival.seen = true;
}

// metros andados desde a largada (antes de cruzar a linha a primeira vez, é negativo)
export function progress(lap, s, length) {
  if (lap > 0) return (lap - 1) * length + s;
  return s > length / 2 ? s - length : s;
}

// toque entre os carros: cada um afasta só o seu
export function bump(car, rival, track, state, dt) {
  state.wait = Math.max(0, (state.wait ?? 0) - dt);
  if (!rival.seen || rival.pit || car.inPit) return false;
  let ds = rival.s - car.s;
  ds -= Math.round(ds / track.length) * track.length;
  const dl = rival.lateral - car.lateral;
  if (Math.abs(ds) > 5 || Math.abs(dl) > 1.9) return false;
  const p = track.samples[car.index];
  const push = (1.9 - Math.abs(dl)) / 2 * (dl >= 0 ? -1 : 1) * Math.min(1, dt * 30);
  car.x += p.nx * push;
  car.z += p.nz * push;
  const behind = ds > 0, closing = behind ? car.v - rival.v : rival.v - car.v;
  if (closing > 6 && state.wait === 0) {
    const f = behind ? 1 : -1, side = dl * (p.nx * Math.cos(car.heading) - p.nz * Math.sin(car.heading)) / 1.9;
    const size = Math.hypot(f, side);
    car.impact = { speed: closing, front: f / size, side: side / size };
    state.wait = 1.2;
  }
  // quem vem atrás não atravessa o carro da frente
  if (behind && car.v > rival.v && Math.abs(dl) < 1.4) car.v += (rival.v - car.v) * Math.min(1, dt * 8);
  return true;
}
