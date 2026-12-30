// Cenário com malha detalhada: árvores, arquibancada, boxes, mecânicos, pneus de proteção, grades e zebras.
import { SAUSAGE } from './physics.js';
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { TEAMS } from './config.js';
import { PIT, boxPosition, relative } from './pit.js';
import { physical, worldUv } from './materials.js';
import { NORMALS } from './normals.js';

const mat = (color, extra = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.8, ...extra });
const merge = list => mergeGeometries(list.map(g => (g.index ? g.toNonIndexed() : g)));
const box = (w, h, d, x = 0, y = 0, z = 0) => new THREE.BoxGeometry(w, h, d).translate(x, y, z);
const cyl = (r0, r1, h, seg, x = 0, y = 0, z = 0) => new THREE.CylinderGeometry(r0, r1, h, seg).translate(x, y, z);

let seed = 11;
const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;

// peças repetidas viram uma malha instanciada: uma chamada de desenho para todas
// camada 1: miudezas vistas só na imagem principal, fora do reflexo e da máscara dos god rays
function instances(parent, geometry, material, transforms, colors, shadow = false, small = true) {
  const mesh = new THREE.InstancedMesh(geometry, material, transforms.length);
  if (small) mesh.layers.set(1);
  const d = new THREE.Object3D(), c = new THREE.Color();
  transforms.forEach(({ x, y = 0, z, turn = 0, scale = 1 }, i) => {
    d.position.set(x, y, z);
    d.rotation.set(0, turn, 0);
    d.scale.setScalar(scale);
    d.updateMatrix();
    mesh.setMatrixAt(i, d.matrix);
    if (colors) mesh.setColorAt(i, c.set(colors[i]));
  });
  mesh.castShadow = shadow;
  mesh.receiveShadow = true;
  parent.add(mesh);
  return mesh;
}

/* ---------- árvores ---------- */

// cone com borda irregular, para a copa não parecer um funil liso
function foliage(radius, height, y) {
  const g = new THREE.ConeGeometry(radius, height, 14, 3, true);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const a = Math.atan2(p.getZ(i), p.getX(i));
    const k = 1 + 0.16 * Math.sin(a * 7 + p.getY(i) * 3) + 0.08 * Math.sin(a * 13);
    if (p.getY(i) < height / 2 - 0.01) p.setXYZ(i, p.getX(i) * k, p.getY(i) + 0.18 * Math.sin(a * 5), p.getZ(i) * k);
  }
  g.computeVertexNormals();
  return g.translate(0, y, 0);
}

function clump(r, x, y, z) {
  const g = new THREE.IcosahedronGeometry(r, 1);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const k = 1 + 0.14 * Math.sin(p.getX(i) * 4.1 + p.getY(i) * 5.3) + 0.1 * Math.sin(p.getZ(i) * 6.7);
    p.setXYZ(i, p.getX(i) * k, p.getY(i) * k, p.getZ(i) * k);
  }
  g.computeVertexNormals();
  return g.translate(x, y, z);
}

function trees(scene, samples) {
  const spots = [];
  for (let k = 0; k < 4000 && spots.length < 500; k++) {
    const x = -800 + rnd() * 1900, z = -300 + rnd() * 1350;
    if (samples.some(o => (o.x - x) ** 2 + (o.z - z) ** 2 < 32 ** 2)) continue;
    spots.push({ x, z, turn: rnd() * 6.3, scale: 0.7 + rnd() * 0.8 });
  }
  const pines = spots.filter((_, i) => i % 3), leafy = spots.filter((_, i) => i % 3 === 0);
  const leaves = mat(0xffffff, { side: THREE.DoubleSide, roughness: 0.85, normalMap: NORMALS.leaves });
  const trunk = merge([cyl(0.25, 0.5, 4, 9, 0, 2, 0), cyl(0.08, 0.14, 1.8, 5).rotateZ(0.8).translate(-0.6, 3.6, 0), cyl(0.08, 0.14, 1.8, 5).rotateZ(-0.8).translate(0.6, 3.8, 0)]);
  instances(scene, trunk, mat(0x6b4a2b, { normalMap: NORMALS.bark }), spots, null, false, false);
  const tint = list => list.map(() => new THREE.Color().setHSL(0.27 + rnd() * 0.08, 0.42 + rnd() * 0.15, 0.2 + rnd() * 0.09));
  instances(scene, merge([foliage(3.3, 4, 4.2), foliage(2.6, 3.6, 6.3), foliage(1.9, 3.2, 8.2), foliage(1.1, 2.4, 9.9)]), leaves, pines, tint(pines), false, false);
  instances(scene, merge([clump(2.3, 0, 6, 0), clump(1.6, 1.7, 5, 0.6), clump(1.5, -1.6, 5.2, -0.5), clump(1.4, 0.3, 7.8, 0.4), clump(1.3, -0.4, 5, 1.6)]), leaves, leafy, tint(leafy), false, false);
}

