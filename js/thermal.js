// Temperatura de cada peça do carro, conforme o material dela (sem three.js, para rodar no Node).
// cores: temperaturas (°C) em que a peça aparece vermelha, laranja, amarela e branca.
// limit: ponto em que o material derrete ou se desfaz.
import { rainHeat } from './tyres.js';

export const MATERIALS = {
  borracha: { name: 'Borracha',         limit: 155,  cores: [110, 120, 130, 155] },   // muda por composto (TYRES)
  carbono:  { name: 'Carbono-carbono',  limit: 1200, cores: [500, 750, 950, 1150] },   // acima disso o disco se desfaz
  magnesio: { name: 'Magnésio',         limit: 650,  cores: [220, 330, 450, 580] },
  inconel:  { name: 'Inconel',          limit: 1350, cores: [500, 700, 850, 1100] },
  fibra:    { name: 'Fibra de carbono', limit: 200,  cores: [90, 125, 155, 185] },
  titanio:  { name: 'Titânio',          limit: 1650, cores: [350, 550, 750, 1000] },
};

// cada composto tem a sua escala: [fica vermelho, laranja, amarelo, estoura] em °C
export const TYRES = {
  soft:   { cores: [105, 115, 125, 145], limit: 145 },
  medium: { cores: [110, 120, 130, 155], limit: 155 },
  hard:   { cores: [118, 128, 138, 165], limit: 165 },
  inter:  { cores: [100, 109, 118, 132], limit: 132 },
  wet:    { cores: [90, 99, 108, 120], limit: 120 },
};
export const BURST_TIME = 4;   // segundos acima do limite até estourar
export const tyreScale = car => TYRES[car?.tyre?.compound] ?? TYRES.medium;

// rodas na ordem em que o modelo as cria: dianteira direita e esquerda, traseira direita e esquerda
export const WHEELS = ['DD', 'DE', 'TD', 'TE'];
const part = (id, name, material, start) => ({ id, name, material, start });
export const PARTS = [
  ...WHEELS.flatMap(w => [
    part('tyre' + w, 'Pneu ' + w, 'borracha', 75),
    part('disc' + w, 'Disco ' + w, 'carbono', 250),
    part('rim' + w, 'Aro ' + w, 'magnesio', 60),
  ]),
  part('exhaust', 'Escapamento', 'inconel', 250),
  part('engine', 'Tampa do motor', 'fibra', 45),
  part('sideL', 'Radiador esq.', 'fibra', 40),
  part('sideR', 'Radiador dir.', 'fibra', 40),
  part('floor', 'Patins do assoalho', 'titanio', 35),
  part('wingF', 'Asa dianteira', 'fibra', 30),
  part('wingR', 'Asa traseira', 'fibra', 30),
  part('nose', 'Bico e chassi', 'fibra', 30),
  part('halo', 'Halo', 'titanio', 30),
];
export const INFO = Object.fromEntries(PARTS.map(p => [p.id, p]));

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const wrap = a => Math.atan2(Math.sin(a), Math.cos(a));

export function createThermal(car) {
  const temps = Object.fromEntries(PARTS.map(p => [p.id, p.start]));
  for (const w of WHEELS) temps['tyre' + w] = car?.tyre?.temp ?? 75;
  return { temps, over: Object.fromEntries(WHEELS.map(w => [w, 0])), extra: Object.fromEntries(WHEELS.map(w => [w, 0])), melted: new Set(), tyre: car?.tyre, v: car?.v ?? 0, heading: car?.heading ?? 0 };
}

