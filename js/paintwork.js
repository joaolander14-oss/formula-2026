// Acabamentos de pintura: como cada um brilha, reflete, molha, seca, suja e risca. Sem three.js (testa no Node).

// base: aparência seca e limpa · wet: aparência encharcada · hold: quanto segura água/sujeira/risco
export const FINISHES = {
  metalica: {
    name: 'Metálica', about: 'Flocos de metal sob verniz liso. Na chuva a água vira gotas que escorrem.',
    base: { roughness: 0.42, metalness: 0.55, clearcoat: 1, clearcoatRoughness: 0.025, env: 1, flakes: 0.16, tint: 1 },
    wet: { roughness: 0.34, clearcoatRoughness: 0.01, env: 1.25, tint: 0.93 }, drops: 1, dry: 1, dirt: 0.8, scuff: 0.8,
  },
  brilhante: {
    name: 'Brilhante (esmalte)', about: 'Cor sólida e espelhada. Gotas redondas na chuva; seca depressa e suja pouco.',
    base: { roughness: 0.22, metalness: 0.08, clearcoat: 1, clearcoatRoughness: 0.008, env: 1.1, flakes: 0, tint: 1 },
    wet: { roughness: 0.16, clearcoatRoughness: 0.004, env: 1.35, tint: 0.95 }, drops: 1.3, dry: 1.4, dirt: 0.6, scuff: 1,
  },
  acetinada: {
    name: 'Acetinada', about: 'Brilho macio, sem espelho. Molhada, escurece um pouco e passa a brilhar.',
    base: { roughness: 0.48, metalness: 0.35, clearcoat: 0.45, clearcoatRoughness: 0.32, env: 0.75, flakes: 0.08, tint: 1 },
    wet: { roughness: 0.28, clearcoat: 0.85, clearcoatRoughness: 0.08, env: 1.05, tint: 0.8 }, drops: 0.7, dry: 0.8, dirt: 1, scuff: 0.9,
  },
  fosca: {
    name: 'Fosca', about: 'Sem reflexo. Encharca: escurece bastante e ganha brilho de água. Marca sujeira e risco fácil.',
    base: { roughness: 0.82, metalness: 0.12, clearcoat: 0.02, clearcoatRoughness: 0.9, env: 0.3, flakes: 0.05, tint: 1 },
    wet: { roughness: 0.3, clearcoat: 0.7, clearcoatRoughness: 0.12, env: 0.8, tint: 0.58 }, drops: 0.35, dry: 0.45, dirt: 1.8, scuff: 1.6,
  },
  perolada: {
    name: 'Perolada', about: 'Muda de tom conforme o ângulo. Gotas pequenas na chuva.',
    base: { roughness: 0.3, metalness: 0.3, clearcoat: 1, clearcoatRoughness: 0.03, env: 1, flakes: 0.06, tint: 1 },
    wet: { roughness: 0.24, clearcoatRoughness: 0.012, env: 1.2, tint: 0.92 }, drops: 1, dry: 1.1, dirt: 0.8, scuff: 0.9,
    extra: { iridescence: 0.85, iridescenceIOR: 1.35, thickness: [260, 420] },
  },
  camaleao: {
    name: 'Camaleão', about: 'A cor passa de um tom a outro quando o carro vira.',
    base: { roughness: 0.24, metalness: 0.8, clearcoat: 1, clearcoatRoughness: 0.02, env: 1.2, flakes: 0.1, tint: 1 },
    wet: { roughness: 0.18, clearcoatRoughness: 0.01, env: 1.35, tint: 0.9 }, drops: 1, dry: 1.1, dirt: 0.9, scuff: 1,
    extra: { iridescence: 1, iridescenceIOR: 2.1, thickness: [120, 640] },
  },
  candy: {
    name: 'Candy (cor profunda)', about: 'Verniz colorido sobre base prateada: cor escura e viva, flocos fortes no sol.',
    base: { roughness: 0.26, metalness: 0.92, clearcoat: 1, clearcoatRoughness: 0.01, env: 1.35, flakes: 0.42, tint: 0.8 },
    wet: { roughness: 0.2, clearcoatRoughness: 0.006, env: 1.5, tint: 0.72 }, drops: 1.1, dry: 1.2, dirt: 0.7, scuff: 1.2,
  },
  cromada: {
    name: 'Cromada', about: 'Espelho puro. Na chuva embaça e junta gotas; qualquer risco aparece.',
    base: { roughness: 0.04, metalness: 1, clearcoat: 1, clearcoatRoughness: 0.01, env: 1.7, flakes: 0, tint: 1, silver: 0.55 },
    wet: { roughness: 0.17, clearcoatRoughness: 0.05, env: 1.25, tint: 0.9 }, drops: 1.5, dry: 1.3, dirt: 1.1, scuff: 1.8,
  },
  carbono: {
    name: 'Carbono aparente', about: 'A trama do carbono tingida com a cor da equipe, sob resina.',
    base: { roughness: 0.4, metalness: 0.4, clearcoat: 0.8, clearcoatRoughness: 0.08, env: 0.7, flakes: 0, tint: 0.62 },
    wet: { roughness: 0.25, clearcoat: 1, clearcoatRoughness: 0.02, env: 1, tint: 0.45 }, drops: 0.9, dry: 0.9, dirt: 1, scuff: 1.1,
    extra: { weave: true },
  },
};
export const DEFAULT_FINISH = 'metalica';
export const finishOf = id => FINISHES[id] ?? FINISHES[DEFAULT_FINISH];

const clamp = v => Math.max(0, Math.min(1, v));
export const createCondition = () => ({ wet: 0, dirt: 0, scuff: 0 });

// s: { water 0..1, mist 0..1, v (m/s), offTrack, hit (bateu neste passo) }
export function stepCondition(c, id, s, dt) {
  const f = finishOf(id), rain = Math.max(s.water ?? 0, s.mist ?? 0), v = s.v ?? 0;
  if (rain > c.wet) c.wet = clamp(c.wet + dt * 0.35 * rain);
  // secar: o vento ajuda, e cada acabamento solta a água no seu tempo
  else c.wet = Math.max(rain, c.wet - dt * f.dry * (0.012 + v * 0.0006));
  if (s.offTrack && v > 5) c.dirt = clamp(c.dirt + dt * f.dirt * Math.min(v, 60) / 90);
  if (s.water > 0.2) c.dirt = Math.max(0, c.dirt - dt * s.water * 0.06 / f.dirt);   // a chuva lava
  if (s.hit) c.scuff = clamp(c.scuff + 0.18 * f.scuff);
  return c;
}

// a aparência final, misturando seco, molhado, sujo e riscado
export function paintLook(id, c = createCondition()) {
  const f = finishOf(id), out = { ...f.base };
  for (const [k, v] of Object.entries(f.wet)) out[k] += (v - out[k]) * c.wet;
  out.roughness = clamp(out.roughness + c.dirt * 0.45 + c.scuff * 0.3);
  out.clearcoat = Math.max(0.02, out.clearcoat * (1 - 0.6 * c.dirt - 0.45 * c.scuff));
  out.clearcoatRoughness = clamp(out.clearcoatRoughness + c.dirt * 0.5 + c.scuff * 0.35);
  out.metalness = out.metalness * (1 - 0.6 * c.dirt);
  out.env *= 1 - 0.55 * c.dirt - 0.3 * c.scuff;
  out.dirt = c.dirt;
  out.scuff = c.scuff;
  out.drops = c.wet > 0.15 ? f.drops * Math.min(1, (c.wet - 0.15) * 2) : 0;
  return out;
}
