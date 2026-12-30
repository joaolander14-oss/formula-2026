// node test_rules.mjs — avisos, punições e bandeiras
import assert from 'node:assert';
import { createRules, stepRules, speeding } from './js/rules.js';

const L = 5000, DT = 1 / 60;
const car = () => ({ s: 1000, v: 60, offTrack: false, inPit: false });
const run = (r, ctx, seconds) => { const out = []; for (let t = 0; t < seconds; t += DT) out.push(...stepRules(r, ctx, DT)); return out; };
const base = extra => ({ race: true, length: L, lap: 1, car: car(), others: [], dist: 1000, finishing: false, wet: false, ...extra });

const r = createRules(), ctx = base();
run(r, ctx, 1);
assert.equal(r.flag, 'green');
const cut = { verdict: true, advantage: true, gain: 0.4 };
const leave = () => [...stepRules(r, { ...ctx, verdict: cut }, DT), ...run(r, ctx, 2)];
assert.match(leave()[0].text, /^AVISO 1\/3/);
assert.match(leave()[0].text, /^AVISO 2\/3/);
assert.match(leave()[0].text, /PRETA E BRANCA/);
assert.equal(r.penalty, 0);
assert.equal(leave()[0].penalty, 5);
assert.equal(leave()[0].penalty, 10);
assert.equal(r.penalty, 15);

const quali = createRules(), q = base({ race: false });
const out = () => { const a = stepRules(quali, { ...q, verdict: cut }, DT); run(quali, q, 2); return a[0]; };
assert.match(out().text, /^AVISO 1\/3 · GANHOU 0\.40 s FORA DA PISTA · VOLTA ANULADA/);
out();
assert.match(out().text, /PRETA E BRANCA/);
assert.match(out().text, /NA CORRIDA SERIA \+5 s/);
assert(quali.warnings === 4 && quali.penalty === 0);

assert.match(stepRules(createRules(), { ...base(), verdict: { verdict: true, advantage: false, gain: -1 } }, DT)[0].text, /SEM VANTAGEM/);

const p = createRules();
assert.equal(speeding(p, true).penalty, undefined);
assert.equal(speeding(p, true).penalty, 5);

// carro parado à frente: amarela; passar outro carro nela pede a posição de volta
const y = createRules(), c = base({ others: [{ id: 1, s: 1150, v: 3, dist: 1150 }, { id: 2, s: 1010, v: 40, dist: 1010 }] });
run(y, c, 13);
assert.equal(y.flag, 'yellow');
c.car.s = 1020;
assert.match(run(y, c, 0.1)[0].text, /DEVOLVA/);
assert.equal(run(y, c, 11).find(e => e.penalty)?.penalty, 5);
c.others = [];
run(y, c, 0.1);
assert.equal(y.flag, 'green');

const b = createRules(), bc = base({ others: [{ id: 3, s: 980, v: 70, dist: 1000 + L }] });
run(b, bc, 1);
assert.equal(b.flag, 'blue');
bc.finishing = true;
run(b, bc, 0.1);
assert.equal(b.flag, 'chequered');
console.log('regras OK');
