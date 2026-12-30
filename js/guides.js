// Guias de pilotagem: o traçado na pista, verde para acelerar, amarelo no limite e vermelho para frear,
// e a marca do seu box. O cálculo do traçado não depende do desenho (roda no Node).
import * as THREE from 'three';
import { CAR } from './config.js';
import { PIT, laneOffset } from './pit.js';

const G = 9.81;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

// traçado: puxa cada ponto para o meio dos vizinhos, sem sair do asfalto (corta a curva por dentro)
export function racingLine(track) {
  const S = track.samples, n = S.length, edge = track.width / 2 - 1.3;
  const lat = new Float32Array(n);
  const at = i => { const p = S[(i + n) % n], l = lat[(i + n) % n]; return [p.x + p.nx * l, p.z + p.nz * l]; };
  for (const reach of [40, 24, 14, 7]) {
    const k = Math.max(1, Math.round(reach / track.step));
    for (let pass = 0; pass < 60; pass++) {
      for (let i = 0; i < n; i++) {
        const a = at(i - k), b = at(i + k), p = S[i];
        const want = ((a[0] + b[0]) / 2 - p.x) * p.nx + ((a[1] + b[1]) / 2 - p.z) * p.nz;
        lat[i] = clamp(lat[i] + (want - lat[i]) * 0.6, -edge, edge);
      }
    }
  }
  return lat;
}

// velocidade que o traçado aguenta em cada ponto, já contando a freada antes das curvas
export function lineSpeeds(track, lat) {
  const S = track.samples, n = S.length, mu = CAR.mu * 0.9;
  const down = 0.5 * CAR.rho * CAR.downZ / CAR.mass;
  const P = S.map((p, i) => [p.x + p.nx * lat[i], p.z + p.nz * lat[i]]);
  const k = Math.max(1, Math.round(8 / track.step));
  const curv = P.map((b, i) => {
    const a = P[(i - k + n) % n], c = P[(i + k) % n];
    const cross = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
    const d = Math.hypot(b[0] - a[0], b[1] - a[1]) * Math.hypot(c[0] - b[0], c[1] - b[1]) * Math.hypot(c[0] - a[0], c[1] - a[1]);
    return Math.abs(2 * cross / (d || 1));
  });
  const v = curv.map(c => (c - mu * down <= 0 ? 100 : Math.min(100, Math.sqrt(mu * G / (c - mu * down)))));
  for (let j = 2 * n; j >= 0; j--) {
    const i = j % n, next = v[(i + 1) % n];
    const brake = mu * (G + down * next * next) * 0.8;
    v[i] = Math.min(v[i], Math.sqrt(next * next + 2 * brake * track.step));
  }
  return { speeds: v, curv };
}

// onde há curva ou freada, com uma sobra antes e depois
export function cornerZones(track, curv, speeds) {
  const n = curv.length, mark = new Uint8Array(n);
  const before = Math.round(40 / track.step), after = Math.round(20 / track.step);
  for (let i = 0; i < n; i++) {
    if (curv[i] < 1 / 260 && !(speeds[(i + 1) % n] < speeds[i] - 0.05)) continue;
    for (let j = -before; j <= after; j++) mark[(i + j + n) % n] = 1;
  }
  return mark;
}

const COLORS = { go: [0.1, 1, 0.3], lift: [1, 0.75, 0], brake: [1, 0.08, 0.05], pit: [0.1, 0.6, 1] };

