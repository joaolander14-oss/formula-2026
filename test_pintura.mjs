// node test_pintura.mjs — cada acabamento se comporta de um jeito
import assert from 'node:assert';
import { FINISHES, createCondition, stepCondition, paintLook } from './js/paintwork.js';

const run = (id, s, seconds, c = createCondition()) => { for (let t = 0; t < seconds; t += 0.1) stepCondition(c, id, s, 0.1); return c; };
for (const id of Object.keys(FINISHES)) {
  const dry = paintLook(id), soaked = run(id, { water: 1, v: 40 }, 20), wet = paintLook(id, soaked);
  assert(soaked.wet > 0.95, id + ' molha');
  assert(wet.drops > 0 && dry.drops === 0, id + ' gotas');
  assert(wet.tint < dry.tint, id + ' escurece molhado');
  assert(run(id, { water: 0, v: 60 }, 120, soaked).wet === 0, id + ' seca');
  const muddy = run(id, { offTrack: true, v: 50 }, 3);
  assert(muddy.dirt > 0 && paintLook(id, muddy).env < dry.env, id + ' suja e perde brilho');
  assert(run(id, { water: 1, v: 40 }, 60, muddy).dirt < 0.05, id + ' a chuva lava');
  for (const look of [dry, wet, paintLook(id, run(id, { hit: true }, 1))]) for (const v of Object.values(look)) assert(Number.isFinite(v) && v >= 0, id);
}
assert(paintLook('cromada').roughness < paintLook('fosca').roughness);
const m = run('fosca', { water: 1 }, 20), g = run('brilhante', { water: 1 }, 20);
assert(1 - paintLook('fosca', m).tint > 1 - paintLook('brilhante', g).tint, 'fosca escurece mais');
assert(run('fosca', { v: 60 }, 8, m).wet > run('brilhante', { v: 60 }, 8, g).wet, 'fosca demora mais a secar');
assert(run('fosca', { offTrack: true, v: 50 }, 1).dirt > run('brilhante', { offTrack: true, v: 50 }, 1).dirt, 'fosca suja mais');
console.log(`pintura OK · ${Object.keys(FINISHES).length} acabamentos`);