/* ---------- arquibancada (no grupo da largada, +x é a esquerda) ---------- */

function grandstand(group, w) {
  const steps = [], seats = [], people = [], rails = [], roof = [];
  for (let r = 0; r < 6; r++) {
    const x = w + 19 + r * 3, top = 1.2 + r * 1.1;
    steps.push(box(3, top, 120, x, top / 2, 20));
    for (let z = -39; z <= 79; z += 0.8) {
      if (Math.abs((z + 39) % 20 - 10) < 0.9) continue;   // corredores
      seats.push({ x: x + 0.4, y: top, z });
      if (rnd() < 0.72) people.push({ x: x + 0.3, y: top, z, scale: 0.9 + rnd() * 0.2 });
    }
  }
  for (let z = -40; z <= 80; z += 4) rails.push(box(0.07, 1, 0.07, w + 17.6, 1.7, z));
  rails.push(box(0.09, 0.09, 120, w + 17.6, 2.2, 20), box(0.07, 0.07, 120, w + 17.6, 1.75, 20));
  for (let z = -40; z <= 80; z += 15) roof.push(cyl(0.18, 0.18, 11, 10, w + 36, 5.5, z), box(0.12, 0.12, 13, w + 36, 8, z).rotateY(0), box(12, 0.18, 0.18, w + 30, 10.8, z));
  group.add(new THREE.Mesh(worldUv(merge(steps), 2.5), physical('concrete', { color: 0xa3acbb })));
  group.add(new THREE.Mesh(merge(rails), mat(0xd5d9e0, { metalness: 0.6, roughness: 0.4 })));
  group.add(new THREE.Mesh(merge(roof), mat(0x39414f, { metalness: 0.5 })));
  group.add(new THREE.Mesh(worldUv(box(13, 0.25, 124, w + 30, 11.1, 20), 3), mat(0x2f5290, { metalness: 0.6, roughness: 0.35, normalMap: NORMALS.corrugated })));
  instances(group, merge([box(0.45, 0.08, 0.5, 0, 0.3, 0), box(0.08, 0.5, 0.5, 0.24, 0.55, 0)]), mat(0x2f5590), seats);
  const shirts = [0xe63946, 0xffd166, 0x06d6a0, 0x118ab2, 0xf4f4f4, 0xff7b00, 0x8338ec];
  instances(group, merge([new THREE.CapsuleGeometry(0.17, 0.3, 1, 6).translate(0, 0.66, 0), box(0.4, 0.14, 0.3, -0.15, 0.4, 0)]), mat(0xffffff), people, people.map(() => shirts[Math.floor(rnd() * shirts.length)]));
  instances(group, new THREE.SphereGeometry(0.12, 6, 4).translate(0, 1.07, 0), mat(0xd9a27c), people);
}

/* ---------- boxes (no grupo, -x é a direita do piloto) ---------- */

