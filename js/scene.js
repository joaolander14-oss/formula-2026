// Tudo que é visual: cenário e carro.
import * as THREE from 'three';
import { createThermal, stepThermal, glowColor, tyreScale, INFO, WHEELS } from './thermal.js';
import { TEAMS, TRACK } from './config.js';
import { buildDetail } from './detail.js';
import { physical, worldUv } from './materials.js';
import { NORMALS } from './normals.js';
import { PIT, relative, boxPosition, laneOffset } from './pit.js';

const mat = (color, extra = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.8, ...extra });

// faixa ao longo da pista entre os deslocamentos laterais a e b
function ribbon(track, a, b, y, colorAt, filter = () => true, finish = 'paint', metres = 3) {
  const pos = [], col = [], uvs = [], S = track.samples, c = new THREE.Color();
  for (let i = 0; i < S.length; i++) {
    if (!filter(S[i], i)) continue;
    const p = S[i], q = S[(i + 1) % S.length];
    const A = s => (typeof a === 'function' ? a(s) : a), B = s => (typeof b === 'function' ? b(s) : b);
    const v = [[p, A(p)], [p, B(p)], [q, A(q)], [q, A(q)], [p, B(p)], [q, B(q)]];
    c.set(colorAt(i));
    for (const [s, o] of v) {
      pos.push(s.x + s.nx * o, s.y + (typeof y === 'function' ? y(s, o) : y), s.z + s.nz * o);
      col.push(c.r, c.g, c.b);
      uvs.push((s.x + s.nx * o) / metres, -(s.z + s.nz * o) / metres);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  g.computeVertexNormals();
  const m = new THREE.Mesh(g, physical(finish, { vertexColors: true, side: THREE.DoubleSide }));
  m.receiveShadow = true;
  m.userData.noDrape = m.userData.flat = true;
  return m;
}

// direção do sol: baixo, à frente na reta principal
export const LOOKS = {
  dusk: {
    sky: 0x6a4a86, fog: 0xc9785a, hemi: [0xffc4a0, 0x3a3048, 1.0], light: [0xffa45c, 2.4],
    rays: { direction: [0.95, 0.13, 0.23], color: 0xffa14a, size: 60, glow: 4, strength: 1.15 },
    neon: false, bloom: true, night: 0.8,
  },
  night: {
    sky: 0x070a18, hemi: [0x5a6cb0, 0x141a22, 1.25], light: [0xaac4ff, 1.4],
    rays: { direction: [0.9, 0.24, 0.35], color: 0x9fbcff, size: 32, glow: 2, strength: 0.4 },
    neon: true, bloom: true, night: 0.65,
  },
  day: {
    sky: 0x8fc4ee, hemi: [0xdcefff, 0x4d6b3a, 1.3], light: [0xfff2d8, 2],
    rays: { direction: [0.82, 0.42, 0.38], color: 0xfff0c8, size: 36, glow: 5, strength: 0.4 },
    neon: false, bloom: false, night: 1,
  },
};

function instancedBoxes(list) {
  const mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), mat(0xffffff), list.length);
  const d = new THREE.Object3D(), c = new THREE.Color();
  list.forEach((b, i) => {
    d.position.set(b.x, b.y, b.z);
    d.scale.set(b.sx, b.sy, b.sz);
    d.updateMatrix();
    mesh.setMatrixAt(i, d.matrix);
    mesh.setColorAt(i, c.set(b.color));
  });
  return mesh;
}

