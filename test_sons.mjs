// node test_sons.mjs — todos os sons e equipes, com um áudio de mentira
import assert from 'node:assert';
import { TEAMS } from './js/config.js';
import { TEAM_SOUNDS, MODE_VOICES } from './js/sfx.js';
import { createAudio } from './js/audio.js';

const param = () => new Proxy({ value: 0 }, { get: (o, k) => (k in o ? o[k] : (v, t) => {
  if (k === 'exponentialRampToValueAtTime') assert(v > 0, 'rampa exponencial precisa ser > 0');
  if (typeof v === 'number') assert(Number.isFinite(v), k + ' recebeu ' + v);
}), set: (o, k, v) => ((o[k] = v), true) });
const node = () => new Proxy({}, { get: (o, k) => {
  if (k in o) return o[k];
  if (['gain', 'frequency', 'Q', 'playbackRate', 'pan', 'threshold', 'ratio', 'detune'].includes(k)) return (o[k] = param());
  if (k === 'connect') return target => target;
  if (['start', 'stop'].includes(k)) return () => {};
  return undefined;
} });
const ctx = {
  currentTime: 0, sampleRate: 8000, destination: node(),
  createBuffer: (_, n) => { const data = new Float32Array(n); return { getChannelData: () => data }; },
  createGain: node, createBiquadFilter: node, createOscillator: node, createBufferSource: node,
  createDynamicsCompressor: node, createWaveShaper: node, createStereoPanner: node,
};

assert.deepEqual(Object.keys(TEAM_SOUNDS), TEAMS.map(t => t.id), 'uma voz para cada equipe');
assert.equal(new Set(Object.values(TEAM_SOUNDS).map(v => JSON.stringify(v))).size, TEAMS.length);
assert.equal(MODE_VOICES.length, 4);
const audio = createAudio(ctx);
for (const t of TEAMS) {
  audio.setTeam(t.id);
  audio.rev(t.id);
  ctx.currentTime += 2;
  audio.sfx.play('team', t.id);
  audio.update({ rpm: 9000, throttle: 1, v: 60, gear: 5, electric: 1, kerb: 0, mode: 3, overtake: true, limiter: true, aeroX: false }, 0.016);
}
for (const name of audio.sfx.names) { ctx.currentTime += 3; audio.sfx.play(name, name === 'team' ? 'noite' : name === 'pitStop' ? 2.4 : name === 'crash' || name === 'cheer' ? 0.7 : 1); }

const base = { mode: 1, boosting: false, overtake: false, overtakeReady: true, harvesting: false, battery: 1, flag: null, warnings: 0, penalty: 0,
  flats: 0, broken: 0, inPit: false, lap: 1, sector: 0, best: null, position: 5, racing: true, brake: 0, v: 50, rain: 0, stands: false, birds: false, sea: false, city: false };
const heard = [];
const play = audio.sfx.recipes;
for (const name of audio.sfx.names) { const f = play[name]; play[name] = a => { heard.push(name); f(a); }; }
let s = { ...base };
const step = change => { ctx.currentTime += 6; s = { ...s, ...change }; heard.length = 0; audio.sfx.watch(s, 0.016); return heard.join(); };
step({});
for (const mode of [0, 2, 3, 1]) assert(step({ mode }).includes('mode' + mode), 'som do modo ' + mode);
assert(step({ boosting: true }).includes('boostOn'));
assert(step({ boosting: false }).includes('boostOff'));
assert(step({ overtake: true }).includes('overtakeOn'));
assert(step({ battery: 0.1 }).includes('batteryLow'));
assert(step({ battery: 0 }).includes('batteryEmpty'));
assert(step({ battery: 1 }).includes('batteryFull'));
assert(step({ flag: 'yellow' }).includes('yellow'));
assert(step({ warnings: 1 }).includes('warning'));
assert(step({ penalty: 5 }).includes('penalty'));
assert(step({ flats: 1 }).includes('puncture'));
assert(step({ position: 4 }).includes('gainPlace'));
step({ stands: true, birds: true, sea: true, city: true, rain: 1 });
heard.length = 0;
for (let i = 0; i < 300; i++) { ctx.currentTime += 0.2; audio.sfx.watch(s, 0.2); }
s = { ...s, rain: 0 };
for (let i = 0; i < 100; i++) { ctx.currentTime += 0.2; audio.sfx.watch(s, 0.2); }
for (const name of ['airHorn', 'bird', 'wave', 'gull', 'cityHorn', 'thunder']) assert(heard.includes(name), 'ambiente: ' + name);
audio.field.update([{ team: 'glacial', dist: 10, side: -0.5, closing: 20, rpm: 9000 }, { team: 'vulcano', dist: 30, side: 1, closing: -5, rpm: 8000 }], 1);
audio.sfx.watch(null);
console.log(`sons OK · ${audio.sfx.names.length} sons e ${TEAMS.length} motores`);