export function createGuides(scene, track) {
  const S = track.samples, n = S.length;
  const lat = racingLine(track);
  const { speeds, curv } = lineSpeeds(track, lat);
  const corners = cornerZones(track, curv, speeds);
  const COUNT = Math.round(230 / track.step);
  const pos = new Float32Array(COUNT * 18), col = new Float32Array(COUNT * 24);
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geometry.setAttribute('color', new THREE.BufferAttribute(col, 4));
  const material = new THREE.MeshBasicMaterial({
    vertexColors: true, transparent: true, depthWrite: false, side: THREE.DoubleSide, fog: false,
    polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -10,
  });
  const line = new THREE.Mesh(geometry, material);
  line.frustumCulled = false;
  line.renderOrder = 2;
  line.userData.noDrape = line.userData.flat = true;
  scene.add(line);

  // marca do seu box no chão
  const boxMark = new THREE.Group();
  const paint = new THREE.MeshBasicMaterial({ color: 0x25c8ff, fog: false, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -10 });
  for (const [w, d, x, z] of [[0.18, 8, -1.7, 0], [0.18, 8, 1.7, 0], [3.58, 0.18, 0, -4], [3.58, 0.5, 0, 2.7]]) {
    const bar = new THREE.Mesh(new THREE.BoxGeometry(w, 0.02, d), paint);
    bar.position.set(x, 0.03, z);
    bar.userData.noDrape = true;
    boxMark.add(bar);
  }
  boxMark.visible = false;
  boxMark.userData.noDrape = true;
  scene.add(boxMark);

  const point = (i, l, side) => {
    const p = S[i];
    return [p.x + p.nx * (l + side), p.y + 0.035, p.z + p.nz * (l + side)];
  };
  // traço de um ponto até quase o próximo
  function dash(slot, i, l0, l1, rgb, alpha) {
    const j = (i + 1) % n, t = 0.68, half = 0.3;
    const a = point(i, l0, -half), b = point(i, l0, half), c0 = point(j, l1, -half), d0 = point(j, l1, half);
    const c = a.map((v, k) => v + (c0[k] - v) * t), d = b.map((v, k) => v + (d0[k] - v) * t);
    [a, b, c, c, b, d].forEach((v, k) => {
      pos.set(v, slot * 18 + k * 3);
      col.set([rgb[0], rgb[1], rgb[2], alpha], slot * 24 + k * 4);
    });
  }

  return {
    line, lat, speeds, corners,
    // mode: 'off' | 'corners' | 'full'; grip: aderência atual em relação à normal; pit: mostrar o caminho dos boxes
    update({ car, mode, grip = 1, pit = false, box = 0, showBox = false }) {
      let used = 0;
      const factor = Math.sqrt(grip);
      for (let k = 2; k < COUNT; k++) {
        const i = (car.index + k) % n, j = (i + 1) % n;
        const s = S[i].s, rel = s > track.length / 2 ? s - track.length : s;
        const alpha = 0.85 * Math.min(1, (COUNT - k) / (COUNT * 0.35));
        if (pit && rel > PIT.entry && rel < PIT.exit) {
          // caminho dos boxes: entra pela faixa e encosta no box
          const near = r => Math.max(0, 1 - Math.abs(r - box) / 12);
          const way = r => laneOffset(r) + (PIT.boxLane - PIT.lane) * near(r);
          const fast = rel > PIT.limitStart && rel < PIT.limitEnd && car.v > PIT.limit + 1;
          dash(used++, i, way(rel), way(rel + track.step), fast ? COLORS.brake : COLORS.pit, alpha);
          continue;
        }
        if (mode === 'off' || (mode === 'corners' && !corners[i])) continue;
        const target = speeds[i] * factor;
        const rgb = car.v > target + 1.5 ? COLORS.brake : car.v > target - 5 && speeds[i] < 85 ? COLORS.lift : COLORS.go;
        dash(used++, i, lat[i], lat[j], rgb, alpha);
      }
      geometry.setDrawRange(0, used * 6);
      geometry.attributes.position.needsUpdate = geometry.attributes.color.needsUpdate = true;
      line.visible = used > 0;
      boxMark.visible = showBox;
      if (showBox) {
        const s = (box + track.length) % track.length;
        const p = S[Math.floor(s / track.step) % n];
        boxMark.position.set(p.x + p.nx * PIT.boxLane, p.y, p.z + p.nz * PIT.boxLane);
        boxMark.rotation.y = p.heading;
      }
    },
  };
}