function pits(group) {
  const frame = [], dark = [], glass = [], metal = [], lamps = [], tyres = [], crew = [], shirts = [];
  TEAMS.forEach((t, i) => {
    const z = boxPosition(i), front = -(Math.abs(PIT.boxLane) + 2.92);
    for (const dz of [-5.3, -1.75, 1.75, 5.3]) frame.push(box(0.35, 2.8, 0.3, front, 1.4, z + dz));       // pilares
    for (const dz of [-3.5, 0, 3.5]) {
      dark.push(box(0.04, 2.45, 3.1, front + 0.03, 1.23, z + dz));                                        // portões
      for (let k = 0; k < 5; k++) metal.push(box(0.06, 0.035, 3.1, front + 0.06, 2.45 - k * 0.14, z + dz));
      glass.push(box(0.05, 0.6, 2.9, front - 0.05, 4.1, z + dz));                                         // janelas de cima
    }
    frame.push(box(3, 0.22, 10.6, front - 0.2, 3.55, z), box(2.4, 1, 10.2, front - 1.4, 4.15, z));        // marquise e 1º andar
    for (let dz = -5; dz <= 5; dz += 1.25) metal.push(box(0.05, 0.7, 0.05, front + 1.25, 4, z + dz));     // guarda-corpo
    metal.push(box(0.07, 0.07, 10.4, front + 1.25, 4.35, z), box(0.09, 0.09, 6.5, front + 1.7, 2.9, z));  // e braço das pistolas
    for (const dz of [-3, 0, 3]) lamps.push(box(0.5, 0.05, 1.1, front + 0.5, 3.4, z + dz));
    for (const dz of [-4.6, 4.6]) for (let k = 0; k < 4; k++) tyres.push({ x: front + 0.55, y: 0.2 + k * 0.36, z: z + dz });
    // mecânicos ao redor da vaga
    for (const [dx, dz, turn] of [[1.6, 2.1, -1.9], [1.6, -2.1, -1.2], [-1.7, 2.1, 1.9], [-1.7, -2.1, 1.2], [-1.8, 0, 1.57]]) {
      crew.push({ x: -(Math.abs(PIT.boxLane) + 0.2) + dx, z: z + dz, turn });
      shirts.push(t.c1);
    }
  });
  const add = (list, material) => group.add(new THREE.Mesh(merge(list), material));
  group.add(new THREE.Mesh(worldUv(merge(frame), 2.5), physical('concrete', { color: 0xd2d7df })));
  group.add(new THREE.Mesh(worldUv(merge(dark), 0.8), mat(0x2a3246, { roughness: 0.35, metalness: 0.6, normalMap: NORMALS.shutter })));
  add(glass, new THREE.MeshPhysicalMaterial({ color: 0x3a6491, metalness: 0.9, roughness: 0.04, clearcoat: 1 }));
  add(metal, mat(0x6d7482, { metalness: 0.7, roughness: 0.35 }));
  add(lamps, new THREE.MeshBasicMaterial({ color: new THREE.Color(0xfff1c8).multiplyScalar(3) }));
  instances(group, new THREE.TorusGeometry(0.25, 0.11, 8, 16).rotateX(Math.PI / 2), physical('rubber', { color: 0x222226 }), tyres);
  const limb = (r, len, x, y, z, tilt = 0) => new THREE.CapsuleGeometry(r, len, 2, 6).rotateX(tilt).translate(x, y, z);
  instances(group, merge([limb(0.11, 0.4, 0, 1, 0), limb(0.06, 0.32, -0.19, 1.02, 0.1, -0.7), limb(0.06, 0.32, 0.19, 1.02, 0.1, -0.7)]), mat(0xffffff), crew, shirts, true);
  instances(group, merge([limb(0.08, 0.5, -0.11, 0.38, 0), limb(0.08, 0.5, 0.11, 0.38, 0), box(0.15, 0.09, 0.28, -0.11, 0.05, 0.05), box(0.15, 0.09, 0.28, 0.11, 0.05, 0.05)]), mat(0x1c1f27), crew, null, true);
  instances(group, new THREE.SphereGeometry(0.15, 10, 8).translate(0, 1.48, 0), mat(0xffffff, { metalness: 0.3, roughness: 0.3 }), crew, shirts);
}

/* ---------- beira da pista ---------- */

