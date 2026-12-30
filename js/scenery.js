// Detalhes do autódromo inteiro e do pit lane. Tudo já nasce na altura certa do relevo.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { TEAMS } from './config.js';
import { PIT, relative, boxPosition, laneOffset } from './pit.js';
import { physical } from './materials.js';
import { glow } from './neon.js';

let seed = 77;
const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const mat = (color, extra = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.75, ...extra });

// painéis com marcas inventadas, desenhados na hora
function signTexture(text, back, ink) {
  const canvas = document.createElement('canvas');
  canvas.width = 512; canvas.height = 96;
  const g = canvas.getContext('2d');
  g.fillStyle = back; g.fillRect(0, 0, 512, 96);
  g.fillStyle = ink; g.font = 'italic 900 58px system-ui, sans-serif';
  g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText(text, 256, 52, 480);
  const t = new THREE.CanvasTexture(canvas);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}
const sign = (text, back, ink) => new THREE.MeshStandardMaterial({ map: signTexture(text, back, ink), roughness: 0.55 });
// placa de duas faces: o verso não mostra o texto espelhado
const panel = (width, height) => {
  const front = new THREE.PlaneGeometry(width, height);
  return mergeGeometries([front, front.clone().rotateY(Math.PI)]);
};

export function buildScenery(scene, track, ground, terrain) {
  const S = track.samples, n = S.length, L = track.length, w = track.width / 2;
  const at = s => S[((Math.round(s / track.step) % n) + n) % n];
  // ponto a "lat" metros do meio da pista (positivo à direita)
  const spot = (s, lat, up = 0) => {
    const p = at(s);
    return { x: p.x + p.nx * lat, y: p.y + up, z: p.z + p.nz * lat, h: p.heading };
  };
  // está longe o bastante de qualquer trecho da pista?
  const clear = (x, z, min) => !S.some(o => (o.x - x) ** 2 + (o.z - z) ** 2 < min ** 2);
  const inPits = s => { const r = relative(((s % L) + L) % L, L); return r > PIT.entry - 20 && r < PIT.exit + 20; };
  const side = PIT.side, street = track.street;
  const lamps = [], lights = new THREE.Group();   // lights: só aparecem à noite
  const night = [];

  const unit = new THREE.BoxGeometry(1, 1, 1), dummy = new THREE.Object3D(), color = new THREE.Color();
  // várias peças iguais numa chamada de desenho; cada item: {x,y,z,h, sx,sy,sz, color}
  function many(geometry, material, items, { small = false, shadow = true, parent = scene } = {}) {
    if (!items.length) return null;
    const mesh = new THREE.InstancedMesh(geometry, material, items.length);
    items.forEach((o, i) => {
      dummy.position.set(o.x, o.y, o.z);
      dummy.rotation.set(o.tilt ?? 0, o.h ?? 0, 0, 'YXZ');
      dummy.scale.set(o.sx ?? 1, o.sy ?? 1, o.sz ?? 1);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
      if (o.color !== undefined) mesh.setColorAt(i, color.set(o.color));
    });
    mesh.castShadow = shadow;
    mesh.receiveShadow = true;
    if (small) mesh.layers.set(1);
    parent.add(mesh);
    return mesh;
  }
  const blocks = [], metal = [], paint = [];   // caixas coloridas, peças de metal e pintura no chão

  // faixa colada no chão entre os deslocamentos a(s) e b(s)
  function strip(from, to, a, b, lift, material, metres = 4) {
    const pos = [], uv = [];
    for (let s = from; s < to; s += track.step) {
      const e = Math.min(to, s + track.step);
      const q = [[s, a], [s, b], [e, a], [e, a], [s, b], [e, b]];
      for (const [d, f] of q) {
        const lat = typeof f === 'function' ? f(d) : f;
        const p = spot(d, lat, lift);
        pos.push(p.x, p.y, p.z);
        uv.push(p.x / metres, -p.z / metres);
      }
    }
    if (!pos.length) return;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.computeVertexNormals();
    const m = new THREE.Mesh(g, material);
    m.receiveShadow = true;
    m.userData.flat = m.userData.noDrape = true;
    scene.add(m);
  }

  // curvas fortes: começo, fim e lado de fora
  const corners = [];
  for (let i = 0; i < n; i++) {
    if (Math.abs(S[i].curv) < 1 / 90 || Math.abs(S[(i + n - 1) % n].curv) >= 1 / 90) continue;
    let e = i;
    while (Math.abs(S[(e + 1) % n].curv) >= 1 / 90 && e - i < n) e++;
    const mid = S[Math.round((i + e) / 2) % n];
    if (corners.length && S[i].s - corners.at(-1).to < 40) continue;
    corners.push({ from: S[i].s, to: S[e % n].s, out: mid.curv > 0 ? 1 : -1 });   // curv > 0 vira à esquerda
  }

  const gravel = mat(0xc9b183, { roughness: 1 });
  const rubber = new THREE.MeshStandardMaterial({ color: 0x08080a, transparent: true, opacity: 0.45, roughness: 0.6, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 });
  const braking = [];
  for (const c of corners) {
    const out = c.out;
    // caixa de brita do lado de fora, onde houver espaço
    const room = !street && [0, 0.5, 1].every(k => { const p = spot(c.from + (c.to - c.from) * k, out * (w + 12)); return clear(p.x, p.z, w + 9); });
    if (room && !(out === side && inPits(c.from))) strip(c.from - 8, c.to + 16, out * (w + 3.6), out * (w + 13), -0.02, gravel, 3);
    // marcas de borracha na freada
    for (const offset of [-0.9, 0.7]) strip(c.from - 55 - rnd() * 25, c.from + 6, offset - 0.17, offset + 0.17, 0.016, rubber);
    // placas de distância antes da curva
    for (const d of [150, 100, 50]) {
      const reach = Math.min(4.2, track.wall - 0.5), s = c.from - d, p = spot(s, out * (w + reach));
      if (clear(p.x, p.z, w + reach - 0.6) && !(out === side && inPits(s))) braking.push({ ...p, d });
    }
  }
  const plate = panel(1.6, 0.9);
  for (const d of [150, 100, 50]) {
    const list = braking.filter(b => b.d === d);
    many(plate, sign(String(d), '#f4f4f4', '#111111'), list.map(b => ({ ...b, y: b.y + 1.1 })), { small: true });
    many(unit, mat(0x555b66), list.map(b => ({ ...b, y: b.y + 0.35, sx: 0.12, sy: 0.7, sz: 0.12 })), { small: true });
  }

  // publicidade na frente dos muros
  const brands = [['AURORA ENERGIA', '#ff7a1a', '#15151a'], ['SERRA TELECOM', '#0b3d91', '#ffffff'], ['CAFÉ GAROA', '#3b2314', '#ffd166'],
    ['VOLTZ', '#111111', '#c8f04a'], ['SABIÁ SEGUROS', '#f5d312', '#0a7a3b'], ['MARÉ BANK', '#ffffff', '#1479e8']];
  const boards = brands.map(() => []);
  // placas coladas em sequência, seis da mesma marca, como nas transmissões
  for (const at2 of [-1, 1]) {
    // o espaçamento é medido no próprio muro: nas curvas o lado de dentro é mais curto
    let k = at2 > 0 ? 24 : 0, last = null;
    for (let s = 20; s < L; s += 0.5) {
      const i = Math.floor(s / track.step), f = s / track.step - i;
      const lat = at2 * (w + track.wall - 0.4), p0 = spot(i * track.step, lat, 0.75), p1 = spot((i + 1) * track.step, lat, 0.75);
      const p = { x: p0.x + (p1.x - p0.x) * f, y: p0.y + (p1.y - p0.y) * f, z: p0.z + (p1.z - p0.z) * f, h: p0.h };
      if (last && Math.hypot(p.x - last.x, p.z - last.z) < 7.3) continue;
      if ((at2 === side && inPits(s)) || !clear(p.x, p.z, w + track.wall - 2)) continue;
      last = p;
      boards[Math.floor(k++ / 12) % brands.length].push({ ...p, h: p.h + Math.PI / 2 });
    }
  }
  const board = panel(7, 1.25);
  brands.forEach((b, i) => many(board, sign(...b), boards[i]));

  // postos dos fiscais com bandeira e torres de TV
  const flags = [];
  for (let s = 180; s < L && !street; s += 330) {
    const p = spot(s, w + 12.6);
    if (!clear(p.x, p.z, w + 10)) continue;
    blocks.push({ ...p, y: p.y + 1.2, sx: 1.8, sy: 2.4, sz: 2.2, color: 0xe8661c }, { ...p, y: p.y + 2.5, sx: 2.3, sy: 0.18, sz: 2.7, color: 0xf4f4f4 });
    metal.push({ ...p, y: p.y + 3.4, sx: 0.08, sy: 1.8, sz: 0.08 });
    flags.push({ ...p, y: p.y + 4.05, sx: 0.04, sy: 0.55, sz: 0.85, color: [0xffd400, 0x2fbf4a, 0x2f7bff][flags.length % 3] });
  }
  many(unit, mat(0xffffff, { side: THREE.DoubleSide }), flags, { small: true });
  for (const c of corners.filter((_, i) => !street && i % 2 === 0)) {
    const p = spot(c.to + 25, c.out * (w + 18));
    if (!clear(p.x, p.z, w + 14)) continue;
    for (const [dx, dz] of [[-1, -1], [-1, 1], [1, -1], [1, 1]]) metal.push({ x: p.x + dx, y: p.y + 4, z: p.z + dz, sx: 0.18, sy: 8, sz: 0.18 });
    blocks.push({ ...p, y: p.y + 8.1, sx: 2.8, sy: 0.2, sz: 2.8, color: 0x3a4150 }, { ...p, y: p.y + 8.9, sx: 0.7, sy: 0.7, sz: 1.4, color: 0x15171c });
  }

  // arquibancadas nas curvas, com público
  const people = [], heads = [], shirts = [0xe63946, 0xffd166, 0x06d6a0, 0x118ab2, 0xf4f4f4, 0xff7b00, 0x8338ec];
  for (const c of corners) {
    const mid = (c.from + c.to) / 2;
    if (street || inPits(mid)) continue;
    for (const side of [c.out, -c.out]) {
      const rows = 6, length = 34;
      const fits = [-length / 2, 0, length / 2].every(d => [w + 19, w + 29].every(lat => { const p = spot(mid + d, side * lat); return clear(p.x, p.z, w + 16.5); }));
      if (!fits) continue;
      for (let z = -length / 2; z < length / 2; z += 4.25) {
        for (let r = 0; r < rows; r++) {
          const p = spot(mid + z, side * (w + 19 + r * 1.4));
          blocks.push({ ...p, y: p.y + (r + 1) * 0.45, sx: 1.4, sy: (r + 1) * 0.9, sz: 4.3, color: r % 2 ? 0x9aa1ad : 0x848b98 });
          for (let q = -1.7; q < 2; q += 0.85) {
            if (rnd() < 0.2) continue;
            const seat = spot(mid + z + q, side * (w + 19 + r * 1.4), (r + 1) * 0.9);
            people.push({ ...seat, y: seat.y + 0.35, sx: 0.4, sy: 0.6, sz: 0.3, color: shirts[Math.floor(rnd() * shirts.length)] });
            heads.push({ ...seat, y: seat.y + 0.8 });
          }
        }
        const roof = spot(mid + z, side * (w + 23));
        blocks.push({ ...roof, y: roof.y + rows * 0.9 + 2.4, sx: 9, sy: 0.18, sz: 4.3, color: 0x2a4c8f });
        const post = spot(mid + z, side * (w + 27));
        metal.push({ ...post, y: post.y + rows * 0.45 + 1.2, sx: 0.2, sy: rows * 0.9 + 2.4, sz: 0.2 });
      }
      break;
    }
  }
  many(unit, mat(0xffffff), people, { small: true, shadow: false });
  many(new THREE.SphereGeometry(0.14, 6, 4), mat(0xd9a27c), heads, { small: true, shadow: false });

  // passarelas sobre as retas
  for (const s of track.bridges) {
    const p = at(s);
    const deck = spot(s, 0, 6.6);
    blocks.push({ ...deck, sx: track.width + 9, sy: 0.5, sz: 2.6, color: 0xd4d7dc }, { ...deck, y: deck.y + 0.75, sx: track.width + 9, sy: 0.9, sz: 0.08, color: 0x2a4c8f });
    // faixas de publicidade dos dois lados da passarela
    const banner = sign(...brands[track.bridges.indexOf(s) % brands.length]);
    for (const off of [-1.36, 1.36]) for (const lat of [-4.6, 0, 4.6]) {
      const hang = spot(s + off, lat, 6.55);
      const face = new THREE.Mesh(panel(4.5, 0.85), banner);
      face.position.set(hang.x, hang.y, hang.z);
      face.rotation.y = hang.h;
      face.userData.noDrape = true;
      face.layers.set(1);
      scene.add(face);
    }
    for (const side of [-1, 1]) {
      const leg = spot(s, side * (w + 4.2));
      blocks.push({ ...leg, y: p.y + 3.2, sx: 0.8, sy: 6.6, sz: 1.4, color: 0xb9bec7 });
    }
  }

  // ---------- pit lane (à esquerda: lateral negativa) ----------
  const lane = r => laneOffset(r);
  const line = mat(0xffffff, { roughness: 0.5, side: THREE.DoubleSide }), yellow = mat(0xffd400, { roughness: 0.5, side: THREE.DoubleSide });
  const kerbRed = mat(0xd8202a, { side: THREE.DoubleSide });
  // zebrinhas na entrada e na saída e faixa de separação
  for (const [a, b] of [[PIT.entry, PIT.limitStart], [PIT.limitEnd, PIT.exit]]) {
    strip(a, b, s => lane(s) - side * 2.75, s => lane(s) - side * 2.95, 0.02, yellow);
    for (let s = a; s < b; s += 3) {
      const p = spot(s, lane(s) + side * 2.9, 0.06);
      paint.push({ ...p, sx: 0.55, sy: 0.12, sz: 2.9, color: Math.round(s / 3) % 2 ? 0xd8202a : 0xf2f2f2 });
    }
  }
  strip(PIT.limitStart, PIT.limitEnd, side * (PIT.wall - 0.7), side * (PIT.wall - 0.85), 0.018, kerbRed);
  TEAMS.forEach((team, i) => {
    const s = boxPosition(i), box = PIT.boxLane;
    // contorno da vaga, marcas de parada e borracha na saída
    for (const [ds, lat, sx, sz] of [[-3.6, box, 2.9, 0.14], [3.6, box, 2.9, 0.14], [0, box - 1.45, 0.14, 7.2], [0, box + 1.45, 0.14, 7.2], [1.7, box, 1.6, 0.18], [-1.7, box, 1.6, 0.18]]) {
      paint.push({ ...spot(s + ds, lat, 0.045), sx, sy: 0.02, sz, color: 0xffffff });
    }
    for (const off of [-0.8, 0.8]) strip(s + 1, s + 9, box + off - side * 0.9 - 0.14, box + off - side * 0.9 + 0.14, 0.02, rubber);
    // carrinho de ferramentas, macaco, mangueiras e pneus prontos
    const back = box + side * 2.2;
    blocks.push({ ...spot(s - 4.6, back, 0.55), sx: 0.7, sy: 1.1, sz: 1.3, color: team.c1 }, { ...spot(s + 4.6, back, 0.4), sx: 0.6, sy: 0.8, sz: 0.9, color: 0x3a4150 },
      { ...spot(s + 4.6, box - side * 0.2, 0.16), sx: 1.3, sy: 0.14, sz: 0.3, color: team.c1 });
    for (const ds of [-2.6, 2.6]) paint.push({ ...spot(s + ds, back - side * 0.3, 0.06), sx: 1.6, sy: 0.07, sz: 0.07, color: 0x1b1b1e });
    // mureta: banco da equipe com telas e cobertura
    const wallAt = side * (PIT.wall + 0.25);
    blocks.push({ ...spot(s, wallAt, 0.7), sx: 0.8, sy: 0.12, sz: 4.4, color: 0x2a2f38 }, { ...spot(s, wallAt + side * 0.15, 2.35), sx: 1.4, sy: 0.1, sz: 4.8, color: team.c1 });
    for (const ds of [-2.2, 2.2]) metal.push({ ...spot(s + ds, wallAt + side * 0.7, 1.2), sx: 0.1, sy: 2.3, sz: 0.1 });
    for (const ds of [-1.4, 0, 1.4]) night.push({ ...spot(s + ds, wallAt - side * 0.3, 1.5), sx: 0.08, sy: 0.5, sz: 1.0 });
    // número da equipe na testeira da garagem
    const plateAt = spot(s, box + side * 2.85, 2.6);
    const face = new THREE.Mesh(panel(5, 0.8), sign(`${i + 1} · ${team.name.toUpperCase()}`, '#' + team.c1.toString(16).padStart(6, '0'), '#' + team.c2.toString(16).padStart(6, '0')));
    face.position.set(plateAt.x, plateAt.y, plateAt.z);
    face.rotation.y = plateAt.h + side * Math.PI / 2;
    face.userData.noDrape = true;
    face.layers.set(1);
    scene.add(face);
  });
  // placas de 80, semáforo de saída e cones na entrada
  const limit = [PIT.limitStart, PIT.limitEnd].map((s, i) => ({ ...spot(s, lane(s) + side * 4.6, 1.3), color: i }));
  many(panel(1.5, 1.1), sign('80 km/h', '#ffffff', '#c1121f'), limit.map(({ color: _, ...p }) => p));
  for (const p of limit) metal.push({ ...p, y: p.y - 0.9, sx: 0.12, sy: 1.1, sz: 0.12 });
  const exit = spot(PIT.limitEnd + 14, lane(PIT.limitEnd + 14) + side * (street ? 2.8 : 4));
  metal.push({ ...exit, y: exit.y + 1.4, sx: 0.16, sy: 2.8, sz: 0.16 });
  blocks.push({ ...exit, y: exit.y + 3.1, sx: 0.4, sy: 0.9, sz: 0.3, color: 0x15171c });
  many(new THREE.SphereGeometry(0.14, 10, 8), glow(0x30ff70, 3), [{ ...exit, y: exit.y + 3.1 }], { shadow: false });
  const cones = [];
  for (let s = PIT.entry; s < PIT.limitStart - 20; s += 6) {
    const p = spot(s, lane(s) - side * 3.4, 0.3);
    if (Math.abs(lane(s) - side * 3.4) > w + 0.8) cones.push({ ...p, color: 0xff6a00 });
  }
  many(new THREE.ConeGeometry(0.2, 0.6, 10), mat(0xffffff), cones, { small: true });
  // postes de luz do pit
  for (let s = PIT.limitStart; s <= PIT.limitEnd; s += 42) {
    const p = spot(s, side * (PIT.wall - 0.4));
    metal.push({ ...p, y: p.y + 3.6, sx: 0.16, sy: 7.2, sz: 0.16 }, { ...spot(s, side * (PIT.wall + 0.9), 7.15), sx: 2.8, sy: 0.12, sz: 0.12 });
    night.push({ ...spot(s, side * (PIT.wall + 2.1), 7.05), sx: 0.9, sy: 0.14, sz: 0.45 });
    lamps.push(new THREE.Vector3().copy(spot(s, side * (PIT.wall + 2.1), 6.9)));
  }
  many(unit, glow(0xdcebff, 3), night, { shadow: false, parent: lights });
  // paddock atrás das garagens: carretas e motorhomes das equipes
  if (!street) TEAMS.forEach((team, i) => {
    const s = boxPosition(i), p = spot(s, -(w + 30));
    if (!clear(p.x, p.z, w + 20)) return;
    const y = terrain(p.x, p.z).y;
    blocks.push({ ...p, y: y + 1.9, sx: 11, sy: 2.6, sz: 3, color: team.c1 }, { ...p, y: y + 3.3, sx: 11.2, sy: 0.2, sz: 3.2, color: 0xf4f4f4 },
      { ...spot(s, -(w + 38)), y: y + 1.4, sx: 2.6, sy: 2.8, sz: 2.8, color: 0xd4d7dc });
  });

  // ---------- paisagem: lago e a cidade em volta ----------
  const cx = S.reduce((a, p) => a + p.x, 0) / n, cz = S.reduce((a, p) => a + p.z, 0) / n;
  let best = null;
  for (let x = cx - 320; x <= cx + 320; x += 20) {
    for (let z = cz - 420; z <= cz + 420; z += 20) {
      const room = Math.sqrt(Math.min(...S.map(p => (p.x - x) ** 2 + (p.z - z) ** 2)));
      const inside = Math.hypot(x - cx, z - cz) < 260;
      if (inside && (!best || room > best.room)) best = { x, z, room };
    }
  }
  if (!street && track.lake && best && best.room > 45) {
    const radius = Math.min(55, best.room - 30);
    const level = terrain(best.x, best.z).y - 1;
    const vertex = ground.geometry.attributes.position;
    for (let i = 0; i < vertex.count; i++) {
      const d = Math.hypot(vertex.getX(i) - best.x, vertex.getZ(i) - best.z);
      if (d < radius + 8) vertex.setY(i, Math.min(vertex.getY(i), d < radius ? level - 1.2 : level + 0.2));
    }
    vertex.needsUpdate = true;
    ground.geometry.computeVertexNormals();
    const water = new THREE.Mesh(new THREE.CircleGeometry(radius + 3, 48).rotateX(-Math.PI / 2),
      new THREE.MeshPhysicalMaterial({ color: 0x1d4d63, roughness: 0.08, metalness: 0.35, clearcoat: 1 }));
    water.position.set(best.x, level, best.z);
    water.userData.noDrape = true;
    scene.add(water);
  }
  const city = [], windows = [];
  for (let i = 0; i < 260 && !street && track.city; i++) {
    const angle = rnd() * Math.PI * 2, far = 720 + rnd() * 520;
    const x = cx + Math.cos(angle) * far, z = cz + Math.sin(angle) * far;
    const sy = 14 + rnd() ** 2 * 80, sx = 14 + rnd() * 22, y = terrain(x, z).y;
    city.push({ x, y: y + sy / 2 - 1, z, h: rnd() * 0.6, sx, sy, sz: 14 + rnd() * 20, color: [0x9a9ea8, 0xb3a594, 0x7d8796, 0xc4c0b8, 0x8a7f78][i % 5] });
    for (let r = 0; r < sy - 6; r += 7) if (rnd() < 0.5) windows.push({ x, y: y + 4 + r, z, h: city.at(-1).h, sx: sx + 0.3, sy: 1.1, sz: city.at(-1).sz * 0.6 });
  }
  many(unit, mat(0xffffff, { roughness: 0.9 }), city, { shadow: false });
  many(unit, glow(0xffc873, 1.3), windows, { shadow: false, parent: lights });

  many(unit, mat(0xffffff), blocks);
  many(unit, mat(0x7a828f, { metalness: 0.7, roughness: 0.4 }), metal);
  many(unit, physical('paint'), paint, { shadow: false });

  lights.visible = false;
  scene.add(lights);
  return { lamps, lights };
}
