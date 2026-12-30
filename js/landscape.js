// Paisagem própria de cada pista (vegetação, construções e horizonte). Tudo em peças instanciadas,
// colocado já na altura do relevo, fora da pista, dos boxes, das arquibancadas e dos prédios do mapa.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { glow } from './neon.js';

let seed = 1234;
const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const between = (a, b) => a + rnd() * (b - a);
const pick = list => list[Math.floor(rnd() * list.length)];

const mat = (color = 0xffffff, extra = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.85, ...extra });
const merge = list => mergeGeometries(list.map(g => (g.index ? g.toNonIndexed() : g)));
const box = (w, h, d, x = 0, y = 0, z = 0) => new THREE.BoxGeometry(w, h, d).translate(x, y, z);
const cyl = (top, bottom, h, seg, x = 0, y = 0, z = 0) => new THREE.CylinderGeometry(top, bottom, h, seg).translate(x, y, z);
const cone = (r, h, seg, x = 0, y = 0, z = 0) => new THREE.ConeGeometry(r, h, seg).translate(x, y, z);
const ball = (r, x = 0, y = 0, z = 0, detail = 0) => new THREE.IcosahedronGeometry(r, detail).translate(x, y, z);

// janelas acesas: textura de um quadriculado com algumas luzes
function windows(lit) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 128;
  const g = canvas.getContext('2d');
  g.fillStyle = lit ? '#000' : '#fff';
  g.fillRect(0, 0, 128, 128);
  for (let x = 0; x < 4; x++) {
    for (let y = 0; y < 8; y++) {
      g.fillStyle = lit ? (rnd() < 0.45 ? pick(['#ffd28a', '#fff1cf', '#9fd8ff']) : '#000') : '#44566b';
      g.fillRect(x * 32 + 6, y * 16 + 4, 20, 9);
    }
  }
  const t = new THREE.CanvasTexture(canvas);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

