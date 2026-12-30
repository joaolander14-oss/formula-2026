// Geometria da pista sem three.js (dá para testar no Node).
import { TRACK } from './config.js';
import { PIT, relative } from './pit.js';

function catmull(p0, p1, p2, p3, t) {
  const t2 = t * t, t3 = t2 * t;
  return 0.5 * (2 * p1 + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 + (-p0 + 3 * p1 - 3 * p2 + p3) * t3);
}

export function buildTrack(def = TRACK, spacing = 4) {
  const P = def.points, n = P.length, fine = [];
  for (let i = 0; i < n; i++) {
    const [a, b, c, d] = [P[(i - 1 + n) % n], P[i], P[(i + 1) % n], P[(i + 2) % n]];
    for (let k = 0; k < 60; k++) {
      const t = k / 60;
      fine.push([catmull(a[0], b[0], c[0], d[0], t), catmull(a[1], b[1], c[1], d[1], t), catmull(a[2] ?? 0, b[2] ?? 0, c[2] ?? 0, d[2] ?? 0, t)]);
    }
  }
  // reamostra em passos de comprimento igual
  let length = 0;
  const acc = [0];
  for (let i = 1; i <= fine.length; i++) {
    const a = fine[i - 1], b = fine[i % fine.length];
    length += Math.hypot(b[0] - a[0], b[1] - a[1]);
    acc.push(length);
  }
  const count = Math.round(length / spacing), step = length / count, samples = [];
  let j = 0;
  for (let i = 0; i < count; i++) {
    const s = i * step;
    while (acc[j + 1] < s) j++;
    const a = fine[j], b = fine[(j + 1) % fine.length], f = (s - acc[j]) / (acc[j + 1] - acc[j] || 1);
    samples.push({ s, x: a[0] + (b[0] - a[0]) * f, z: a[1] + (b[1] - a[1]) * f, y: a[2] + (b[2] - a[2]) * f });
  }
  // o mapa tem pontos a cada 25 m: arredonda os bicos para a curva não virar um serrote
  for (let pass = 0; pass < 4; pass++) {
    const old = samples.map(p => [p.x, p.z]);
    samples.forEach((p, i) => {
      for (const [axis, key] of [[0, 'x'], [1, 'z']]) {
        p[key] = (old[(i - 1 + count) % count][axis] + 2 * old[i][axis] + old[(i + 1) % count][axis]) / 4;
      }
    });
  }
  for (let i = 0; i < count; i++) {
    const a = samples[(i - 1 + count) % count], b = samples[(i + 1) % count], p = samples[i];
    const len = Math.hypot(b.x - a.x, b.z - a.z);
    p.tx = (b.x - a.x) / len; p.tz = (b.z - a.z) / len;
    p.nx = -p.tz; p.nz = p.tx;              // normal para a direita
    p.heading = Math.atan2(p.tx, p.tz);
  }
  for (let i = 0; i < count; i++) {
    const a = samples[(i - 3 + count) % count], b = samples[(i + 3) % count];
    samples[i].curv = wrapAngle(b.heading - a.heading) / (6 * step);
  }
  // o modelo de elevação vem em degraus de 90 m: suaviza o relevo, depois calcula subida e crista
  for (let pass = 0; pass < 3; pass++) {
    const raw = samples.map(p => p.y), r = Math.round(32 / step);
    samples.forEach((p, i) => {
      let sum = 0;
      for (let k = -r; k <= r; k++) sum += raw[(i + k + count) % count];
      p.y = sum / (2 * r + 1);
    });
  }
  // pistas quase planas: amplia o relevo real (relief) e soma morros marcados no mapa (hills).
  // Vale a posição no chão, assim trechos vizinhos ficam na mesma altura.
  // hills: [x, z, raio, altura]; com x nulo vira uma faixa de leste a oeste
  if (def.relief || def.hills) {
    const low = Math.min(...samples.map(p => p.y));
    for (const p of samples) {
      p.y = low + (p.y - low) * (def.relief ?? 1);
      for (const [x, z, radius, height] of def.hills ?? []) {
        const d = Math.hypot(x === null ? 0 : p.x - x, p.z - z);
        if (d < radius) p.y += height * (1 + Math.cos(Math.PI * d / radius)) / 2;
      }
    }
  }
  for (let i = 0; i < count; i++) {
    samples[i].slope = (samples[(i + 3) % count].y - samples[(i - 3 + count) % count].y) / (6 * step);
  }
  for (let i = 0; i < count; i++) {   // positivo no fundo do vale, negativo na crista
    samples[i].vcurv = (samples[(i + 4) % count].slope - samples[(i - 4 + count) % count].slope) / (8 * step);
  }
  // zebras nas curvas: quanto mais fechada, mais larga e mais inclinada (kerb = ângulo, kerbW = largura)
  for (const p of samples) p.kerb = p.kerbW = 0;
  samples.forEach((p, i) => {
    const c = Math.abs(p.curv);
    if (c <= 1 / 220) return;
    const [degrees, wide] = KERBS[c > 1 / 45 ? 2 : c > 1 / 90 ? 1 : 0];
    for (let k = -4; k <= 4; k++) {
      const q = samples[(i + k + count) % count];
      q.kerb = Math.max(q.kerb, degrees * Math.PI / 180);
      q.kerbW = Math.max(q.kerbW, wide);
    }
  });
  // pontas afinadas, sem degrau; ao lado da mureta dos boxes a zebra fica estreita
  for (let pass = 0; pass < 3; pass++) {
    const old = samples.map(p => [p.kerb, p.kerbW]);
    samples.forEach((p, i) => {
      for (const [j, key] of [[0, 'kerb'], [1, 'kerbW']]) p[key] = (old[(i - 1 + count) % count][j] + 2 * old[i][j] + old[(i + 1) % count][j]) / 4;
    });
  }
  for (const p of samples) {
    if (p.kerbW < 0.2) p.kerb = p.kerbW = 0;
    if (Math.abs(relative(p.s, length)) < PIT.limitEnd + 10) p.kerbW = Math.min(p.kerbW, 1.2);
    p.kerbW = Math.min(p.kerbW, def.kerbMax ?? 9);
  }
  // zebras salsicha: do lado de dentro das chicanes marcadas na pista (sausage = lado, direita +)
  for (const p of samples) p.sausage = 0;
  for (const [at, half] of def.sausages ?? []) {
    samples.forEach((p, i) => {
      if (Math.abs(p.s - at) > half || Math.abs(p.curv) < 1 / 80) return;
      const a = samples[(i - 1 + count) % count], b = samples[(i + 1) % count];
      p.sausage = Math.sign((b.tx - a.tx) * p.nx + (b.tz - a.tz) * p.nz);
      // zebra baixa e curta antes dela, para o corte cair em cima
      p.kerbW = Math.min(p.kerbW || 1.3, 1.3);
      p.kerb = Math.min(p.kerb || 0.04, 0.06);
    });
  }
  // zonas de asa ativa (modo X): trechos quase retos com mais de 200 m
  const straight = samples.map(p => Math.abs(p.curv) < 1 / 330);
  const zones = [];
  const first = straight.indexOf(false);
  let start = -1;
  for (let k = 1; k <= count; k++) {
    const i = (first + k) % count;
    if (straight[i] && start < 0) start = i;
    if (!straight[i] && start >= 0) {
      const len = ((i - start + count) % count) * step;
      if (len > 160) zones.push({ from: start, to: i, length: len });
      start = -1;
    }
  }
  for (const z of zones) {
    for (let i = z.from; i !== z.to; i = (i + 1) % count) samples[i].zone = true;
  }
  return { samples, length, step, width: def.width, zones, name: def.name, corners: def.corners ?? [], wall: def.wall ?? 15, street: !!def.street, landscape: def.landscape, tunnel: def.tunnel, bridges: def.bridges ?? [], lake: def.lake ?? true, city: def.city ?? true };
}

