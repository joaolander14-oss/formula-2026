// Mapas de normais: cada um nasce de um "mapa de altura" escrito como função de (u, v), de 0 a 1.
import * as THREE from 'three';
import { treadGroove } from './tread.js';

// força = quanto o relevo inclina a superfície
export function normalMap(width, height, depth, strength, repeatU = 1, repeatV = 1) {
  const h = new Float32Array(width * height);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) h[y * width + x] = depth((x + 0.5) / width, (y + 0.5) / height);
  const at = (x, y) => h[((y + height) % height) * width + ((x + width) % width)];
  const data = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const nx = (at(x - 1, y) - at(x + 1, y)) * strength, ny = (at(x, y - 1) - at(x, y + 1)) * strength, len = Math.hypot(nx, ny, 1);
      data.set([nx / len * 127 + 128, ny / len * 127 + 128, 1 / len * 127 + 128, 255], (y * width + x) * 4);
    }
  }
  const t = new THREE.DataTexture(data, width, height);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(repeatU, repeatV);
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = 8;
  t.needsUpdate = true;
  return t;
}

const clamp = v => Math.max(0, Math.min(1, v));
const hash = (a, b) => { const s = Math.sin(a * 127.1 + b * 311.7) * 43758.5453; return s - Math.floor(s); };
// sulco estreito em torno de t = c
const groove = (t, c, half) => clamp(1 - Math.abs(t - c) / half);

// carroceria: emendas de painéis com rebites e a leve "casca de laranja" do verniz
const panels = (u, v) => {
  let h = 0.12 * Math.sin(u * Math.PI * 14 + Math.sin(v * Math.PI * 6)) * Math.sin(v * Math.PI * 10);
  h -= 2.2 * Math.max(groove(u, 0.5, 0.014), groove(v, 0.5, 0.014));
  for (const line of [0.465, 0.535]) {
    const ru = Math.hypot((u - line) * 40, ((v * 12) % 1) - 0.5), rv = Math.hypot((v - line) * 40, ((u * 12) % 1) - 0.5);
    h += 1.4 * Math.max(clamp(1 - ru * 3), clamp(1 - rv * 3));
  }
  return h;
};

// fibra de carbono: fios trançados em sarja 2×2, cada um abaulado
const twill = (u, v) => {
  const i = Math.floor(u * 8), j = Math.floor(v * 8), along = (i + j * 2) % 4 < 2;
  const across = along ? (v * 8) % 1 : (u * 8) % 1;
  return Math.sin(across * Math.PI) + 0.08 * Math.sin((along ? u : v) * Math.PI * 160);
};

// pneu (v atravessa o perfil: laterais nas pontas, banda de rodagem no meio)
const tyre = (u, v) => {
  const side = Math.min(v, 1 - v);
  const grain = 0.25 * hash(Math.floor(u * 512), Math.floor(v * 128));
  if (side > 0.3) return grain;
  let h = grain * 0.4 + 1.2 * Math.max(groove(side, 0.07, 0.015), groove(side, 0.27, 0.015));
  // "letras" em relevo: blocos irregulares em três trechos da volta
  if (side > 0.11 && side < 0.23 && (u * 3) % 1 < 0.42) {
    const cell = Math.floor(u * 96), row = Math.floor((side - 0.11) / 0.024);
    if ((u * 96) % 1 < 0.75 && hash(cell, row) > 0.38) h += 1.6;
  }
  return h;
};

// pneus de chuva: a lateral do pneu liso, com os sulcos cavados na banda de rodagem
export const treadNormal = kind => normalMap(2048, 256, (u, v) => tyre(u, v) - 5 * treadGroove(kind, u, v), 1.6);

// portão de enrolar: lâminas horizontais
const shutter = (u, v) => Math.sqrt(Math.abs(Math.sin(v * Math.PI * 6)));
// muro pré-moldado: juntas entre placas, furos de fixação e poros
const slabs = (u, v) => -3 * Math.max(groove(u, 0.5, 0.012), groove(v, 0.04, 0.012))
  - 2 * clamp(1 - Math.hypot((u - 0.3) * 30, (v - 0.6) * 30)) - 2 * clamp(1 - Math.hypot((u - 0.7) * 30, (v - 0.6) * 30))
  + 0.5 * hash(Math.floor(u * 128), Math.floor(v * 128));
// casca de árvore: sulcos verticais tortos
const bark = (u, v) => Math.abs(Math.sin(u * Math.PI * 14 + 2 * Math.sin(v * Math.PI * 4) + hash(Math.floor(u * 14), 3)));
// folhagem: tufos pequenos
const leaves = (u, v) => {
  const x = u * 24, y = v * 24 + (Math.floor(x) % 2) * 0.5;
  return clamp(1 - Math.hypot((x % 1) - 0.5, (y % 1) - 0.5) * 1.8) * (0.4 + hash(Math.floor(x), Math.floor(y)));
};
// telha metálica ondulada
const corrugated = u => Math.sin(u * Math.PI * 2 * 8);

export const NORMALS = {
  panels: normalMap(512, 512, panels, 1.1, 3, 1.25),
  twill: normalMap(256, 256, twill, 3, 9, 9),
  tyre: normalMap(1024, 128, tyre, 1.6),
  shutter: normalMap(32, 256, shutter, 3),
  slabs: normalMap(256, 256, slabs, 1.2),
  bark: normalMap(256, 256, bark, 3, 2, 2),
  leaves: normalMap(256, 256, leaves, 4, 3, 2),
  corrugated: normalMap(256, 8, corrugated, 4),
};
