// Placas com os nomes das curvas e das zonas, entrada dos boxes e telões com imagem ao vivo.
import * as THREE from 'three';
import { PIT } from './pit.js';

const W = 8, H = 4.5;   // tela dos telões, em metros

function canvasTexture(width, height, draw) {
  const canvas = document.createElement('canvas');
  canvas.width = width; canvas.height = height;
  const g = canvas.getContext('2d');
  draw?.(g);
  const t = new THREE.CanvasTexture(canvas);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return { t, g };
}

function board(title, under, back, ink) {
  const { t } = canvasTexture(512, 192, g => {
    g.fillStyle = back; g.fillRect(0, 0, 512, 192);
    g.strokeStyle = ink; g.lineWidth = 8; g.strokeRect(8, 8, 496, 176);
    g.fillStyle = ink; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.font = '900 76px system-ui, sans-serif'; g.fillText(title, 256, under ? 72 : 100, 468);
    if (under) { g.font = '700 44px system-ui, sans-serif'; g.fillText(under, 256, 144, 468); }
  });
  return new THREE.MeshStandardMaterial({ map: t, roughness: 0.55 });
}

export function createTrackside(scene, track) {
  const S = track.samples, L = track.length, w = track.width / 2;
  const at = s => S[((Math.round(s / track.step) % S.length) + S.length) % S.length];
  const spot = (s, lat, up = 0) => {
    const p = at(s);
    return new THREE.Vector3(p.x + p.nx * lat, p.y + up, p.z + p.nz * lat);
  };
  const clear = (v, min) => !S.some(o => (o.x - v.x) ** 2 + (o.z - v.z) ** 2 < min ** 2);
  // vira a face (+z) para quem vem chegando, "back" metros antes
  const face = (object, s, back) => {
    const eye = spot(s - back, 0);
    object.rotation.y = Math.atan2(eye.x - object.position.x, eye.z - object.position.z);
  };
  const post = new THREE.MeshStandardMaterial({ color: 0x59606c, metalness: 0.6, roughness: 0.45 });
  const frame = new THREE.MeshStandardMaterial({ color: 0x0d0f13, roughness: 0.6 });
  const unit = new THREE.BoxGeometry(1, 1, 1);
  const add = object => { object.traverse(o => { o.userData.noDrape = true; }); scene.add(object); return object; };
  const bar = (parent, sx, sy, sz, x, y, z, material = post) => {
    const m = new THREE.Mesh(unit, material);
    m.scale.set(sx, sy, sz); m.position.set(x, y, z);
    parent.add(m);
    return m;
  };

  // placa em dois postes, do lado de fora, antes do ponto s
  function signAt(s, side, material, width = 3.4) {
    const lat = w + Math.min(track.wall - 0.7, 5), pos = spot(s, side * lat);
    if (!clear(pos, lat - 0.8)) return null;
    const group = new THREE.Group(), height = width * 0.375;
    group.position.copy(pos);
    face(group, s, 45);
    const plate = new THREE.Mesh(new THREE.PlaneGeometry(width, height), material);
    plate.position.set(0, 1.5 + height / 2, 0.06);
    plate.layers.set(1);
    group.add(plate);
    bar(group, width, height, 0.08, 0, 1.5 + height / 2, -0.02, frame);
    for (const x of [-width * 0.38, width * 0.38]) bar(group, 0.12, 1.5, 0.12, x, 0.75, 0);
    return add(group);
  }

  // nome de cada curva
  const bend = s => { let c = 0; for (let d = 0; d <= 90; d += 3) if (Math.abs(at(s + d).curv) > Math.abs(c)) c = at(s + d).curv; return c; };
  track.corners.forEach(([s, name], i) => signAt(s - 20, bend(s - 20) > 0 ? 1 : -1, board(`CURVA ${i + 1}`, name.toUpperCase(), '#f4f4f4', '#10131a')));
  // zonas de modo X
  const zone = board('MODO X', 'ASA ABERTA', '#0b2233', '#3fd0ff');
  for (const z of track.zones) signAt(S[z.from].s + 8, -PIT.side, zone);
  // entrada dos boxes
  signAt(L + PIT.entry - 25, PIT.side, board('PIT', 'ENTRADA', '#10131a', '#ffd400'), 3);

  // telões: imagem ao vivo do seu carro, com uma tarja por baixo
  const target = new THREE.WebGLRenderTarget(384, 216, { type: THREE.HalfFloatType });
  const live = new THREE.MeshBasicMaterial({ map: target.texture });
  const strip = canvasTexture(768, 72);
  const caption = new THREE.MeshBasicMaterial({ map: strip.t });
  const screens = [];
  const spots = [track.street ? 200 : 120, ...track.corners.map(([s]) => s - 40)];
  for (const s of spots) {
    if (screens.some(o => Math.abs(o.s - s) < 700)) continue;
    const curv = bend(s), out = curv > 0 ? 1 : -1;
    let pos = null;
    for (const side of [out, -out]) {
      const lat = w + track.wall + 6, p = spot(s, side * lat);
      if (clear(p, lat - 2)) { pos = p; break; }
    }
    if (!pos) continue;
    const group = new THREE.Group();
    group.position.copy(pos);
    face(group, s, 70);
    const picture = new THREE.Mesh(new THREE.PlaneGeometry(W, H), live);
    picture.position.set(0, 6.6, 0.16);
    const line = new THREE.Mesh(new THREE.PlaneGeometry(W, W * 72 / 768), caption);
    line.position.set(0, 6.6 - H / 2 - W * 36 / 768, 0.16);
    group.add(picture, line);
    bar(group, W + 0.4, H + W * 72 / 768 + 0.4, 0.3, 0, 6.6 - W * 36 / 768, 0, frame);
    for (const x of [-W * 0.4, W * 0.4]) {
      bar(group, 0.22, 4.4, 0.22, x, 2.2, -0.2);
      bar(group, 0.14, 4.6, 0.14, x, 2.2, -1.2).rotation.x = 0.22;
    }
    screens.push({ s, group: add(group) });
  }

  const camera = new THREE.PerspectiveCamera(36, W / H, 0.5, 600);
  camera.layers.enable(1);
  const eye = new THREE.Vector3(), aim = new THREE.Vector3();
  // ângulos que o diretor de TV vai trocando: atrás, ao lado, de frente, de cima
  const SHOTS = [[0, 2.6, -8], [6.5, 1.3, 1], [2.5, 1.2, 9], [0.5, 11, -6]];
  let frameNo = 0, clock = 0, written = '';
  return {
    screens,
    update(renderer, car, dt, viewer, text, hidden = []) {
      clock += dt;
      if (text !== written) {
        written = text;
        const g = strip.g;
        g.fillStyle = '#10131a'; g.fillRect(0, 0, 768, 72);
        g.fillStyle = '#d8202a'; g.fillRect(0, 0, 190, 72);
        g.fillStyle = '#fff'; g.textBaseline = 'middle'; g.font = '900 38px system-ui, sans-serif';
        g.textAlign = 'center'; g.fillText('AO VIVO', 95, 38);
        g.textAlign = 'left'; g.fillText(text, 214, 38, 540);
        strip.t.needsUpdate = true;
      }
      // só filma quando há um telão por perto, um quadro em cada quatro
      if (frameNo++ % 4 || !screens.some(o => o.group.position.distanceToSquared(viewer) < 230 ** 2)) return false;
      const [x, y, z] = SHOTS[Math.floor(clock / 5) % SHOTS.length];
      car.updateMatrixWorld(true);
      camera.position.copy(car.localToWorld(eye.set(x, y, z)));
      camera.lookAt(car.localToWorld(aim.set(0, 0.5, 0.5)));
      const off = [...hidden, ...screens.map(o => o.group)];   // o telão não filma telão
      const was = off.map(o => o.visible), shadows = renderer.shadowMap.autoUpdate;
      for (const o of off) o.visible = false;
      renderer.shadowMap.autoUpdate = false;
      renderer.setRenderTarget(target);
      renderer.render(scene, camera);
      renderer.setRenderTarget(null);
      renderer.shadowMap.autoUpdate = shadows;
      off.forEach((o, i) => { o.visible = was[i]; });
      return true;
    },
  };
}