// [inclinação em graus, largura em m] para curva aberta, média e fechada
export const KERBS = [[6, 1.2], [9, 1.9], [12.5, 2.7]];

// altura da pista na distância s
export function heightAt(track, s) {
  const S = track.samples, f = (((s % track.length) + track.length) % track.length) / track.step;
  const i = Math.floor(f) % S.length, k = f - Math.floor(f);
  return S[i].y + (S[(i + 1) % S.length].y - S[i].y) * k;
}

// altura do terreno em qualquer ponto: perto da pista é a dela, longe é uma média suave dos arredores
export function createTerrain(track) {
  const S = track.samples, CELL = 25, MARGIN = 450, NEAR = 32;
  const xs = S.map(p => p.x), zs = S.map(p => p.z);
  const x0 = Math.min(...xs) - MARGIN, z0 = Math.min(...zs) - MARGIN;
  const nx = Math.ceil((Math.max(...xs) + MARGIN - x0) / CELL) + 1, nz = Math.ceil((Math.max(...zs) + MARGIN - z0) / CELL) + 1;
  const mean = S.reduce((a, p) => a + p.y, 0) / S.length;
  const grid = new Float32Array(nx * nz);
  for (let j = 0; j < nz; j++) {
    for (let i = 0; i < nx; i++) {
      let sum = 1e-9 * mean, weight = 1e-9;
      for (let k = 0; k < S.length; k += 3) {
        const d = (S[k].x - x0 - i * CELL) ** 2 + (S[k].z - z0 - j * CELL) ** 2 + 400;
        sum += S[k].y / (d * d); weight += 1 / (d * d);
      }
      grid[j * nx + i] = sum / weight;
    }
  }
  const hash = new Map(), key = (i, j) => i * 10007 + j;
  S.forEach((p, k) => {
    const id = key(Math.floor(p.x / NEAR), Math.floor(p.z / NEAR));
    if (!hash.has(id)) hash.set(id, []);
    hash.get(id).push(k);
  });
  const coarse = (x, z) => {
    const fx = Math.max(0, Math.min(nx - 1.001, (x - x0) / CELL)), fz = Math.max(0, Math.min(nz - 1.001, (z - z0) / CELL));
    const i = Math.floor(fx), j = Math.floor(fz), u = fx - i, v = fz - j, at = (a, b) => grid[b * nx + a];
    return (at(i, j) * (1 - u) + at(i + 1, j) * u) * (1 - v) + (at(i, j + 1) * (1 - u) + at(i + 1, j + 1) * u) * v;
  };
  // devolve a altura e a distância até a pista
  return (x, z) => {
    let best = -1, bd = Infinity;
    const ci = Math.floor(x / NEAR), cj = Math.floor(z / NEAR);
    for (let i = ci - 1; i <= ci + 1; i++) {
      for (let j = cj - 1; j <= cj + 1; j++) {
        for (const k of hash.get(key(i, j)) ?? []) {
          const d = (S[k].x - x) ** 2 + (S[k].z - z) ** 2;
          if (d < bd) { bd = d; best = k; }
        }
      }
    }
    const far = coarse(x, z);
    if (best < 0) return { y: far, road: Infinity };
    const p = S[best], along = (x - p.x) * p.tx + (z - p.z) * p.tz, dist = Math.sqrt(bd);
    const near = heightAt(track, p.s + Math.max(-track.step, Math.min(track.step, along)));
    const t = Math.max(0, Math.min(1, (dist - 20) / 12));
    return { y: near + (far - near) * t, road: dist };
  };
}

export function wrapAngle(a) {
  return Math.atan2(Math.sin(a), Math.cos(a));
}

// Ponto da pista mais próximo; "hint" evita varrer a volta toda a cada quadro.
export function locate(track, x, z, hint = -1) {
  const S = track.samples, n = S.length;
  let best = 0, bd = Infinity;
  const test = i => {
    const d = (S[i].x - x) ** 2 + (S[i].z - z) ** 2;
    if (d < bd) { bd = d; best = i; }
  };
  if (hint >= 0) for (let k = -15; k <= 15; k++) test((hint + k + n) % n);
  if (hint < 0 || bd > 900) for (let i = 0; i < n; i++) test(i);
  const p = S[best];
  const along = (x - p.x) * p.tx + (z - p.z) * p.tz;
  return { index: best, s: (p.s + along + track.length) % track.length, lateral: (x - p.x) * p.nx + (z - p.z) * p.nz };
}