export function stepThermal(state, car, dt) {
  if (!(dt > 0)) return state;
  const t = state.temps, v = car.v ?? 0;
  let accel = (v - state.v) / dt, turn = wrap((car.heading ?? 0) - state.heading) / dt;
  // carro reposicionado (largada, boxes) não é freada nem curva
  if (Math.abs(accel) > 90 || Math.abs(turn) > 5) accel = turn = 0;
  state.v = v;
  state.heading = car.heading ?? 0;
  const pedal = car.brakeInput ?? 1;   // sem freio, a perda de velocidade foi batida
  const braking = pedal > 0 ? clamp((-accel - 8) / 30, 0, 1) : 0, pulling = clamp(accel / 12, 0, 1);
  const damage = car.damage, water = car.water ?? 0;
  const corner = clamp(turn * v / 35, -1, 1);   // positivo: curva para a esquerda
  const to = (id, target, rate) => { t[id] += (target - t[id]) * Math.min(1, dt * rate); };

  // pneus novos (troca nos boxes) chegam na temperatura do jogo de pneus
  const fresh = car.tyre !== state.tyre;
  state.tyre = car.tyre;
  const base = car.tyre?.temp ?? 75;
  WHEELS.forEach((w, i) => {
    const front = i < 2, right = i % 2 === 0;
    const outer = right ? corner : -corner;   // a roda de fora da curva carrega mais peso
    const id = 'tyre' + w;
    // só conta como derrapagem quando o carro anda mesmo de lado, não só com o volante todo virado
    const skid = car.sliding ? clamp((Math.abs(car.slip ?? 0.2) - 0.03) / 0.15, 0.15, 1) : 0;
    const wet = rainHeat(water);   // na chuva tudo esquenta muito menos, conforme a força dela
    const target = base + wet * (8 * outer + (front ? 7 * braking - 2 * pulling : 4 * pulling - 2 * braking + 3 * skid));
    // abuso: derrapar, sair da pista, travar virando e pneu de chuva no seco cozinham a borracha
    const locking = front && pedal > 0.8 && v > 30 && Math.abs(car.steer ?? 0) > 0.35;
    const abuse = skid * (outer > 0.1 ? 5.5 : 3.5) + (car.offTrack && v > 15 ? 2 : 0) + (locking ? 3 : 0);
    state.extra[w] = fresh ? 0 : clamp(state.extra[w] + (abuse * wet - 0.17 * (1 + water) * state.extra[w]) * dt, 0, 45);
    const rainOnDry = car.tyre?.compound === 'wet' || car.tyre?.compound === 'inter' ? 22 * clamp(1 - water * 1.6, 0, 1) * clamp(v / 50, 0, 1) : 0;
    if (fresh) t[id] = base;
    else to(id, target + state.extra[w] + rainOnDry, 0.45);

    const disc = 'disc' + w;
    // frear acelerando cozinha o disco
    if (pedal > 0.2 && (car.throttleInput ?? 0) > 0.2 && v > 15) t[disc] += 170 * pedal * car.throttleInput * (1 - 0.5 * water) * dt;
    if (braking > 0 && v > 15) t[disc] += -accel * v * dt * (front ? 0.24 : 0.17) * (1 + 0.12 * outer) * (1 - 0.5 * water);
    t[disc] -= (t[disc] - 30) * Math.min(1, dt * (0.04 + v * 0.0012) * (1 + 1.5 * water));
    t[disc] = Math.min(t[disc], 1400);
    // o aro pega o calor do freio, devagar
    // rodando sem pneu, o aro arrasta no chão
    to('rim' + w, 30 + 0.36 * t[disc] + 0.2 * t[id] + (damage?.tyre[w] ? 9 * v : 0), 0.2);
  });

  const load = clamp(v / 85 + (accel > 1 ? 0.45 : 0), 0, 1);
  const boost = car.boosting || car.power > 150e3 ? 1 : 0;
  const air = 30 - 12 * water + 25 * (v / 90) ** 2 * rainHeat(water);   // atrito do ar (a chuva refresca)
  to('exhaust', (v < 3 ? 300 : 320 + 660 * load) - 150 * water, 0.9);
  // radiador quebrado: o motor não esfria
  const hotL = damage && damage.hp.sideL < 0.5 ? 1 : 0, hotR = damage && damage.hp.sideR < 0.5 ? 1 : 0;
  to('engine', 45 + 95 * load + 20 * boost + 75 * load * (hotL + hotR) - 22 * water, 0.2);
  to('sideL', 40 + 55 * load + 45 * boost - 8 * corner + 40 * hotL - 24 * water, 0.25);
  to('sideR', 40 + 55 * load + 45 * boost + 8 * corner + 40 * hotR - 24 * water, 0.25);
  to('floor', 35 - 10 * water + (520 * clamp((v - 50) / 45, 0, 1) + (car.rumble > 0 && v > 20 ? 260 : 0)) * rainHeat(water), 0.8);
  to('wingF', air + 4, 0.3);
  to('wingR', air, 0.3);
  to('nose', air + 6 * load, 0.15);
  to('halo', air, 0.2);

  // o pneu não estoura na hora: aguenta alguns segundos acima do limite, e se recupera se você aliviar
  const limit = tyreScale(car).limit;
  for (const w of WHEELS) {
    const id = 'tyre' + w;
    state.over[w] = clamp(state.over[w] + (t[id] >= limit ? dt : -dt * 2), 0, BURST_TIME);
    if (state.over[w] >= BURST_TIME) state.melted.add(id);
  }
  for (const p of PARTS) if (p.material !== 'borracha' && t[p.id] >= MATERIALS[p.material].limit) state.melted.add(p.id);
  return state;
}

// pontos da escala de cor (RGB linear, para somar brilho)
const RED = [0.28, 0.004, 0], ORANGE = [0.55, 0.11, 0], YELLOW = [0.85, 0.55, 0.03], WHITE = [1.25, 1.15, 0.85];
export function glowColor(temp, material, cores = MATERIALS[material].cores) {
  const [red, orange, yellow, white] = cores;
  const stops = [[red, [0, 0, 0]], [red + (orange - red) * 0.55, RED], [orange, ORANGE], [yellow, YELLOW], [white, WHITE]];
  if (temp <= red) return stops[0][1];
  for (let i = 1; i < stops.length; i++) {
    const [b, cb] = stops[i], [a, ca] = stops[i - 1];
    if (temp < b) return ca.map((c, k) => c + (cb[k] - c) * (temp - a) / (b - a));
  }
  return WHITE;
}
