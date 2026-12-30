// node test_online.mjs — sala, mensagens, carro do adversário e toques (sem internet)
import assert from 'node:assert';
import { buildTrack } from './js/track.js';
import { createCar } from './js/physics.js';
import { COMPOUNDS } from './js/tyres.js';
import { createLink, createRival, receive, stepRival, snapshot, progress, bump, newCode, cleanCode } from './js/online.js';

// PeerJS de mentira: entrega as mensagens na hora
const rooms = new Map();
const emitter = () => { const on = {}; return { on: (e, f) => ((on[e] ??= []).push(f)), emit: (e, ...a) => (on[e] ?? []).forEach(f => f(...a)) }; };
const queue = [];
const run = () => { while (queue.length) queue.shift()(); };
function pipe() {
  const a = emitter(), b = emitter();
  a.send = m => queue.push(() => b.emit('data', structuredClone(m)));
  b.send = m => queue.push(() => a.emit('data', structuredClone(m)));
  a.close = b.close = () => queue.push(() => { a.emit('close'); b.emit('close'); });
  return [a, b];
}
class Peer {
  constructor(id) { Object.assign(this, emitter()); this.id = id; this.conns = []; if (id) rooms.set(id, this); queue.push(() => this.emit('open')); }
  connect(id) {
    const [mine, theirs] = pipe(), other = rooms.get(id);
    this.conns.push(mine);
    queue.push(() => {
      if (!other) return this.emit('error', { type: 'peer-unavailable' });
      other.conns.push(theirs);
      other.emit('connection', theirs);
      theirs.emit('open'); mine.emit('open');
    });
    return mine;
  }
  destroy() { rooms.delete(this.id); for (const c of this.conns) c.close(); }
}

const log = [], got = [];
const host = createLink(Peer, { onStatus: s => log.push(s), onData: m => got.push(m) });
const guest = createLink(Peer, { onStatus: s => log.push(s) });
host.host('ABCDE'); run();
guest.join('ABCDE'); run();
assert(host.connected && guest.connected, 'os dois conectados');
const third = createLink(Peer);
third.join('ABCDE'); run();
assert(host.connected && !third.connected, 'terceiro fica de fora');
guest.send({ t: 'oi' }); run();
assert.deepEqual(got, [{ t: 'oi' }]);
guest.leave(); run();
assert(!host.connected && host.role === 'host', 'sala continua aberta');
const lost = createLink(Peer, { onStatus: s => log.push(s) });
lost.join('ZZZZZ'); run();
assert(log.includes('Sala não encontrada. Confira o código.') && lost.role === null);
assert.equal(newCode(() => 0), 'AAAAA');
assert.equal(cleanCode(' ab-c de9x'), 'ABCDE');

const track = buildTrack(), L = track.length;
const car = createCar(track, -20), other = createCar(track, -10);
other.v = 50; other.course = other.heading;
const rival = createRival();
receive(rival, snapshot(other, 0), COMPOUNDS);
stepRival(rival, track, 0.016);
assert(rival.seen && Math.abs(progress(0, rival.s, L) - progress(0, car.s, L) - 10) < 3, 'adversário 10 m à frente');
for (let i = 0; i < 10; i++) stepRival(rival, track, 0.016);
assert(progress(0, rival.s, L) > -5, 'continua andando entre as mensagens');
receive(rival, { t: 's', x: 'a', z: NaN, v: 9999, compound: '__proto__', lap: -3, damage: 'x' }, COMPOUNDS);
assert(rival.net.x === 0 && rival.net.v === 120 && rival.compound === 'medium' && rival.lap === 0 && rival.damage === null, 'lixo é filtrado');
assert.equal(progress(1, 100, L), 100);
assert(progress(0, L - 30, L) === -30);
// batida por trás
receive(rival, snapshot({ ...car, v: 10, course: car.heading }, 0), COMPOUNDS);
rival.seen = false; stepRival(rival, track, 0.001);
car.v = 40;
assert(bump(car, rival, track, {}, 1 / 120), 'encostou');
assert(car.impact && car.impact.front > 0.9 && car.v < 40, 'impacto na frente');
console.log('online OK');
