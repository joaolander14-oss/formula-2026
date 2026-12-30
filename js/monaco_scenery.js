// Pistas de rua (Mônaco e Jeddah): mar pela costa real, prédios do mapa, píeres, iates, palmeiras e o túnel.
import * as THREE from 'three';
import { PIT, relative } from './pit.js';

let seed = 41;
const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const SEA = 0.6;

// janelas desenhadas na hora: um andar e um vão por repetição
function windowTexture(lit) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 128;
  const g = canvas.getContext('2d');
  g.fillStyle = lit ? '#000' : '#fff';
  g.fillRect(0, 0, 128, 128);
  for (let x = 0; x < 2; x++) {
    for (let y = 0; y < 2; y++) {
      g.fillStyle = lit ? (rnd() < 0.55 ? '#ffc873' : '#000') : '#38495c';
      g.fillRect(x * 64 + 16, y * 64 + 12, 32, 40);
      if (!lit) { g.fillStyle = '#d8d4cc'; g.fillRect(x * 64 + 12, y * 64 + 52, 40, 5); }
    }
  }
  const t = new THREE.CanvasTexture(canvas);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

export function buildTown(def, scene, track, ground, terrain) {
  const S = track.samples, L = track.length, w = track.width / 2;
  const roadDistance = (x, z) => Math.sqrt(S.reduce((m, p) => Math.min(m, (p.x - x) ** 2 + (p.z - z) ** 2), Infinity));

  // ---------- mar: no OpenStreetMap a água fica à direita da linha de costa ----------
  const segments = [];
  for (const line of def.coast) {
    for (let i = 1; i < line.length; i++) segments.push([...line[i - 1], line[i][0] - line[i - 1][0], line[i][1] - line[i - 1][1]]);
  }
  const inLagoon = (x, z) => (def.lagoons ?? []).some(ring => {
    let hit = false;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const [ax, az] = ring[i], [bx, bz] = ring[j];
      if (az > z !== bz > z && x < (bx - ax) * (z - az) / (bz - az) + ax) hit = !hit;
    }
    return hit;
  });
  const atSea = (x, z) => {
    if (inLagoon(x, z)) return true;
    let best = Infinity, wet = false;
    for (const [ax, az, dx, dz] of segments) {
      const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)));
      const px = x - ax - dx * t, pz = z - az - dz * t, d = px * px + pz * pz;
      // em empate (vértice comum) decide o segmento mais "de frente"
      const facing = Math.abs(px * -dz + pz * dx) / Math.hypot(dx, dz || 1e-6);
      if (d < best - 0.01 || (d < best + 0.01 && facing > 0)) { best = d; wet = px * -dz + pz * dx > 0; }
    }
    return wet;
  };
  // morro atrás da cidade
  const hill = road => (def.lagoons ? 0 : Math.min(130, Math.max(0, road - 170) * 0.28));
  const vertex = ground.geometry.attributes.position;
  for (let i = 0; i < vertex.count; i++) {
    const x = vertex.getX(i), z = vertex.getZ(i), road = roadDistance(x, z);
    if (road > w + track.wall + 5 && atSea(x, z)) vertex.setY(i, -5);
    else if (!def.lagoons && road > 170) vertex.setY(i, vertex.getY(i) + hill(road));
  }
  vertex.needsUpdate = true;
  // o morro ganha verde por cima do piso de cidade
  const tone = [];
  for (let i = 0; i < vertex.count; i++) {
    const green = def.lagoons ? 0 : Math.min(1, Math.max(0, (roadDistance(vertex.getX(i), vertex.getZ(i)) - 190) / 90));
    tone.push(1 - 0.5 * green, 1 - 0.12 * green, 1 - 0.62 * green);
  }
  ground.geometry.setAttribute('color', new THREE.Float32BufferAttribute(tone, 3));
  ground.material.vertexColors = true;
  ground.material.needsUpdate = true;
  ground.geometry.computeVertexNormals();
  const water = new THREE.Mesh(new THREE.PlaneGeometry(3400, 3400).rotateX(-Math.PI / 2),
    new THREE.MeshPhysicalMaterial({ color: 0x0e5a7d, roughness: 0.1, metalness: 0.3, clearcoat: 1 }));
  water.position.y = SEA;
  water.userData.noDrape = true;
  if (def.coast.length) scene.add(water);   // Madri não tem mar

  const unit = new THREE.BoxGeometry(1, 1, 1), dummy = new THREE.Object3D(), color = new THREE.Color();
  function many(geometry, material, items) {
    if (!items.length) return;
    const mesh = new THREE.InstancedMesh(geometry, material, items.length);
    items.forEach((o, i) => {
      dummy.position.set(o.x, o.y, o.z);
      dummy.rotation.set(0, o.h ?? 0, 0);
      dummy.scale.set(o.sx ?? 1, o.sy ?? 1, o.sz ?? 1);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
      mesh.setColorAt(i, color.set(o.color ?? 0xffffff));
    });
    mesh.userData.noDrape = true;
    mesh.receiveShadow = true;
    scene.add(mesh);
  }
  const paintable = () => new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.6 });

  // ---------- píeres e iates ----------
  const blocks = [], hulls = [], cabins = [];
  for (const pier of def.piers ?? []) {
    for (let i = 1; i < pier.length; i++) {
      const [ax, az] = pier[i - 1], [bx, bz] = pier[i], len = Math.hypot(bx - ax, bz - az), h = Math.atan2(bx - ax, bz - az);
      if (len < 2) continue;
      blocks.push({ x: (ax + bx) / 2, y: SEA + 0.4, z: (az + bz) / 2, h, sx: 3, sy: 0.8, sz: len, color: 0xb9b4a8 });
      for (let d = 6; d < len - 4; d += 8) {
        for (const side of [-1, 1]) {
          const x = ax + (bx - ax) * d / len + Math.cos(h) * side * 10, z = az + (bz - az) * d / len - Math.sin(h) * side * 10;
          if (rnd() < 0.25 || !atSea(x, z) || roadDistance(x, z) < 20) continue;
          const long = 9 + rnd() * 9, turn = h + Math.PI / 2;
          hulls.push({ x, y: SEA + 0.6, z, h: turn, sx: long / 4, sy: 1.2, sz: long, color: [0xf6f7f8, 0xf6f7f8, 0x1d2b45, 0xe9e4da][Math.floor(rnd() * 4)] });
          cabins.push({ x, y: SEA + 1.8, z, h: turn, sx: long / 6, sy: 1.3, sz: long * 0.45, color: 0xffffff });
          if (long > 14) cabins.push({ x, y: SEA + 2.9, z, h: turn, sx: long / 9, sy: 0.9, sz: long * 0.22, color: 0x34465c });
        }
      }
    }
  }
  // casco com proa: um prisma de cinco lados
  const hull = new THREE.BufferGeometry().copy(new THREE.CylinderGeometry(0.5, 0.4, 1, 5)).scale(1, 1, 1);
  many(hull, paintable(), hulls);
  many(unit, paintable(), cabins);

  // ---------- prédios ----------
  const pos = [], uv = [], col = [];
  const vertexAt = (x, y, z, u, v) => { pos.push(x, y, z); uv.push(u, v); col.push(color.r, color.g, color.b); };
  const tints = [0xf2d9b1, 0xf3c7a0, 0xf6e7c8, 0xe9b9a0, 0xfaf3e6, 0xd9c3a5, 0xf0d28c, 0xcfd6dd, 0xe7a98a];
  // não pode cobrir a pista, os boxes nem a arquibancada da largada
  const blocked = (x, z) => {
    let best = Infinity, p = null;
    for (const s of S) { const d = (s.x - x) ** 2 + (s.z - z) ** 2; if (d < best) { best = d; p = s; } }
    const d = Math.sqrt(best), lateral = (x - p.x) * p.nx + (z - p.z) * p.nz, r = relative(p.s, L);
    if (d < w + track.wall + 1.2) return true;
    if (r > PIT.entry && r < PIT.exit && lateral * PIT.side > 0 && d < Math.abs(PIT.boxLane) + 9) return true;
    return r > -50 && r < 95 && lateral * PIT.side < 0 && d < 40;
  };
  const inside = (x, z, ring) => {
    let hit = false;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      if (ring[i].y > z !== ring[j].y > z && x < (ring[j].x - ring[i].x) * (z - ring[i].y) / (ring[j].y - ring[i].y) + ring[i].x) hit = !hit;
    }
    return hit;
  };
  let count = 0;
  for (const [height, ...flat] of def.buildings) {
    const ring = [];
    for (let i = 0; i < flat.length; i += 2) ring.push(new THREE.Vector2(flat[i], flat[i + 1]));
    if (ring.length < 3) continue;
    const covers = S.some(p => inside(p.x, p.z, ring));
    const touches = ring.some((a, i) => {
      const b = ring[(i + 1) % ring.length], steps = Math.ceil(a.distanceTo(b) / 3);
      for (let k = 0; k < steps; k++) if (blocked(a.x + (b.x - a.x) * k / steps, a.y + (b.y - a.y) * k / steps)) return true;
      return false;
    });
    if (covers || touches) continue;
    const cx = ring.reduce((a, p) => a + p.x, 0) / ring.length, cz = ring.reduce((a, p) => a + p.y, 0) / ring.length;
    const base = terrain(cx, cz).y + hill(roadDistance(cx, cz));
    const tall = height === 12 ? 14 + rnd() * 16 : height;
    const low = base - 8, top = base + tall;
    color.set(tints[count++ % tints.length]);
    let run = 0;
    for (let i = 0; i < ring.length; i++) {
      const a = ring[i], b = ring[(i + 1) % ring.length], len = a.distanceTo(b), u0 = run / 6, u1 = (run += len) / 6, v = (top - low) / 6.4;
      for (const [p, y, tu, tv] of [[a, low, u0, 0], [b, low, u1, 0], [b, top, u1, v], [a, low, u0, 0], [b, top, u1, v], [a, top, u0, v]]) vertexAt(p.x, y, p.y, tu, tv);
    }
    color.multiplyScalar(0.55);
    for (const tri of THREE.ShapeUtils.triangulateShape(ring, [])) for (const k of tri) vertexAt(ring[k].x, top, ring[k].y, 0.02, 0.02);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.computeVertexNormals();
  const walls = new THREE.MeshStandardMaterial({
    vertexColors: true, map: windowTexture(false), emissiveMap: windowTexture(true), emissive: 0x000000, roughness: 0.75, side: THREE.DoubleSide,
  });
  const town = new THREE.Mesh(g, walls);
  town.userData.noDrape = true;
  town.castShadow = town.receiveShadow = true;
  scene.add(town);

  // ---------- túnel ----------
  const [from, to] = track.tunnel ?? [1, 0];   // sem túnel, nada é desenhado
  const concrete = new THREE.MeshStandardMaterial({ color: 0x9b978d, emissive: 0x3a352c, roughness: 0.85, side: THREE.DoubleSide });
  const lamp = new THREE.MeshBasicMaterial({ color: new THREE.Color(0xfff0c4).multiplyScalar(2.6), side: THREE.DoubleSide });
  const reach = w + track.wall + 0.5;
  // faixa ao longo do túnel entre dois pontos (lateral, altura) do corte
  function sheet(a, b, material) {
    const list = [];
    for (let i = 1; i < S.length; i++) {
      const p = S[i - 1], q = S[i];
      if (p.s < from || q.s > to) continue;
      const at = (s, [lat, h]) => [s.x + s.nx * lat, s.y + h, s.z + s.nz * lat];
      list.push(...at(p, a), ...at(p, b), ...at(q, a), ...at(q, a), ...at(p, b), ...at(q, b));
    }
    const mesh = new THREE.BufferGeometry();
    mesh.setAttribute('position', new THREE.Float32BufferAttribute(list, 3));
    mesh.computeVertexNormals();
    const m = new THREE.Mesh(mesh, material);
    m.userData.noDrape = true;
    m.castShadow = m.receiveShadow = true;
    scene.add(m);
  }
  if (track.tunnel) {
    sheet([-reach, 5.2], [reach, 5.2], concrete);     // teto
    sheet([-reach, 6.4], [reach, 6.4], concrete);
    sheet([-reach, -0.1], [-reach, 6.4], concrete);   // parede do lado do morro
    sheet([reach, 4.3], [reach, 6.4], concrete);      // viga do lado do mar, que fica aberto entre pilares
    for (const lat of [-3, 3]) sheet([lat - 0.18, 5.17], [lat + 0.18, 5.17], lamp);
  }
  S.forEach((p, i) => {
    if (p.s < from || p.s > to || i % 2) return;
    blocks.push({ x: p.x + p.nx * reach, y: p.y + 2.2, z: p.z + p.nz * reach, h: p.heading, sx: 0.7, sy: 4.4, sz: 1.1, color: 0xa7a399 });
  });
  many(unit, paintable(), blocks);

  // ---------- palmeiras atrás dos muros ----------
  if (def.palms) {
    const trunks = [], leaves = [];
    for (let i = 0; i < S.length; i += 7) {
      const p = S[i], side = (i / 7) % 2 ? 1 : -1, away = w + track.wall + 3 + rnd() * 4;
      const x = p.x + p.nx * side * away, z = p.z + p.nz * side * away;
      if (blocked(x, z) || atSea(x, z)) continue;
      const y = terrain(x, z).y - 0.6, tall = 6 + rnd() * 3;
      trunks.push({ x, y: y + tall / 2, z, sx: 0.35, sy: tall, sz: 0.35, color: 0x8a6a48 });
      for (let k = 0; k < 6; k++) {
        const h = k * Math.PI / 3 + rnd();
        leaves.push({ x: x + Math.sin(h) * 1.5, y: y + tall - 0.1, z: z + Math.cos(h) * 1.5, h, sx: 0.7, sy: 0.14, sz: 3.2, color: 0x2f7a3c });
      }
    }
    many(unit, paintable(), trunks);
    many(unit, paintable(), leaves);
  }

  return {
    atSea,
    blocked,
    night(on) {
      walls.emissive.setHex(on ? 0xffffff : 0x000000);
      walls.emissiveIntensity = 0.9;
    },
  };
}
