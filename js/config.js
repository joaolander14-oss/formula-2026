// Dados do jogo: equipes, regras 2026 e traçado. Tudo editável aqui.
export const TEAMS = [
  { id: 'aurora',   name: 'Aurora GP',       c1: 0xff7a1a, c2: 0x15151a },
  { id: 'vulcano',  name: 'Vulcano Corse',   c1: 0xd3122f, c2: 0xf4f4f4 },
  { id: 'prata',    name: 'Flecha Polar',    c1: 0xb8c4cc, c2: 0x00b8a0 },
  { id: 'touro',    name: 'Cometa Racing',   c1: 0x1b2a6b, c2: 0xffc400 },
  { id: 'verde',    name: 'Esmeralda F1',    c1: 0x0b6b4f, c2: 0xc8f04a },
  { id: 'ipiranga', name: 'Sabiá Motorsport', c1: 0xf5d312, c2: 0x0a7a3b },
  { id: 'azul',     name: 'Maré Azul',       c1: 0x1479e8, c2: 0xff5fa8 },
  { id: 'noite',    name: 'Meia-Noite',      c1: 0x2a1650, c2: 0x9d7bff },
  { id: 'jaguatirica', name: 'Onça Pintada', c1: 0xc98a2b, c2: 0x2b1a0c },
  { id: 'glacial',  name: 'Glacial Works',   c1: 0xdff3ff, c2: 0x1d5f9e },
  { id: 'carmim',   name: 'Carmim Union',    c1: 0x7a0f3a, c2: 0xe8c5a0 },
];

// força de cada equipe (multiplica o ritmo dos bots), na mesma ordem
export const TEAM_PACE = [1.012, 1.01, 1.008, 1.006, 0.999, 0.996, 0.997, 0.993, 0.992, 0.989, 0.987];

// 22 pilotos fictícios, dois por equipe, na ordem de TEAMS
export const DRIVER_NAMES = [
  'Caio Ventura', 'Liam Harker', 'Enzo Bellardi', 'Otto Kranz', 'Nils Aaberg', 'Theo Marchand',
  'Ravi Solano', 'Jonas Vidmar', 'Hugo Lacerda', 'Kenji Arata', 'Duda Sampaio', 'Mateo Quiroga',
  'Sofia Lindqvist', 'Arjun Mehra', 'Luca Ferrante', 'Noa Verhoeven', 'Bento Araújo', 'Iris Kowal',
  'Erik Solheim', 'Yuki Tanabe', 'Marco Duarte', 'Aline Roux',
];

// Regulamento 2026 (valores aproximados): motor ~50/50, asa ativa, bateria.
export const CAR = {
  mass: 800,              // kg (carro + piloto + pouco combustível)
  icePower: 400e3,        // W, motor a combustão
  ersPower: 350e3,        // W, motor elétrico (MGU-K)
  efficiency: 0.92,
  battery: 4e6,           // J utilizáveis
  harvestBrake: 350e3,    // W recuperados freando
  overtakeTime: 9,        // s de duração do modo ultrapassagem
  overtakeBonus: 0.5e6,   // J extras ao ativar
  overtakeTaper: 337 / 3.6, // potência cheia até aqui
  taperStart: 290 / 3.6,  // acima disso o elétrico vai cortando...
  taperEnd: 345 / 3.6,    // ...até zerar aqui
  rho: 1.2,
  dragZ: 1.35,  dragX: 0.9,   // CdA: modo Z (curva) e modo X (reta)
  downZ: 3.8,   downX: 2.2,   // ClA
  mu: 1.7,                // aderência do pneu no asfalto
  rolling: 250,           // N
  accelScale: 0.72,       // suaviza a aceleração sem mudar a velocidade máxima
  tractionLimit: 0.66,    // fração da aderência que vira tração na saída
  wheelbase: 3.4,
  maxSteer: 0.34,         // rad
};

// Modos de energia (teclas 1 a 4).
// deploy: fração do motor elétrico · lift: recarga tirando o pé (W)
// corner: recarga acelerando em curva (W) · full: recarga acelerando na reta (W)
export const ERS_MODES = [
  { id: 'recarga',       name: 'RECARGA',       deploy: 0,    lift: 350e3, corner: 250e3, full: 90e3 },
  { id: 'equilibrado',   name: 'EQUILIBRADO',   deploy: 0.27, lift: 300e3, corner: 250e3, full: 0 },
  { id: 'ataque',        name: 'ATAQUE',        deploy: 0.55, lift: 200e3, corner: 80e3,  full: 0 },
  { id: 'classificacao', name: 'CLASSIFICAÇÃO', deploy: 1,    lift: 150e3, corner: 0,     full: 0 },
];

import { INTERLAGOS } from './interlagos.js';
import { MONACO } from './monaco.js';
import { SILVERSTONE } from './silverstone.js';
import { JEDDAH } from './jeddah.js';
import { SHANGHAI } from './shanghai.js';
import { MADRID } from './madrid.js';
import { SPA } from './spa.js';
import { MONZA } from './monza.js';
import { SPIELBERG } from './spielberg.js';

export const TRACKS = { interlagos: INTERLAGOS, monaco: MONACO, silverstone: SILVERSTONE, jeddah: JEDDAH, china: SHANGHAI, spain: MADRID, belgium: SPA, austria: SPIELBERG, italy: MONZA };
// a pista escolhida vale para o jogo inteiro (trocar recarrega a página); no Node: PISTA=monaco
const node = typeof process !== 'undefined' && !!process.versions?.node;
const chosen = node ? process.env.PISTA : globalThis.localStorage?.getItem('f1_2026_track');
export const TRACK_ID = TRACKS[chosen] ? chosen : 'interlagos';
export const TRACK = TRACKS[TRACK_ID];
