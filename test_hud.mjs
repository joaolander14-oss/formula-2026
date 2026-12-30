// node test_hud.mjs — o HUD atravessa voltas e setores sem erro
import assert from 'node:assert';
const el = () => new Proxy({ style: { setProperty() {}, getPropertyValue: () => '1' }, classList: { toggle() {} }, children: [] }, {
  get: (o, k) => (k in o ? o[k] : ['setAttribute', 'append'].includes(k) ? () => {} : k === 'querySelector' ? () => el() : undefined),
});
const byId = new Map();
Object.assign(globalThis, {
  document: { getElementById: id => byId.get(id) ?? byId.set(id, el()).get(id), createElement: el },
  addEventListener() {}, innerWidth: 1280, innerHeight: 800,
});
byId.set('secbars', Object.assign(el(), { children: [el(), el(), el()] }));
byId.set('leds', Object.assign(el(), { children: [el(), el()] }));
const { createHud } = await import('./js/hud.js');
const hud = createHud();
const car = { s: 0, v: 50, rpm: 9000, gear: 5, battery: 1e6, tyre: { compound: 'medium' } };
const timer = { lap: 0, time: 0, last: null, best: null, sector: 0, sectors: [], valid: true, message: '' };
const frame = change => { Object.assign(timer, change); hud.update({ car, timer, input: null, thermal: null, lost: [] }); };
frame({});
for (let lap = 1; lap <= 3; lap++) {
  frame({ lap, sector: 0, last: lap > 1 ? 90 : null, best: lap > 1 ? 90 : null, message: 'volta', sectors: lap > 1 ? [30, 30, 30] : [] });
  frame({ sector: 1, time: 30, sectors: [30] });
  frame({ sector: 2, time: 60, sectors: [30, 30], valid: lap !== 2 });
}
assert.equal(byId.get('lap').textContent, 3);
console.log('hud OK');