export function buildWorld(scene, track, terrain) {
  scene.background = new THREE.Color(0x8fc4ee);
  scene.fog = new THREE.Fog(0x8fc4ee, 300, 1400);
  const hemi = new THREE.HemisphereLight(0xdcefff, 0x4d6b3a, 1.3);
  scene.add(hemi);

  // chão: uma malha que acompanha o relevo, um pouco abaixo do asfalto
  const plane = new THREE.PlaneGeometry(3200, 3200, 300, 300).rotateX(-Math.PI / 2);
  const vertex = plane.attributes.position;
  for (let i = 0; i < vertex.count; i++) {
    const { y, road } = terrain(vertex.getX(i), vertex.getZ(i));
    let low = y;
    // perto da pista o chão fica abaixo do trecho mais baixo ao redor, para não furar o asfalto
    if (road < 34) for (const p of track.samples) if ((p.x - vertex.getX(i)) ** 2 + (p.z - vertex.getZ(i)) ** 2 < 400) low = Math.min(low, p.y);
    vertex.setY(i, low - (road < 34 ? (track.street ? 0.6 : 1.6) : 0.15));
  }
  plane.computeVertexNormals();
  const ground = new THREE.Mesh(worldUv(plane, 9), physical(track.street ? 'concrete' : 'grass', { color: track.street ? 0x8d8a82 : TRACK.grass ?? 0x63a84a }));
  ground.userData.noDrape = ground.userData.flat = true;
  ground.receiveShadow = true;
  scene.add(ground);

  const w = track.width / 2;
  // gramado colado na pista, até o muro
  const rel = p => relative(p.s, track.length);
  const inPit = p => rel(p) >= PIT.entry && rel(p) < PIT.exit;
  for (const side of [-1, 1]) {
    // na rua é calçada estreita; do lado dos boxes, o piso vai até as garagens
    const reach = p => side * (w + (!track.street ? 17 : side === PIT.side && inPit(p) ? Math.abs(PIT.boxLane) + 3 - w : track.wall + 0.4));
    scene.add(ribbon(track, side * w, reach, -0.05, () => (track.street ? 0x77767a : TRACK.grass ?? 0x63a84a), undefined, track.street ? 'concrete' : 'grass', track.street ? 3 : 9));
  }
  scene.add(ribbon(track, -w, w, 0, () => 0x474b51, undefined, 'asphalt', 4));
  scene.add(ribbon(track, -w + 0.2, -w + 0.5, 0.01, () => 0xffffff));
  scene.add(ribbon(track, w - 0.5, w - 0.2, 0.01, () => 0xffffff));
  // zebras em rampa: quanto mais fechada a curva, mais alta a borda de fora
  const curve = p => p.kerb > 0;
  const kerb = i => (i % 2 ? 0xd8202a : 0xf2f2f2);
  const ramp = (p, o) => 0.03 + Math.max(0, Math.abs(o) - w) * Math.tan(p.kerb);
  const edge = p => w + p.kerbW;
  const top = p => 0.03 + p.kerbW * Math.tan(p.kerb);
  for (const side of [-1, 1]) {
    scene.add(ribbon(track, p => side * w, p => side * edge(p), ramp, kerb, curve));
    scene.add(ribbon(track, p => side * edge(p), p => side * (edge(p) + 0.7), (p, o) => (Math.abs(o) > edge(p) + 0.3 ? -0.05 : top(p)), () => 0x8a8f98, curve, 'concrete', 3));
  }
  // marcas das zonas de modo X
  scene.add(ribbon(track, -0.12, 0.12, 0.012, () => 0x3fd0ff, (p, i) => p.zone && i % 3 === 0));

  // pit lane à esquerda da reta principal
  const lane = (from, to, y, color, finish = 'paint') => {   // eslint-disable-line
    const pos = [], uvs = [];
    for (let i = 0; i < track.samples.length; i++) {
      const p = track.samples[i], q = track.samples[(i + 1) % track.samples.length];
      if (!inPit(p) || !inPit(q)) continue;
      const a = laneOffset(rel(p)), b = laneOffset(rel(q));
      for (const [s, o] of [[p, a + from], [p, a + to], [q, b + from], [q, b + from], [p, a + to], [q, b + to]]) {
        pos.push(s.x + s.nx * o, s.y + y, s.z + s.nz * o);
        uvs.push((s.x + s.nx * o) / 4, -(s.z + s.nz * o) / 4);
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    g.computeVertexNormals();
    const m = new THREE.Mesh(g, physical(finish, { color, side: THREE.DoubleSide }));
    m.receiveShadow = true;
    m.userData.noDrape = m.userData.flat = true;
    scene.add(m);
  };
  lane(-2.6, 2.6, 0.014, 0x585d67, 'asphalt');
  const side = PIT.side;
  lane(side * 2.6, side * 6.6, 0.012, 0x868c96, 'concrete');   // piso das vagas, diante das garagens
  lane(-side * 2.4, -side * 2.6, 0.022, 0xffffff);
  lane(side * 2.4, side * 2.6, 0.022, 0xffd400);
  const s0 = track.samples[0], garage = new THREE.Group();
  garage.position.set(s0.x, 0, s0.z);
  garage.rotation.y = s0.heading;
  garage.scale.x = side < 0 ? -1 : 1;   // desenhados à direita: espelha quando os boxes são à esquerda
  // caixas de todos os tamanhos e cores numa só chamada de desenho: um cubo escalado por instância
  const boxes = [];
  const block = (sx, sy, sz, color, x, y, z) => boxes.push({ sx, sy, sz, color, x, y, z });   // -x é a direita do piloto
  const pitWall = new THREE.Mesh(worldUv(new THREE.BoxGeometry(0.4, 0.9, PIT.limitEnd - PIT.limitStart - 20, 1, 1, 80), 2.2), physical('concrete', { color: 0xd4d7dc, normalMap: NORMALS.slabs }));
  pitWall.position.set(-PIT.wall, 0.45, (PIT.limitStart + PIT.limitEnd) / 2);
  garage.add(pitWall);
  TEAMS.forEach((t, i) => {
    const z = boxPosition(i);
    block(2.4, 0.02, 7, t.c1, -(Math.abs(PIT.boxLane) + 0.2), 0.03, z);         // vaga
    block(2.5, 3.4, 10, 0x8a93a3, -(Math.abs(PIT.boxLane) + 4.2), 1.7, z);      // garagem
    block(0.15, 0.7, 10, t.c1, -(Math.abs(PIT.boxLane) + 2.9), 3.1, z);         // letreiro
  });
  for (const z of [PIT.limitStart, PIT.limitEnd]) block(5.2, 0.02, 0.6, 0xff2d2d, -Math.abs(PIT.lane), 0.03, z);
  garage.add(instancedBoxes(boxes));
  scene.add(garage);

  // muros
  const wall = w + track.wall, S = track.samples;
  const wallGeo = worldUv(new THREE.BoxGeometry(0.5, 1.1, track.step * 2.1), 2.2);
  const walls = new THREE.InstancedMesh(wallGeo, physical('concrete', { color: 0xd4d7dc, normalMap: NORMALS.slabs }), S.length);
  const d = new THREE.Object3D();
  let n = 0;
  for (let i = 0; i < S.length; i += 2) {
    for (const side of [-1, 1]) {
      const p = S[i], x = p.x + p.nx * wall * side, z = p.z + p.nz * wall * side;
      // não fecha o pit lane nem coloca muro dentro de outro trecho da pista
      if (track.street && side === PIT.side && inPit(p)) continue;
      if (S.some(o => (o.x - x) ** 2 + (o.z - z) ** 2 < (wall - 1) ** 2)) continue;
      d.position.set(x, 0.55, z);
      d.rotation.set(-Math.atan(p.slope), p.heading, 0, 'YXZ');
      d.updateMatrix();
      walls.setMatrixAt(n++, d.matrix);
    }
  }
  walls.count = n;
  scene.add(walls);

  // linha quadriculada (arquibancada e pórtico ficam em detail.js)
  const p0 = S[0], start = new THREE.Group();
  start.position.set(p0.x, 0, p0.z);
  start.rotation.y = p0.heading;
  start.scale.x = side < 0 ? -1 : 1;   // arquibancada principal do lado oposto ao dos boxes
  const checker = [];
  const box = (sx, sy, sz, color, x, y, z) => checker.push({ sx, sy, sz, color, x, y, z });
  for (let i = 0; i < track.width; i++) {
    for (let j = 0; j < 2; j++) box(1, 0.02, 1, (i + j) % 2 ? 0x111111 : 0xffffff, -w + i + 0.5, 0.02, j - 0.5);
  }
  start.add(instancedBoxes(checker));
  scene.add(start);
  buildDetail(scene, track, { garage, start, wall });

  const sun = new THREE.DirectionalLight(0xfff2d8, 2);
  sun.castShadow = true;
  scene.add(sun, sun.target);
  // visuais: céu, luzes e o sol (ou lua) que gera os god rays
  const setLook = (name, water = 0) => {
    const look = LOOKS[name] ?? LOOKS.dusk;
    scene.background.set(look.sky);
    scene.fog.color.set(look.fog ?? look.sky);
    hemi.color.set(look.hemi[0]);
    hemi.groundColor.set(look.hemi[1]);
    hemi.intensity = look.hemi[2];
    sun.color.set(look.light[0]);
    sun.intensity = look.light[1] * (1 - 0.65 * water);
    // chuva: céu cinza e menos visibilidade
    const grey = new THREE.Color(name === 'night' ? 0x0c1018 : 0x6d7682);
    scene.background.lerp(grey, 0.8 * water);
    scene.fog.color.lerp(grey, 0.8 * water);
    scene.fog.near = 300 - 240 * water;
    scene.fog.far = 1400 - 950 * water;
    return look;
  };
  return { sun, ground, garage, start, setLook };
}

const clamp01 = v => Math.max(0, Math.min(1, v));
// pinta o brilho de cada peça com a temperatura dela
function heatCar(u, car, dt) {
  if (dt <= 0) return;
  // o seu carro já calcula as temperaturas na simulação; os adversários calculam aqui
  if (car.thermal) u.thermal = car.thermal;
  else {
    if (u.thermalOwner !== car) { u.thermalOwner = car; u.thermal = createThermal(car); }
    stepThermal(u.thermal, car, dt);
  }
  const t = u.thermal.temps;
  const show = (key, r, g, b) => {
    u.glows[key].color.setRGB(r, g, b);
    u.hot[key].visible = r > 0.004;
  };
  const paint = (key, id, force) => {
    const [r, g, b] = glowColor(t[id], INFO[id].material);
    show(key, r * force, g * force, b * force);
  };
  paint('exhaust', 'exhaust', 1.1);
  paint('engine', 'engine', 0.6);
  paint('sideL', 'sideL', 0.55);
  paint('sideR', 'sideR', 0.55);
  paint('floor', 'floor', 2);
  const [red, orange, yellow, limit] = tyreScale(car).cores;
  for (const w of WHEELS) {
    paint('disc' + w, 'disc' + w, 3);
    paint('rim' + w, 'rim' + w, 1.6);
    // pneu: vermelho no todo, laranja no meio e amarelo na faixa que mais toca o chão
    const T = t['tyre' + w];
    const a = clamp01((T - red) / 8), b = clamp01((T - orange) / 9), c = clamp01((T - yellow) / 10);
    const near = clamp01((T - (limit - 8)) / 8);   // quase estourando
    show('tyre' + w, 0.28 * a, 0.004 * a, 0);
    show('mid' + w, 0.24 * b, 0.11 * b, 0);
    show('spot' + w, 0.34 * c + 0.1 * near, 0.46 * c + 0.2 * near, 0.03 * c + 0.12 * near);
  }
}

// esconde o que quebrou
function showDamage(u, d) {
  for (const m of u.wingF) m.visible = !d || d.hp.wingF > 0;
  for (const m of u.wingR) m.visible = !d || d.hp.wingR > 0;
  u.frontFlap.visible = !d || d.hp.wingF > 0.6;
  u.rearFlap.visible = !d || d.hp.wingR > 0.6;
  WHEELS.forEach((w, i) => {
    const flat = !!d?.tyre[w];
    u.hubs[i].visible = !d?.wheel[w];
    u.hubs[i].position.y = flat ? 0.3 : 0.36;   // a ponta do carro abaixa no pneu estourado
    for (const m of u.tyres[i]) m.visible = !flat;
    if (flat) for (const key of ['tyre', 'mid', 'spot']) u.hot[key + w].visible = false;
  });
}

export function updateCarMesh(mesh, car, dt) {
  const u = mesh.userData;
  // na zebra o carro treme
  const shake = (car.rumble ?? 0) * Math.sin(performance.now() * 0.09);
  mesh.position.set(car.x, (car.y ?? 0) + shake * 0.025, car.z);
  mesh.rotation.set(-(car.pitch ?? 0), car.heading, (car.roll ?? 0) + shake * 0.012, 'YXZ');
  for (const w of u.wheels) w.rotation.x += (car.v / 0.36) * dt;
  // quanto mais devagar, mais a roda abre: ~55° parado, ~24° acima de 250 km/h
  // (exagerado em relação à física, para se ver da câmera de trás)
  const opening = 0.42 + 0.54 * Math.max(0, 1 - car.v / 70);
  const turn = -Math.sign(car.steer) * Math.abs(car.steer) ** 0.5 * opening;
  for (const h of u.steering) h.rotation.y = turn;
  u.frontFlap.rotation.x = -0.35 * (1 - car.aero);
  u.rearFlap.rotation.x = -0.6 * (1 - car.aero);
  heatCar(u, car, dt);
  showDamage(u, car.damage);
  const flash = car.harvesting && Math.floor(performance.now() / 120) % 2;
  u.rain.material.color.set(flash ? 0xff2222 : 0x551111).multiplyScalar(flash ? 5 : 1);
}