function trackside(scene, track, w, wall) {
  const S = track.samples, posts = [], wires = [], tyres = [], colors = [], teeth = [], toothColors = [];
  const clear = (x, z, min) => !S.some(o => (o.x - x) ** 2 + (o.z - z) ** 2 < min ** 2);
  for (let i = 0; i < S.length; i += 2) {
    const p = S[i], q = S[(i + 2) % S.length];
    for (const side of [-1, 1]) {
      const at = (s, d) => [s.x + s.nx * d * side, s.z + s.nz * d * side];
      const [x, z] = at(p, wall);
      if (!clear(x, z, wall - 1)) continue;
      const r = relative(p.s, track.length);
      if (track.street && side === PIT.side && r > PIT.entry && r < PIT.exit) continue;
      posts.push({ x, y: 1.1, z, turn: p.heading });
      const [x2, z2] = at(q, wall);
      if (clear(x2, z2, wall - 1)) {
        const len = Math.hypot(x2 - x, z2 - z);
        for (const y of [1.6, 2.1, 2.6]) wires.push({ x: (x + x2) / 2, y, z: (z + z2) / 2, turn: Math.atan2(x2 - x, z2 - z), len, tilt: -Math.atan(p.slope) });
      }
      // barreira de pneus nas curvas fortes, do lado de fora
      if (!track.street && Math.abs(p.curv) > 1 / 130 && i % 4 === 0) {
        const [tx, tz] = at(p, wall - 0.9);
        if (!clear(tx, tz, wall - 2)) continue;
        for (let k = 0; k < 3; k++) {
          tyres.push({ x: tx, y: 0.16 + k * 0.3, z: tz });
          colors.push(k === 1 ? 0xd8202a : 0x1b1b1e);
        }
      }
    }
  }
  // gomos em relevo nas zebras
  for (let i = 0; i < S.length; i++) {
    const p = S[i];
    if (!p.kerb) continue;
    for (const side of [-1, 1]) {
      for (let k = 0; k < 2; k++) {
        const half = p.kerbW * 0.6, d = (w + half) * side, f = k * track.step / 2;
        teeth.push({ x: p.x + p.nx * d + Math.sin(p.heading) * f, y: 0.03 + half * Math.tan(p.kerb), z: p.z + p.nz * d + Math.cos(p.heading) * f, turn: p.heading });
        toothColors.push((i * 2 + k) % 2 ? 0xd8202a : 0xf2f2f2);
      }
    }
  }
  // zebras salsicha: gomos amarelos arredondados, altos, atrás da zebra de dentro
  const sausages = [];
  for (let i = 0; i < S.length; i++) {
    const p = S[i];
    if (!p.sausage) continue;
    for (let k = 0; k < 2; k++) {
      const d = (w + SAUSAGE.at) * p.sausage, f = k * track.step / 2;
      sausages.push({ x: p.x + p.nx * d + p.tx * f, y: 0.04 + p.kerbW * Math.tan(p.kerb), z: p.z + p.nz * d + p.tz * f, turn: p.heading });
    }
  }
  if (sausages.length) instances(scene, new THREE.CapsuleGeometry(0.24, 1.3, 4, 10).rotateX(Math.PI / 2).scale(1, 0.75, 1), mat(0xffd000, { roughness: 0.5 }), sausages);
  const steel = mat(0x8b929e, { metalness: 0.6, roughness: 0.45 });
  instances(scene, merge([cyl(0.05, 0.06, 2, 8, 0, 1, 0), box(0.04, 0.04, 0.5, 0, 2, 0)]), steel, posts);
  const wire = instances(scene, box(0.015, 0.015, 1), steel, wires);
  const d = new THREE.Object3D();
  wires.forEach((o, i) => {
    d.position.set(o.x, o.y, o.z); d.rotation.set(o.tilt, o.turn, 0, 'YXZ'); d.scale.set(1, 1, o.len); d.updateMatrix();
    wire.setMatrixAt(i, d.matrix);
  });
  instances(scene, new THREE.TorusGeometry(0.4, 0.17, 6, 12).rotateX(Math.PI / 2), physical('rubber'), tyres, colors);
  const profile = new THREE.CylinderGeometry(0.075, 0.075, 0.85, 6, 1, false, -Math.PI / 2, Math.PI)
    .rotateZ(Math.PI / 2).rotateX(-Math.PI / 2).scale(1, 0.75, 4);
  instances(scene, profile, physical('paint'), teeth, toothColors);
}

/* ---------- pórtico de largada ---------- */

function gantry(group, w) {
  const truss = [], housing = [], lamps = [];
  const bar = (a, b, r = 0.06) => {
    const A = new THREE.Vector3(...a), d = new THREE.Vector3(...b).sub(A);
    const g = new THREE.CylinderGeometry(r, r, d.length(), 7);
    g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.clone().normalize()));
    return g.translate(A.x + d.x / 2, A.y + d.y / 2, A.z + d.z / 2);
  };
  const half = w + 2;
  for (const z of [-0.45, 0.45]) {
    for (const s of [-1, 1]) {
      truss.push(bar([s * (half - 0.35), 0, z], [s * (half - 0.35), 7.6, z], 0.09), bar([s * (half + 0.35), 0, z], [s * (half + 0.35), 7.6, z], 0.09));
      for (let y = 0; y < 6.4; y += 0.8) truss.push(bar([s * (half - 0.35), y, z], [s * (half + 0.35), y + 0.8, z], 0.035));
    }
    truss.push(bar([-half, 6.4, z], [half, 6.4, z], 0.09), bar([-half, 7.6, z], [half, 7.6, z], 0.09));
    for (let x = -half, k = 0; x < half - 0.1; x += 1.2, k++) {
      const next = Math.min(x + 1.2, half);
      truss.push(bar([x, k % 2 ? 7.6 : 6.4, z], [next, k % 2 ? 6.4 : 7.6, z], 0.035));
    }
  }
  for (let k = -2; k <= 2; k++) {
    housing.push(box(0.55, 1.1, 0.25, k * 0.85, 5.75, -0.5));
    for (const y of [5.5, 6]) lamps.push(new THREE.CircleGeometry(0.19, 24).rotateY(Math.PI).translate(k * 0.85, y, -0.64));
  }
  const add = (list, material) => group.add(new THREE.Mesh(merge(list), material));
  add(truss, mat(0x9aa3b2, { metalness: 0.8, roughness: 0.35 }));
  add(housing, mat(0x15171c));
  add(lamps, mat(0x3a0d0d, { emissive: 0x550000 }));
}

export function buildDetail(scene, track, { garage, start, wall }) {
  const w = track.width / 2;
  if (!track.street && !track.landscape) trees(scene, track.samples);   // as outras têm paisagem própria
  grandstand(start, w);
  gantry(start, w);
  pits(garage);
  trackside(scene, track, w, wall);
}
