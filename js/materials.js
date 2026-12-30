// Materiais físicos (PBR) do cenário: texturas geradas por código para cor, relevo e rugosidade.
import * as THREE from 'three';

let seed = 3;
const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;

// ruído em várias escalas que se repete sem emenda; devolve alturas de 0 a 1
function noise(size, octaves) {
  const out = new Float32Array(size * size);
  let total = 0;
  for (const [cells, weight] of octaves) {
    const grid = Array.from({ length: cells * cells }, rnd);
    const at = (i, j) => grid[(j % cells) * cells + (i % cells)];
    const smooth = t => t * t * (3 - 2 * t);
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const gx = x * cells / size, gy = y * cells / size, i = Math.floor(gx), j = Math.floor(gy);
        const fx = smooth(gx - i), fy = smooth(gy - j);
        out[y * size + x] += weight * ((at(i, j) * (1 - fx) + at(i + 1, j) * fx) * (1 - fy)
          + (at(i, j + 1) * (1 - fx) + at(i + 1, j + 1) * fx) * fy);
      }
    }
    total += weight;
  }
  return out.map(v => v / total);
}

function texture(size, pixel, color = false) {
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) data.set([...pixel(x, y), 255], (y * size + x) * 4);
  const t = new THREE.DataTexture(data, size, size);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = 8;   // mantém o chão nítido visto de raspão
  if (color) t.colorSpace = THREE.SRGBColorSpace;
  t.needsUpdate = true;
  return t;
}

// conjunto cor (tons de cinza que multiplicam a cor base), relevo e rugosidade a partir do mesmo ruído
function surface(octaves, { low, high = 255, bump, rough }) {
  const size = 256, h = noise(size, octaves);
  const at = (x, y) => h[((y + size) % size) * size + ((x + size) % size)];
  return {
    map: texture(size, (x, y) => { const v = low + (high - low) * at(x, y); return [v, v, v]; }, true),
    normalMap: texture(size, (x, y) => {
      const nx = (at(x - 1, y) - at(x + 1, y)) * bump, ny = (at(x, y - 1) - at(x, y + 1)) * bump, len = Math.hypot(nx, ny, 1);
      return [nx / len * 127 + 128, ny / len * 127 + 128, 1 / len * 127 + 128];
    }),
    roughnessMap: texture(size, (x, y) => { const v = 255 * (rough + (1 - rough) * (1 - at(x, y))); return [v, v, v]; }),
  };
}

export const SURFACES = {
  asphalt: surface([[128, 1], [64, 0.6], [16, 0.25], [4, 0.2]], { low: 175, bump: 1.4, rough: 0.75 }),
  concrete: surface([[64, 0.5], [16, 0.6], [4, 0.8]], { low: 175, bump: 1.6, rough: 0.75 }),
  grass: surface([[128, 1], [32, 0.7], [8, 0.8]], { low: 130, bump: 4, rough: 0.85 }),
  paint: surface([[64, 1], [8, 0.4]], { low: 220, bump: 0.9, rough: 0.6 }),
  rubber: surface([[128, 1], [32, 0.4]], { low: 190, bump: 2, rough: 0.7 }),
};

export const physical = (name, extra = {}) => new THREE.MeshStandardMaterial({ roughness: 1, metalness: 0, ...SURFACES[name], ...extra });

// UV em metros projetado pelo lado de cada face, para a textura não esticar em peças compridas
export function worldUv(geometry, metres) {
  const g = geometry.index ? geometry.toNonIndexed() : geometry;
  const p = g.attributes.position, n = g.attributes.normal, uv = g.attributes.uv;
  for (let i = 0; i < p.count; i++) {
    const ax = Math.abs(n.getX(i)), ay = Math.abs(n.getY(i)), az = Math.abs(n.getZ(i));
    const [u, v] = ay >= ax && ay >= az ? [p.getX(i), p.getZ(i)] : ax >= az ? [p.getZ(i), p.getY(i)] : [p.getX(i), p.getY(i)];
    uv.setXY(i, u / metres, v / metres);
  }
  return g;
}

// metais e vidros espelham o "autódromo" de reflexo
export function applyEnvironment(scene, envMap, register) {
  const seen = new Set();
  scene.traverse(o => {
    const m = o.material;
    if (!m || seen.has(m) || !m.isMeshStandardMaterial || m.envMap || m.metalness < 0.4) return;
    seen.add(m);
    m.envMap = envMap;
    m.envMapIntensity = 0.8;
    register(m);
  });
}