export function buildLandscape(def, scene, track, ground, terrain) {
  const S = track.samples, w = track.width / 2, edge = w + track.wall;
  const xs = S.map(p => p.x), zs = S.map(p => p.z);
  const x0 = Math.min(...xs), x1 = Math.max(...xs), z0 = Math.min(...zs), z1 = Math.max(...zs);
  const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2, radius = Math.hypot(x1 - x0, z1 - z0) / 2;

  // distância até a pista, em células, para espalhar milhares de coisas sem demorar
  const cells = new Map(), key = (i, j) => i * 4096 + j;
  for (const p of S) {
    const k = key(Math.floor(p.x / 64), Math.floor(p.z / 64));
    (cells.get(k) ?? cells.set(k, []).get(k)).push(p);
  }
  const road = (x, z) => {   // vale até 128 m; mais longe que isso devolve 128
    let best = 128 ** 2;
    const i = Math.floor(x / 64), j = Math.floor(z / 64);
    for (let a = i - 2; a <= i + 2; a++) {
      for (let b = j - 2; b <= j + 2; b++) {
        for (const p of cells.get(key(a, b)) ?? []) best = Math.min(best, (p.x - x) ** 2 + (p.z - z) ** 2);
      }
    }
    return Math.sqrt(best);
  };
  const rings = (def.buildings ?? []).map(([, ...f]) => {
    const px = f.filter((_, i) => !(i % 2)), pz = f.filter((_, i) => i % 2);
    return [Math.min(...px), Math.max(...px), Math.min(...pz), Math.max(...pz)];
  });
  const built = (x, z, r) => rings.some(b => x > b[0] - r && x < b[1] + r && z > b[2] - r && z < b[3] + r);
  // largada: boxes, garagens e arquibancada principal
  const s0 = S[0];
  const grid = (x, z) => {
    const dx = x - s0.x, dz = z - s0.z, along = dx * s0.tx + dz * s0.tz, side = dx * s0.nx + dz * s0.nz;
    return along > -330 && along < 320 && Math.abs(side) < 70;
  };
  const water = [];   // lagos e outras áreas já ocupadas: [x, z, raio]
  const free = (x, z, gap, size = 2) => road(x, z) > edge + gap && !grid(x, z) && !built(x, z, size)
    && !water.some(([a, b, r]) => (x - a) ** 2 + (z - b) ** 2 < (r + size) ** 2);
  const height = (x, z) => terrain(x, z).y - (road(x, z) < 34 ? 1.3 : 0.2);

  const dummy = new THREE.Object3D(), color = new THREE.Color();
  function many(geometry, material, items, { shadow = false, small = true } = {}) {
    if (!items.length) return null;
    const mesh = new THREE.InstancedMesh(geometry, material, items.length);
    items.forEach((o, i) => {
      dummy.position.set(o.x, o.y, o.z);
      dummy.rotation.set(o.tilt ?? 0, o.h ?? 0, 0, 'YXZ');
      const k = o.k ?? 1;
      dummy.scale.set(o.sx ?? k, o.sy ?? k, o.sz ?? k);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
      mesh.setColorAt(i, color.set(o.color ?? 0xffffff));
    });
    mesh.userData.noDrape = true;
    mesh.castShadow = shadow;
    mesh.receiveShadow = true;
    if (small) mesh.layers.set(1);   // fora do reflexo e da máscara dos god rays
    scene.add(mesh);
    return mesh;
  }
  // espalha "count" pontos livres numa faixa em volta da pista
  function scatter(count, { gap = 9, size = 2, margin = 260, near = 0, far = Infinity } = {}) {
    const list = [];
    for (let tries = 0; tries < count * 12 && list.length < count; tries++) {
      const x = between(x0 - margin, x1 + margin), z = between(z0 - margin, z1 + margin);
      const d = road(x, z);
      // mais da metade fica perto da pista, onde se vê da pilotagem
      if (d < near || d > (list.length < count * 0.6 ? Math.min(far, 115) : far) || !free(x, z, gap, size)) continue;
      list.push({ x, y: height(x, z), z, h: rnd() * Math.PI * 2 });
    }
    return list;
  }
  const paint = (list, colors, scale = [0.7, 1.4]) => list.map(o => ({ ...o, color: pick(colors), k: between(...scale) }));
  // moitas logo atrás do muro, ao longo das retas e curvas leves
  function verge(colors, every = 2) {
    const list = [];
    for (let i = 0; i < S.length; i += every) {
      for (const side of [-1, 1]) {
        const p = S[i], away = edge + between(1.6, 6), x = p.x + p.nx * side * away, z = p.z + p.nz * side * away;
        if (Math.abs(p.curv) < 1 / 200 && free(x, z, 1.2, 1)) list.push({ x, y: height(x, z) + 0.2, z, h: rnd() * 6.3, color: pick(colors), k: between(0.8, 1.5) });
      }
    }
    return list;
  }

  const leaf = () => mat(0xffffff, { flatShading: true });
  const bushShape = merge([ball(0.9, 0, 0.6, 0), ball(0.65, 0.8, 0.45, 0.2), ball(0.6, -0.7, 0.4, -0.3)]);
  const tuftShape = merge([0, 1, 2, 3, 4].map(i => cone(0.07, 0.8, 4, Math.cos(i * 1.3) * 0.25, 0.4, Math.sin(i * 1.3) * 0.25)));
  const trunkShape = cyl(0.18, 0.3, 3, 6, 0, 1.5, 0);
  const crownShape = merge([ball(2, 0, 4.4, 0, 1), ball(1.4, 1.4, 3.8, 0.4, 1), ball(1.3, -1.3, 4, -0.5, 1), ball(1.2, 0.1, 5.8, 0.2, 1)]);
  const roof = new THREE.CylinderGeometry(0.01, 1, 1, 4).rotateY(Math.PI / 4);   // pirâmide
  const gable = new THREE.CylinderGeometry(1, 1, 1, 3).rotateZ(Math.PI / 2).rotateX(-Math.PI / 2);   // telhado com a cumeeira em x
  const unit = new THREE.BoxGeometry(1, 1, 1);
  const flat = (x, z) => height(x, z);

  function bushes(count, colors, opts) { many(bushShape, leaf(), paint(scatter(count, opts), colors, [0.6, 1.7])); }
  function tufts(count, colors, opts) { many(tuftShape, mat(), paint(scatter(count, opts), colors, [0.7, 1.6])); }
  function broadleaf(spots, colors) {
    const list = paint(spots, colors, [0.8, 1.5]);
    many(trunkShape, mat(0x6b4a2b), list.map(o => ({ ...o, color: 0x8a6440 })));
    many(crownShape, leaf(), list, { small: false });
  }
  function flowers(count, colors) {
    many(merge([ball(0.12, 0, 0.3, 0), ball(0.1, 0.35, 0.22, 0.1), ball(0.11, -0.2, 0.25, 0.3)]), mat(), paint(scatter(count, { gap: 3, size: 0.5, far: 90 }), colors, [0.8, 1.6]));
  }

  // lago cavado no chão
  function lake(x, z, r, tint) {
    const level = terrain(x, z).y - 1;
    const v = ground.geometry.attributes.position;
    for (let i = 0; i < v.count; i++) {
      const d = Math.hypot(v.getX(i) - x, v.getZ(i) - z);
      if (d < r + 12) v.setY(i, Math.min(v.getY(i), d < r + 4 ? level - 1.2 : level + 0.2));
    }
    v.needsUpdate = true;
    ground.geometry.computeVertexNormals();
    const m = new THREE.Mesh(new THREE.CircleGeometry(r + 5, 48).rotateX(-Math.PI / 2),
      new THREE.MeshPhysicalMaterial({ color: tint, emissive: tint, emissiveIntensity: 0.18, roughness: 0.12, metalness: 0.1, clearcoat: 1 }));
    m.position.set(x, level, z);
    m.userData.noDrape = true;
    scene.add(m);
    water.push([x, z, r + 6]);
    return level;
  }
  // procura um lugar largo, sem pista por perto
  function clearing(r) {
    for (let t = 0; t < 600; t++) {
      const x = between(x0 - 60, x1 + 60), z = between(z0 - 60, z1 + 60);
      if (free(x, z, r + 8, r)) return [x, z];
    }
    return null;
  }

  // prédios altos com janelas, para o horizonte e o miolo das cidades
  const lit = [];
  function towers(list, tints) {
    const material = mat(0xffffff, { map: windows(false), emissiveMap: windows(true), emissive: 0x000000, roughness: 0.55, metalness: 0.2 });
    lit.push(material);
    many(unit, material, list.map(o => ({ ...o, y: o.y + o.sy / 2 - 1, color: pick(tints) })), { small: false });
    many(unit, mat(), list.map(o => ({ ...o, y: o.y + o.sy - 0.6, sx: o.sx * 0.6, sy: 2, sz: o.sz * 0.6, color: 0x8d949f })), { small: false });
  }
  // anel de prédios além da pista
  function skyline(count, { from, to, low, high, tints, width = [16, 34] }) {
    const list = [];
    for (let i = 0; i < count; i++) {
      const a = rnd() * Math.PI * 2, d = radius + between(from, to);
      const x = cx + Math.cos(a) * d, z = cz + Math.sin(a) * d;
      list.push({ x, y: terrain(x, z).y, z, h: rnd() * 1.6, sx: between(...width), sy: low + rnd() ** 2 * (high - low), sz: between(...width) });
    }
    towers(list, tints);
  }
  const far = (angle, extra) => {
    const x = cx + Math.cos(angle) * (radius + extra), z = cz + Math.sin(angle) * (radius + extra);
    return { x, y: terrain(x, z).y, z };
  };
  const single = (geometry, material, p) => {
    const m = new THREE.Mesh(geometry, material);
    m.position.set(p.x, p.y, p.z);
    m.userData.noDrape = true;
    scene.add(m);
    return m;
  };
  const poles = (every, away, tall, lampColor) => {
    const posts = [], heads = [];
    for (let i = 0; i < S.length; i += every) {
      const p = S[i], side = (i / every) % 2 ? 1 : -1, x = p.x + p.nx * side * (edge + away), z = p.z + p.nz * side * (edge + away);
      if (!free(x, z, 0.8, 0.5)) continue;
      const y = height(x, z);
      posts.push({ x, y: y + tall / 2, z, sx: 0.2, sy: tall, sz: 0.2, color: 0x6b7280 });
      heads.push({ x, y: y + tall, z, k: 0.45 });
    }
    many(unit, mat(), posts);
    many(ball(1, 0, 0, 0, 1), glow(lampColor, 2), heads);
  };

  const themes = {
    // China: lagos com lótus, salgueiros, cerejeiras, bambuzais, pagodes, lanternas e a cidade ao longe
    china() {
      for (const r of [55, 34, 26, 22]) {
        const spot = clearing(r);
        if (!spot) continue;
        const level = lake(spot[0], spot[1], r, 0x2b6b66);
        const pads = [], blooms = [];
        for (let i = 0; i < r * 2; i++) {
          const a = rnd() * 6.3, d = Math.sqrt(rnd()) * (r - 2), o = { x: spot[0] + Math.cos(a) * d, y: level + 0.06, z: spot[1] + Math.sin(a) * d, h: a, k: between(0.6, 1.5) };
          pads.push({ ...o, color: pick([0x3f8a3a, 0x58a047]) });
          if (i % 4 === 0) blooms.push({ ...o, y: level + 0.25, color: pick([0xff9ec4, 0xfff0f5]) });
        }
        many(cyl(1, 1, 0.08, 10), mat(), pads);
        many(cone(0.4, 0.5, 6), mat(), blooms);
      }
      // salgueiros: copa com cortinas caindo
      const willow = merge([ball(2.3, 0, 5, 0, 1), ...Array.from({ length: 14 }, (_, i) => cone(0.35, 3.6, 5).rotateX(Math.PI).translate(Math.cos(i * 0.45) * 2.3, 3.6 - (i % 3) * 0.3, Math.sin(i * 0.45) * 2.3))]);
      const willows = paint(scatter(380, { gap: 8, size: 3 }), [0x8fbf4a, 0xa5cc5a], [0.8, 1.3]);
      many(trunkShape, mat(0x6b5236), willows);
      many(willow, leaf(), willows, { small: false });
      broadleaf(scatter(420, { gap: 8, size: 3 }), [0xf7a8c4, 0xff8fb4, 0xf9c4d6]);
      broadleaf(scatter(600, { gap: 9, size: 3 }), [0x2f6b35, 0x3d7a3a, 0x4a8a40]);
      // bambuzais
      const stems = [], tops = [];
      for (const c of scatter(140, { gap: 8, size: 3 })) {
        for (let i = 0; i < 14; i++) {
          const x = c.x + between(-3, 3), z = c.z + between(-3, 3), tall = between(4, 7.5);
          stems.push({ x, y: c.y + tall / 2, z, sx: 0.09, sy: tall, sz: 0.09, color: pick([0x8db83f, 0xa9c957, 0x6f9a34]) });
          tops.push({ x, y: c.y + tall, z, k: between(0.5, 1), h: rnd() * 6, color: 0x7fb244 });
        }
      }
      many(unit, mat(), stems);
      many(merge([cone(0.5, 1.4, 4), cone(0.4, 1.1, 4, 0.4, -0.5, 0.2)]), leaf(), tops);
      bushes(2400, [0x2f6b35, 0x477f3c, 0x5c9446], { gap: 5 });
      tufts(3500, [0x6fa04a, 0x86b455, 0xb4b86a], { gap: 3, size: 0.5 });
      flowers(500, [0xff5c8a, 0xffd23f, 0xffffff, 0xd94cff]);
      many(bushShape, leaf(), verge([0x2f6b35, 0x477f3c, 0xc9405f]));
      poles(14, 2.5, 4.5, 0xff3322);   // lanternas vermelhas
      // pagodes e pavilhões
      const floors = [], eaves = [], tips = [];
      const spots = scatter(9, { gap: 28, size: 10, margin: 160 });
      spots.forEach((p, n) => {
        const levels = n < 3 ? 6 : 1 + (n % 2);
        for (let i = 0; i < levels; i++) {
          const s = 9 - i * 1.1, y = p.y + i * 4.4;
          floors.push({ x: p.x, y: y + 1.5, z: p.z, sx: s * 0.7, sy: 3, sz: s * 0.7, color: 0xa63a2c });
          eaves.push({ x: p.x, y: y + 3.7, z: p.z, sx: s * 0.85, sy: 1.5, sz: s * 0.85, color: 0x2f5a52 });
        }
        tips.push({ x: p.x, y: p.y + levels * 4.4 + 1.2, z: p.z, sx: 0.3, sy: 3.4, sz: 0.3, color: 0xd9a93a });
        water.push([p.x, p.z, 8]);
      });
      many(unit, mat(), floors, { small: false });
      many(roof, mat(), eaves, { small: false });
      many(unit, mat(0xffffff, { metalness: 0.7, roughness: 0.3 }), tips);
      // a cidade: prédios, a torre de esferas e a torre torcida
      skyline(230, { from: 420, to: 900, low: 30, high: 190, tints: [0x9fb4c8, 0x7f95ad, 0xc3cdd8, 0x8aa0a8, 0xb9a89a] });
      const tv = far(-1.2, 520), pink = mat(0xc2497a, { metalness: 0.5, roughness: 0.3 }), steel = mat(0xc9d2de, { metalness: 0.6, roughness: 0.3 });
      single(merge([cyl(5, 7, 190, 10, 0, 95, 0), cyl(9, 14, 60, 3, 0, 25, 0), cyl(0.6, 2, 90, 8, 0, 290, 0)]), steel, tv);
      single(merge([ball(26, 0, 70, 0, 2), ball(17, 0, 190, 0, 2), ball(6, 0, 250, 0, 2)]), pink, tv);
      const twist = far(-0.85, 620);
      for (let i = 0; i < 24; i++) {
        const s = 46 - i * 1.2;
        single(box(s, 12, s), steel, { x: twist.x, y: twist.y + 6 + i * 12, z: twist.z }).rotation.y = i * 0.09;
      }
    },

    // Grã-Bretanha: colchas de campos, cercas vivas, carvalhos, ovelhas, feno, vila, igreja, moinho e hangares
    britain() {
      const fields = [];
      const colors = [0xc9b45a, 0x8fae4b, 0x6f9440, 0xa88a58, 0xd8c873, 0x7da64e];
      for (let t = 0; t < 700 && fields.length < 80; t++) {
        const x = between(x0 - 420, x1 + 420), z = between(z0 - 420, z1 + 420), a = between(45, 90), b = between(45, 90);
        const r = Math.hypot(a, b) / 2;
        if (!free(x, z, r + 6, r) || fields.some(f => Math.hypot(f.x - x, f.z - z) < f.r + r)) continue;
        fields.push({ x, z, a, b, r, color: pick(colors) });
      }
      const hedges = [];
      for (const f of fields) {
        const g = new THREE.PlaneGeometry(f.a, f.b, 10, 10).rotateX(-Math.PI / 2);
        const v = g.attributes.position;
        for (let i = 0; i < v.count; i++) v.setY(i, terrain(v.getX(i) + f.x, v.getZ(i) + f.z).y - 0.04);
        g.computeVertexNormals();
        single(g, mat(f.color, { roughness: 1 }), { x: f.x, y: 0, z: f.z }).receiveShadow = true;
        for (const [len, dx, dz, px, pz] of [[f.a, 1, 0, 0, -f.b / 2], [f.a, 1, 0, 0, f.b / 2], [f.b, 0, 1, -f.a / 2, 0], [f.b, 0, 1, f.a / 2, 0]]) {
          for (let d = -len / 2; d < len / 2; d += 2.6) {
            const x = f.x + px + dx * d, z = f.z + pz + dz * d;
            if (rnd() < 0.93) hedges.push({ x, y: terrain(x, z).y - 0.3, z, h: rnd() * 6, k: between(0.9, 1.3), color: pick([0x2e5a2a, 0x3b6b30, 0x466f34]) });
          }
        }
      }
      many(bushShape, leaf(), hedges);
      broadleaf(scatter(1400, { gap: 8, size: 3, margin: 380 }), [0x3a6b2c, 0x4d7f34, 0x5f8a3a, 0x6b7f30]);
      bushes(2400, [0x35602b, 0x4a7a36, 0x6b8c3e], { gap: 5 });
      tufts(4500, [0x7ea04a, 0x9db35a, 0xc2b566], { gap: 3, size: 0.5 });
      flowers(600, [0xffffff, 0xffe14d, 0xa76bd6, 0xe8473f]);
      many(bushShape, leaf(), verge([0x35602b, 0x4a7a36]));
      // rebanhos e fardos de feno nos campos
      const wool = [], faces = [], bales = [];
      fields.forEach((f, i) => {
        const inside = () => { const x = f.x + between(-f.a, f.a) * 0.4, z = f.z + between(-f.b, f.b) * 0.4; return { x, y: terrain(x, z).y, z, h: rnd() * 6.3 }; };
        if (i % 3 === 0) for (let k = 0; k < 14; k++) {
          const o = inside();
          wool.push({ ...o, color: 0xefeadd });
          faces.push({ ...o, color: 0x23201e });
        }
        if (i % 3 === 1) for (let k = 0; k < 8; k++) bales.push({ ...inside(), color: 0xd9b95c });
      });
      many(merge([ball(0.55, 0, 0.75, 0, 1), ball(0.42, 0, 0.78, -0.4, 1), box(0.1, 0.4, 0.1, 0.25, 0.2, 0.3), box(0.1, 0.4, 0.1, -0.25, 0.2, 0.3), box(0.1, 0.4, 0.1, 0.25, 0.2, -0.5), box(0.1, 0.4, 0.1, -0.25, 0.2, -0.5)]), mat(), wool);
      many(box(0.28, 0.34, 0.4, 0, 0.9, 0.6), mat(), faces);
      many(new THREE.CylinderGeometry(0.9, 0.9, 1.4, 12).rotateZ(Math.PI / 2).translate(0, 0.9, 0), mat(), bales);
      // vilarejos: casas de tijolo e pedra com telhado de duas águas
      const walls = [], roofs = [], chimneys = [], glass = [];
      for (const c of scatter(6, { gap: 45, size: 30, margin: 300 })) {
        for (let i = 0; i < 9; i++) {
          const x = c.x + between(-30, 30), z = c.z + between(-30, 30), h = c.h + (rnd() < 0.5 ? 0 : Math.PI / 2);
          if (!free(x, z, 14, 6)) continue;
          const y = terrain(x, z).y - 0.3, len = between(8, 13);
          walls.push({ x, y: y + 2.2, z, h, sx: len, sy: 4.4, sz: 6, color: pick([0xb5654a, 0xc9b79c, 0xd8cbb0, 0x9a8f80]) });
          roofs.push({ x, y: y + 5.6, z, h, sx: len + 0.6, sy: 2.4, sz: 3.9, color: pick([0x4a3b3b, 0x6b3a30, 0x3d434c]) });
          chimneys.push({ x: x + Math.cos(h) * len * 0.3, y: y + 6.7, z: z - Math.sin(h) * len * 0.3, h, sx: 0.8, sy: 2, sz: 0.8, color: 0x8a4a3a });
          glass.push({ x, y: y + 2.4, z, h, sx: len * 0.7, sy: 1.1, sz: 6.1, color: 0x2f3d4f });
          water.push([x, z, 8]);
        }
      }
      many(unit, mat(), walls, { small: false });
      many(gable, mat(), roofs, { small: false });
      many(unit, mat(), chimneys);
      many(unit, mat(0xffffff, { roughness: 0.2, metalness: 0.4 }), glass);
      const stone = mat(0xb9b0a0), slate = mat(0x45494f);
      for (const c of scatter(2, { gap: 50, size: 20, margin: 320 })) {   // igrejas de torre pontuda
        single(merge([box(10, 9, 20, 0, 4.5, 8), box(7, 20, 7, 0, 10, -5)]), stone, c);
        single(merge([cone(5, 16, 4, 0, 28, -5).rotateY(0), gable.clone().scale(21, 4.5, 6).rotateY(Math.PI / 2).translate(0, 11, 8)]), slate, c);
        water.push([c.x, c.z, 16]);
      }
      // moinho de vento
      const mill = scatter(1, { gap: 60, size: 15, margin: 200 })[0];
      if (mill) {
        single(cyl(3, 4.6, 16, 10, 0, 8, 0), mat(0xf0ead8), mill);
        single(cone(3.6, 3.4, 10, 0, 17.7, 0), mat(0x4a3b3b), mill);
        single(merge([0, 1, 2, 3].map(i => box(1.6, 11, 0.15, 0, 6, 0).rotateZ(i * Math.PI / 2 + 0.4).translate(0, 15, 4))), mat(0xddd3bd), mill);
      }
      // hangares do antigo aeródromo, com biruta
      const half = new THREE.CylinderGeometry(9, 9, 30, 16, 1, false, -Math.PI / 2, Math.PI).rotateX(-Math.PI / 2);
      for (const c of scatter(5, { gap: 30, size: 20, margin: 120 })) {
        single(half, mat(pick([0x8b949c, 0x6f8a6a, 0xa3a9ae]), { metalness: 0.5, roughness: 0.5, side: THREE.DoubleSide }), c).rotation.y = c.h;
        water.push([c.x, c.z, 17]);
      }
      const sock = scatter(1, { gap: 12, margin: 40 })[0];
      if (sock) {
        single(cyl(0.12, 0.12, 9, 6, 0, 4.5, 0), mat(0xd4d7dc), sock);
        single(new THREE.ConeGeometry(0.8, 3, 10, 1, true).rotateZ(-Math.PI / 2).translate(1.6, 8.8, 0), mat(0xff7a1a, { side: THREE.DoubleSide }), sock);
      }
    },

    // Arábia Saudita: a cidade colada na pista, torres iluminadas, mesquitas, avenidas com postes e a fonte no mar
    arabia(town) {
      const blocks = [], tall = [], domes = [], shafts = [], caps = [];
      const clearOf = (x, z, size) => free(x, z, 9 + size * 0.7, size) && !town.atSea(x, z) && !town.blocked(x, z);
      // quadras de prédios onde o mapa não tem nenhum
      for (let x = x0 - 330; x <= x1 + 330; x += 34) {
        for (let z = z0 - 200; z <= z1 + 200; z += 34) {
          const px = x + between(-6, 6), pz = z + between(-6, 6), size = between(13, 24);
          if (rnd() < 0.2 || !clearOf(px, pz, size)) continue;
          const o = { x: px, y: terrain(px, pz).y, z: pz, h: rnd() < 0.8 ? 0.25 : rnd() * 1.5, sx: size, sz: between(13, 24) };
          (rnd() < 0.12 ? tall : blocks).push({ ...o, sy: between(9, 30) });
          water.push([px, pz, size * 0.6]);
        }
      }
      for (const o of tall) o.sy = between(55, 130);
      towers(blocks, [0xe9d8b4, 0xd9c29a, 0xf3ead6, 0xc9b08c, 0xdfe3e6, 0xe4b99a]);
      towers(tall, [0x9fc0d8, 0xcfdbe6, 0x7fa6b8, 0xe6d5ac]);
      skyline(170, { from: 420, to: 800, low: 30, high: 170, tints: [0xcfdbe6, 0xd9c29a, 0x9fc0d8, 0xf3ead6] });
      // torre muito alta e fina ao norte
      single(merge([cyl(1, 15, 380, 6, 0, 190, 0), cyl(9, 24, 90, 3, 0, 45, 0)]), mat(0xc4d2de, { metalness: 0.7, roughness: 0.25 }), far(-1.75, 600));
      // mesquitas: salão, cúpula verde ou dourada e dois minaretes
      for (const c of scatter(14, { gap: 16, size: 12, margin: 260 })) {
        if (town.atSea(c.x, c.z) || town.blocked(c.x, c.z)) continue;
        domes.push({ ...c, color: pick([0x2f8f6a, 0xd9a93a, 0x2a7f8f]) });
        for (const side of [-1, 1]) {
          const x = c.x + Math.cos(c.h) * side * 11, z = c.z - Math.sin(c.h) * side * 11;
          shafts.push({ x, y: c.y, z, color: 0xf2ead8 });
          caps.push({ x, y: c.y, z, color: 0xd9a93a });
        }
        water.push([c.x, c.z, 14]);
      }
      many(box(17, 8, 15, 0, 4, 0), mat(), domes.map(o => ({ ...o, color: 0xf2ead8 })), { small: false });
      many(new THREE.SphereGeometry(6, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2).translate(0, 8, 0), mat(0xffffff, { metalness: 0.5, roughness: 0.35 }), domes, { small: false });
      many(merge([cyl(1, 1.4, 26, 8, 0, 13, 0), cyl(2, 2, 1, 10, 0, 21, 0)]), mat(), shafts, { small: false });
      many(cone(1.4, 5, 8, 0, 28.5, 0), mat(), caps, { small: false });
      // jardins: tamareiras, arbustos e canteiros entre os prédios
      const dates = scatter(320, { gap: 6, size: 2, margin: 120 }).filter(o => !town.atSea(o.x, o.z));
      many(cyl(0.2, 0.34, 7, 6, 0, 3.5, 0), mat(0x8a6a48), paint(dates, [0xffffff, 0xdddddd], [0.8, 1.3]).map(o => ({ ...o, color: 0x8a6a48 })));
      many(merge([0, 1, 2, 3, 4, 5, 6].map(i => cone(0.7, 4, 3).rotateX(Math.PI / 2 + 0.3).translate(0, -0.5, 1.9).rotateY(i * 0.9).translate(0, 7.3, 0))), leaf(), paint(dates, [0x2f7a3c, 0x3f8a40], [1, 1]));
      many(bushShape, leaf(), paint(scatter(500, { gap: 4, size: 1, margin: 90 }).filter(o => !town.atSea(o.x, o.z)), [0x4f7a3a, 0x6b8c45, 0x8a9a55], [0.5, 1.2]));
      many(bushShape, leaf(), verge([0x4f7a3a, 0x6b8c45, 0xc04f7a], 3).filter(o => !town.atSea(o.x, o.z)));
      poles(9, 1.6, 9, 0xfff2cc);
      // a grande fonte no mar
      for (let t = 0; t < 400; t++) {
        const x = between(x0 - 420, x0 - 120), z = between(z0, z1);
        if (!town.atSea(x, z) || road(x, z) < 90) continue;
        const spray = new THREE.MeshBasicMaterial({ color: 0xeaf6ff, transparent: true, opacity: 0.45, depthWrite: false });
        single(merge([cyl(1.5, 3.5, 160, 10, 0, 80, 0), ball(9, 0, 160, 0, 1), cone(11, 60, 10, 0, 128, 0)]), spray, { x, y: 0, z });
        single(cyl(8, 10, 2, 16, 0, 1, 0), mat(0x8a8580), { x, y: 0, z });
        break;
      }
    },

    // Espanha (Madri): olivais, ciprestes, mato seco, pedras, o parque de feiras e as quatro torres ao longe
    spain() {
      const olives = scatter(1100, { gap: 8, size: 3, margin: 330 });
      const list = paint(olives, [0x7f8f5a, 0x96a36b, 0x6b7f4a], [0.7, 1.2]);
      many(merge([cyl(0.2, 0.35, 1.6, 6, 0, 0.8, 0), cyl(0.1, 0.16, 1.3, 5).rotateZ(0.6).translate(-0.4, 1.9, 0)]), mat(0x6b5a44), list.map(o => ({ ...o, color: 0x8a7a60 })));
      many(merge([ball(1.5, 0, 2.7, 0, 1), ball(1.1, 1.1, 2.4, 0.3, 1), ball(1, -0.9, 2.9, -0.4, 1)]), leaf(), list, { small: false });
      const cypress = paint(scatter(420, { gap: 7, size: 2, margin: 200 }), [0x23462a, 0x2f5533], [0.8, 1.4]);
      many(merge([cyl(0.15, 0.2, 1, 5, 0, 0.5, 0), new THREE.SphereGeometry(0.9, 8, 10).scale(1, 4.2, 1).translate(0, 4.4, 0)]), leaf(), cypress, { small: false });
      // pinheiros-mansos: copa em guarda-sol
      const pines = paint(scatter(360, { gap: 9, size: 3 }), [0x3d5f2e, 0x4d6f36], [0.8, 1.4]);
      many(cyl(0.2, 0.34, 5.5, 6, 0, 2.75, 0), mat(0x7a5a3c), pines.map(o => ({ ...o, color: 0x8a6a48 })));
      many(new THREE.SphereGeometry(3.2, 10, 6).scale(1, 0.42, 1).translate(0, 6, 0), leaf(), pines, { small: false });
      bushes(2400, [0x8a8a4a, 0x6f7a3c, 0xa39a5c, 0x5c6b34], { gap: 5 });
      tufts(4500, [0xc9b067, 0xb59c55, 0xd8c47c], { gap: 3, size: 0.5 });
      flowers(350, [0xe8473f, 0xffd23f, 0x9a6fd0]);
      many(bushShape, leaf(), verge([0x6f7a3c, 0x8a8a4a, 0xc04f7a]));
      many(new THREE.DodecahedronGeometry(0.9), mat(0xffffff, { flatShading: true }), paint(scatter(350, { gap: 6, size: 1 }), [0xb0a58c, 0x9a9078, 0xc2b699], [0.3, 1.3]));
      // bandeiras vermelhas e amarelas atrás dos muros
      const poleList = [], cloth = [];
      for (let i = 0; i < S.length; i += 24) {
        const p = S[i], x = p.x + p.nx * (edge + 3), z = p.z + p.nz * (edge + 3);
        if (!free(x, z, 1.5, 1)) continue;
        const y = height(x, z);
        poleList.push({ x, y: y + 4, z, sx: 0.15, sy: 8, sz: 0.15, color: 0xd4d7dc });
        for (const [dy, sy, c] of [[7.6, 0.4, 0xc60b1e], [7, 0.8, 0xffc400], [6.4, 0.4, 0xc60b1e]]) cloth.push({ x: x + p.tx * 1.3, y: y + dy, z: z + p.tz * 1.3, h: p.heading, sx: 0.08, sy, sz: 2.6, color: c });
      }
      many(unit, mat(), poleList);
      many(unit, mat(), cloth);
      skyline(190, { from: 430, to: 850, low: 14, high: 70, tints: [0xd8b79a, 0xc98f6f, 0xe6ddcc, 0xb7a592, 0xcfd6dd], width: [18, 42] });
      // as quatro torres
      const glass = mat(0x8fb3cc, { metalness: 0.75, roughness: 0.2 });
      for (let i = 0; i < 4; i++) {
        const p = far(-2.5 + i * 0.11, 640), h = [230, 250, 215, 240][i];
        single([box(34, h, 28, 0, h / 2, 0), cyl(18, 20, h, 14, 0, h / 2, 0), box(30, h, 30, 0, h / 2, 0), cyl(13, 24, h, 4, 0, h / 2, 0)][i], glass, p);
      }
    },

    // Bélgica (Spa): a floresta fechada das Ardenas, neblina nos vales, acampamento de torcedores e um chalé ou outro
    belgium() {
      // abetos em três andares; a mata é densa e sobe os morros
      const fir = merge([cone(2.6, 4, 7, 0, 3.6, 0), cone(2, 3.6, 7, 0, 5.6, 0), cone(1.3, 3, 7, 0, 7.4, 0)]);
      const firs = paint(scatter(5200, { gap: 7, size: 2, margin: 420 }), [0x1f4a2c, 0x255634, 0x1a3d27, 0x2e5f38], [0.9, 1.9]);
      many(cyl(0.25, 0.4, 2.4, 5, 0, 1.2, 0), mat(0x5a4330), firs.map(o => ({ ...o, color: 0x7a6248 })));
      many(fir, leaf(), firs, { small: false });
      const oaks = paint(scatter(700, { gap: 9, size: 3, margin: 300 }), [0x3f7030, 0x517f38, 0x6a8a3a], [0.9, 1.5]);
      many(cyl(0.25, 0.4, 3, 6, 0, 1.5, 0), mat(0x6b5540), oaks.map(o => ({ ...o, color: 0x8a7258 })));
      many(merge([ball(2.2, 0, 4.4, 0, 1), ball(1.6, 1.4, 3.8, 0.4, 1), ball(1.5, -1.3, 4, -0.5, 1)]), leaf(), oaks, { small: false });
      bushes(2200, [0x35602c, 0x467234, 0x5b7a36], { gap: 4 });
      tufts(3800, [0x5f8a3c, 0x76994a, 0x4d7a34], { gap: 3, size: 0.5 });
      flowers(260, [0xffffff, 0xffe04a, 0x8f7ae8]);
      many(bushShape, leaf(), verge([0x35602c, 0x467234, 0x5b7a36]));
      // barracas e motorhomes dos torcedores nas clareiras
      const tents = paint(scatter(130, { gap: 14, size: 3, margin: 90 }), [0xff8a1f, 0x2f7fe0, 0xe23b3b, 0xf2f2f2, 0x35b35a, 0xffd23f], [0.8, 1.2]);
      many(new THREE.ConeGeometry(2, 1.8, 4).translate(0, 0.9, 0), mat(), tents);
      const vans = scatter(45, { gap: 16, size: 4, margin: 100 });
      many(merge([box(2.4, 2.2, 5.6, 0, 1.6, 0), box(2.3, 1.4, 1.6, 0, 1.2, 3.5)]), mat(), vans.map(o => ({ ...o, color: pick([0xf4f4f4, 0xd9dde2, 0xc9b79c]) })));
      // casas de pedra com telhado de ardósia
      const houses = scatter(26, { gap: 45, size: 12, margin: 320 });
      many(box(10, 6, 8, 0, 3, 0), mat(), houses.map(o => ({ ...o, color: pick([0x9a8f82, 0xb7ab9a, 0x8c6f5e]) })), { small: false });
      many(new THREE.ConeGeometry(7.4, 4, 4).rotateY(Math.PI / 4).scale(1, 1, 0.8).translate(0, 8, 0), mat(0x3a4048), houses, { small: false });
      flagLine([0x141414, 0xfdda24, 0xef3340], true);
      mountains(46, { from: 650, to: 900, high: [60, 130], tints: [0x23442e, 0x2b5036, 0x34583c], snow: false });
    },

    // Áustria (Spielberg): pasto alpino, pinheiros, chalés, vacas, fardos de feno e montanhas com neve
    austria() {
      const fir = merge([cone(2.4, 4.2, 7, 0, 3.6, 0), cone(1.7, 3.6, 7, 0, 5.8, 0), cone(1, 2.6, 7, 0, 7.6, 0)]);
      const firs = paint(scatter(2100, { gap: 12, size: 2, margin: 430, near: 45 }), [0x274f2e, 0x31603a, 0x1f4228], [0.9, 1.7]);
      many(cyl(0.25, 0.4, 2.4, 5, 0, 1.2, 0), mat(0x5a4330), firs.map(o => ({ ...o, color: 0x7a6248 })));
      many(fir, leaf(), firs, { small: false });
      bushes(900, [0x4f7a34, 0x628a3c], { gap: 6 });
      tufts(5200, [0x76a845, 0x8ab850, 0x63963c], { gap: 3, size: 0.5 });
      flowers(900, [0xffffff, 0xffe04a, 0xe8473f, 0x9a6fd0]);
      // vacas malhadas e fardos de feno
      const cows = scatter(70, { gap: 16, size: 3, margin: 160 });
      many(merge([box(0.9, 0.9, 1.8, 0, 1.1, 0), box(0.55, 0.55, 0.6, 0, 1.45, 1.15), ...[[-0.3, -0.65], [0.3, -0.65], [-0.3, 0.65], [0.3, 0.65]].map(([x, z]) => box(0.16, 0.7, 0.16, x, 0.35, z))]), mat(), cows.map(o => ({ ...o, color: pick([0xf2efe8, 0x8a5a38, 0xc9a071, 0x3a2f28]) })));
      many(new THREE.CylinderGeometry(0.8, 0.8, 1.4, 12).rotateZ(Math.PI / 2).translate(0, 0.8, 0), mat(0xffffff), paint(scatter(90, { gap: 9, size: 2 }), [0xd9bd6a, 0xcbab55], [0.9, 1.2]));
      // chalés: parede clara, andar de madeira e telhado largo
      const chalets = scatter(38, { gap: 34, size: 11, margin: 340 });
      many(box(9, 3, 7, 0, 1.5, 0), mat(), chalets.map(o => ({ ...o, color: 0xf1e9da })), { small: false });
      many(merge([box(9.4, 2.6, 7.4, 0, 4.3, 0), box(10.4, 0.25, 8.4, 0, 3.2, 0)]), mat(), chalets.map(o => ({ ...o, color: 0x7a4f30 })), { small: false });
      many(new THREE.CylinderGeometry(0.01, 4.9, 2.8, 4).rotateY(Math.PI / 4).scale(1.55, 1, 1.2).translate(0, 7, 0), mat(0x5a2f24), chalets, { small: false });
      // a igreja do vilarejo
      const spot = far(1.9, 330);
      single(merge([box(10, 8, 18, 0, 4, 0), box(6, 18, 6, 0, 9, 11)]), mat(0xf0eadc), spot);
      single(cone(4.6, 11, 4, 0, 23.5, 11).rotateY(0), mat(0x7a2f28), spot);
      flagLine([0xc8102e, 0xffffff, 0xc8102e], false);
      mountains(34, { from: 620, to: 780, high: [90, 170], tints: [0x35573a, 0x41633f, 0x4d6a45], snow: false });
      mountains(30, { from: 900, to: 1150, high: [220, 380], tints: [0x6d7b84, 0x7d8a92, 0x5f6d78], snow: true });
    },

    // Itália (Monza): o parque real, com mata fechada, a velha pista inclinada, casarões e os tifosi de vermelho
    italy() {
      // o oval antigo: concreto inclinado, mais alto na borda de fora
      const banks = def.banking ?? [];
      const all = banks.flat(), mx = all.reduce((a, p) => a + p[0], 0) / (all.length || 1), mz = all.reduce((a, p) => a + p[1], 0) / (all.length || 1);
      const concrete = mat(0x9b978d, { side: THREE.DoubleSide, roughness: 0.95 });
      for (const line of banks) {
        const pos = [], index = [];
        const curved = line.length > 3;
        line.forEach(([x, z], i) => {
          const [ax, az] = line[Math.max(0, i - 1)], [bx, bz] = line[Math.min(line.length - 1, i + 1)];
          const len = Math.hypot(bx - ax, bz - az) || 1;
          let nx = -(bz - az) / len, nz = (bx - ax) / len;
          if (nx * (x - mx) + nz * (z - mz) < 0) { nx = -nx; nz = -nz; }   // para fora do oval
          const near = road(x, z) < edge + 12;   // por cima da pista atual não se desenha
          const y = height(x, z) + 0.3;
          pos.push(x - nx * 5, y, z - nz * 5, x + nx * 5, y + (curved ? 5.5 : 0.1), z + nz * 5);
          if (i && !near && road(...line[i - 1]) >= edge + 12) {
            const k = i * 2;
            index.push(k - 2, k - 1, k, k - 1, k + 1, k);
          }
          if (i % 3 === 0) water.push([x, z, 11]);
        });
        const g = new THREE.BufferGeometry();
        g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
        g.setIndex(index);
        g.computeVertexNormals();
        single(g, concrete, { x: 0, y: 0, z: 0 });
      }
      // o parque: carvalhos, plátanos e tílias bem juntos
      broadleaf(scatter(3400, { gap: 7, size: 3, margin: 380 }), [0x35682a, 0x447a30, 0x598a38, 0x2c5726]);
      const pines = paint(scatter(260, { gap: 9, size: 3 }), [0x3d5f2e, 0x4d6f36], [0.8, 1.4]);
      many(cyl(0.2, 0.34, 5.5, 6, 0, 2.75, 0), mat(0x7a5a3c), pines.map(o => ({ ...o, color: 0x8a6a48 })));
      many(new THREE.SphereGeometry(3.2, 10, 6).scale(1, 0.42, 1).translate(0, 6, 0), leaf(), pines, { small: false });
      const cypress = paint(scatter(220, { gap: 7, size: 2, margin: 200 }), [0x23462a, 0x2f5533], [0.8, 1.4]);
      many(merge([cyl(0.15, 0.2, 1, 5, 0, 0.5, 0), new THREE.SphereGeometry(0.9, 8, 10).scale(1, 4.2, 1).translate(0, 4.4, 0)]), leaf(), cypress, { small: false });
      bushes(1600, [0x3f6b2c, 0x547c34, 0x2f5a28], { gap: 4 });
      tufts(3600, [0x6f9a3c, 0x86aa48, 0x5c8a34], { gap: 3, size: 0.5 });
      flowers(300, [0xffffff, 0xe8473f, 0xffe04a]);
      many(bushShape, leaf(), verge([0x3f6b2c, 0x547c34, 0x2f5a28]));
      // tifosi: barracas e bandeirões vermelhos
      const tents = paint(scatter(140, { gap: 12, size: 3, margin: 80 }), [0xd40000, 0xd40000, 0xb30000, 0xffd800, 0xffffff], [0.8, 1.2]);
      many(new THREE.ConeGeometry(2, 1.9, 4).translate(0, 0.95, 0), mat(), tents);
      const banners = scatter(160, { gap: 2.5, size: 1, margin: 40, far: 40 });
      many(box(0.1, 4, 0.1, 0, 2, 0), mat(0xd4d7dc), banners);
      many(box(0.08, 1.5, 2.2, 0, 3.4, 1.15), mat(), paint(banners, [0xd40000, 0xd40000, 0xffd800], [1, 1]));
      // casarões lombardos
      const houses = scatter(24, { gap: 50, size: 12, margin: 380 });
      many(box(14, 7, 9, 0, 3.5, 0), mat(), houses.map(o => ({ ...o, color: pick([0xe8c48a, 0xd99a6c, 0xf0e2c4]) })), { small: false });
      many(new THREE.CylinderGeometry(0.01, 6.6, 3, 4).rotateY(Math.PI / 4).scale(1.55, 1, 1.05).translate(0, 8.5, 0), mat(0xa8482e), houses, { small: false });
      flagLine([0x009246, 0xffffff, 0xce2b37], true);
      mountains(34, { from: 750, to: 950, high: [35, 75], tints: [0x35573a, 0x41633f, 0x4d6a45], snow: false });
    },
  };

  // bandeiras do país atrás dos muros
  function flagLine(stripes, vertical) {
    const poleList = [], cloth = [];
    for (let i = 0; i < S.length; i += 26) {
      const p = S[i], x = p.x + p.nx * (edge + 3), z = p.z + p.nz * (edge + 3);
      if (!free(x, z, 1.5, 1)) continue;
      const y = height(x, z);
      poleList.push({ x, y: y + 4, z, sx: 0.15, sy: 8, sz: 0.15, color: 0xd4d7dc });
      stripes.forEach((c, k) => {
        const along = vertical ? 0.55 + k * 0.85 : 1.3, up = vertical ? 7 : 7.55 - k * 0.55;
        cloth.push({ x: x + p.tx * along, y: y + up, z: z + p.tz * along, h: p.heading, sx: 0.08, sy: vertical ? 1.6 : 0.55, sz: vertical ? 0.85 : 2.6, color: c });
      });
    }
    many(unit, mat(), poleList);
    many(unit, mat(), cloth);
  }
  // cadeia de montanhas em volta, com o pico branco nas mais altas
  function mountains(count, { from, to, high, tints, snow }) {
    const list = [];
    for (let i = 0; i < count; i++) {
      const p = far(i / count * Math.PI * 2 + rnd() * 0.12, between(from, to)), h = between(...high);
      list.push({ ...p, y: p.y - 12, sx: h * between(1.2, 1.9), sy: h, sz: h * between(1.2, 1.9), h: rnd() * 6.3, color: pick(tints) });
    }
    // sem neve são morros arredondados; com neve, picos
    const shape = snow ? new THREE.ConeGeometry(1, 1, 7).translate(0, 0.5, 0) : new THREE.SphereGeometry(1, 11, 5, 0, Math.PI * 2, 0, Math.PI / 2);
    many(shape, mat(0xffffff, { flatShading: true }), list, { small: false });
    if (snow) many(new THREE.ConeGeometry(0.37, 0.36, 7).translate(0, 0.83, 0), mat(0xf4f7fb, { flatShading: true }), list.map(o => ({ ...o, color: 0xffffff })), { small: false });
  }

  return {
    build(name, town) { themes[name]?.(town); },
    night(on) {
      for (const m of lit) { m.emissive.setHex(on ? 0xffffff : 0x000000); m.emissiveIntensity = 0.9; }
    },
  };
}
