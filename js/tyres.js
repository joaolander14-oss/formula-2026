// Pneus: composto, desgaste e temperatura (sem three.js).
export const COMPOUNDS = {
  soft:   { name: 'Macio', letter: 'M', color: 0xff2d2d, grip: 1.035, life: 0.45, min: 3, heat: 1.3 },
  medium: { name: 'Médio', letter: 'E', color: 0xffd400, grip: 1.0,   life: 0.75, min: 4, heat: 1.0 },
  hard:   { name: 'Duro',  letter: 'D', color: 0xf2f2f2, grip: 0.97,  life: 1.15, min: 5, heat: 0.8 },
  inter:  { name: 'Intermediário', letter: 'I', color: 0x39c24a, grip: 1.0,   life: 0.8,  min: 4, heat: 1.1 },
  wet:    { name: 'Chuva',  letter: 'W', color: 0x2f7bff, grip: 1.0,   life: 1.0,  min: 4, heat: 0.95 },
};
export const WEATHERS = {
  dry:     { name: 'Seco', water: 0, tyre: null },
  drizzle: { name: 'Garoa', water: 0.45, tyre: 'inter' },
  storm:   { name: 'Chuva forte', water: 1, tyre: 'wet' },
};
// aderência de cada tipo com a pista seca, úmida e alagada
const WATER = { slick: [1, 0.62, 0.42], inter: [0.9, 0.84, 0.66], wet: [0.83, 0.79, 0.76] };
export const rainTyre = compound => compound === 'inter' || compound === 'wet';
// a água leva o calor embora: quanto do aquecimento sobra (seco 1, garoa 0,64, chuva forte 0,2)
export const rainHeat = water => 1 - 0.8 * Math.max(0, Math.min(1, water));

function waterGrip(compound, water) {
  const g = WATER[rainTyre(compound) ? compound : 'slick'];
  return water < 0.5 ? g[0] + (g[1] - g[0]) * water * 2 : g[1] + (g[2] - g[1]) * (water - 0.5) * 2;
}
// letras usadas na torre de posições: M(acio), m(É)dio e D(uro)
COMPOUNDS.soft.letter = 'S';
COMPOUNDS.medium.letter = 'M';
COMPOUNDS.hard.letter = 'H';

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

export const createTyre = (compound = 'medium') => ({ compound, wear: 0, temp: 75 });

// quantas voltas o composto aguenta, proporcional ao tamanho da corrida
export function lifeLaps(compound, raceLaps) {
  const c = COMPOUNDS[compound];
  return Math.max(c.min, c.life * raceLaps);
}

// load: 0..1 quanto da aderência está em uso; abuse: multiplicador de desgaste (derrapagem, grama)
export function stepTyre(tyre, { distance, load, abuse = 1, water = 0, raceLaps, lapLength }, dt) {
  const c = COMPOUNDS[tyre.compound];
  // pneu de chuva no seco superaquece e acaba rápido
  if ((tyre.compound === 'inter' && water < 0.25) || (tyre.compound === 'wet' && water < 0.7)) abuse *= 3 - 2 * water;
  tyre.wear = clamp(tyre.wear + distance / (lifeLaps(tyre.compound, raceLaps) * lapLength) * (0.45 + 0.8 * load) * abuse, 0, 1);
  const target = 72 + (49 * clamp(load, 0, 1) * c.heat + (abuse > 1 ? 9 : 0)) * rainHeat(water) - water * (rainTyre(tyre.compound) ? 6 : 18);
  // esfria mais depressa do que esquenta: uma reta já alivia o pneu
  const rate = target < tyre.temp ? 0.13 * (1 + water) : 0.09 * c.heat;
  tyre.temp += (target - tyre.temp) * Math.min(1, dt * rate);
}

// multiplicador de aderência: composto × desgaste (com "penhasco" depois de 70%) × temperatura
export function gripFactor(tyre, water = 0, v = 0) {
  const c = COMPOUNDS[tyre.compound];
  const wear = 1 - 0.05 * tyre.wear - Math.max(0, tyre.wear - 0.7) * 0.6;
  const temp = tyre.temp < 82 ? 1 - (82 - tyre.temp) * 0.0018 : tyre.temp > 115 ? 1 - (tyre.temp - 115) * 0.002 : 1;
  // aquaplanagem: liso em pista alagada e rápido
  const float = water > 0.3 && !rainTyre(tyre.compound) && v > 40 ? 1 - Math.min(0.3, (v - 40) * 0.008 * water) : 1;
  return c.grip * wear * temp * waterGrip(tyre.compound, water) * float;
}
