// Visual noturno: tubos de neon (cores acima de 1) + bloom, que faz só eles "vazarem" luz.
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { GodRaysPass } from './godrays.js';
import { MotionBlurPass } from './motionblur.js';
import { VolumetricPass } from './volumetric.js';
import { PIT, relative } from './pit.js';
import { HdrPass, HDR_LEVELS, HDR_LOOKS } from './hdr.js';

export const glow = (color, power = 3) => new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(power) });
const CYAN = 0x00d8ff, MAGENTA = 0xff1fb4, AMBER = 0xffb020;

export function buildNeon(track) {
  const group = new THREE.Group(), S = track.samples, w = track.width / 2, d = new THREE.Object3D();
  const clear = (x, z, r) => !S.some(o => (o.x - x) ** 2 + (o.z - z) ** 2 < r * r);

  // tubo ao longo da pista, no deslocamento lateral "offset"
  const strip = (offset, y, size, material, keep = () => true) => {
    const mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(size, size, track.step * 2.05), material, S.length);
    let n = 0;
    for (let i = 0; i < S.length; i += 2) {
      const p = S[i], x = p.x + p.nx * offset, z = p.z + p.nz * offset;
      if (!keep(i) || !clear(x, z, Math.abs(offset) - 1)) continue;
      d.position.set(x, y, z);
      d.rotation.set(-Math.atan(p.slope), p.heading, 0, 'YXZ');
      d.updateMatrix();
      mesh.setMatrixAt(n++, d.matrix);
    }
    mesh.count = n;
    group.add(mesh);
  };
  const edge = w + track.wall, pits = i => { const r = relative(S[i].s, track.length); return r > PIT.entry && r < PIT.exit; };
  strip(-edge, 1.18, 0.16, glow(CYAN, 2.2), i => !(track.street && PIT.side < 0 && pits(i)));
  strip(edge, 1.18, 0.16, glow(MAGENTA, 2.4), i => !(track.street && PIT.side > 0 && pits(i)));
  // nas curvas, uma linha âmbar marca o lado de fora
  strip(-(w + 1.5), 0.07, 0.09, glow(AMBER, 2.4), i => S[i].curv > 1 / 220);
  strip(w + 1.5, 0.07, 0.09, glow(AMBER, 2.4), i => S[i].curv < -1 / 220);

  // postes de luz
  const pole = new THREE.MeshStandardMaterial({ color: 0x2a2f38 }), lamp = glow(0xcfe4ff, 3.5);
  for (let i = 8; i < S.length; i += 18) {
    const p = S[i], side = (i / 18) % 2 < 1 ? -1 : 1;
    const reach = track.street ? edge + 0.8 : w + 13;
    if (track.street && side === PIT.side && pits(i)) continue;
    const x = p.x + p.nx * reach * side, z = p.z + p.nz * reach * side;
    if (!clear(x, z, track.street ? reach - 0.6 : w + 8)) continue;
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.14, 9), pole);
    post.position.set(x, 4.5, z);
    const head = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.18, 0.4), lamp);
    head.position.set(x, 9, z);
    head.rotation.y = p.heading;
    group.add(post, head);
    (group.userData.lamps ??= []).push(new THREE.Vector3(x, 8.85, z));
  }

  // contorno do pórtico e faixas da arquibancada (+x do grupo = esquerda do piloto)
  const start = new THREE.Group();
  start.position.set(S[0].x, 0, S[0].z);
  start.rotation.y = S[0].heading;
  start.scale.x = PIT.side < 0 ? -1 : 1;
  const tube = (sx, sy, sz, material, x, y, z) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(sx, sy, sz, 1, 1, Math.ceil(sz / 8)), material);
    m.position.set(x, y, z);
    start.add(m);
  };
  const cyan = glow(CYAN, 1.9), pink = glow(MAGENTA, 2.2);
  for (const z of [-0.45, 0.45]) {
    tube(track.width + 4.6, 0.07, 0.05, pink, 0, 7.65, z);
    tube(track.width + 3.4, 0.07, 0.05, cyan, 0, 6.35, z);
    for (const s of [-1, 1]) tube(0.06, 6.3, 0.05, cyan, s * (w + 1.66), 3.2, z * 0.75);
  }
  for (let r = 0; r < 6; r++) tube(0.1, 0.1, 120, r % 2 ? pink : cyan, w + 17.45 + r * 3, 1.25 + r * 1.1, 20);
  group.add(start);
  group.userData.start = start;
  return group;
}

// pós-processamento: cena → god rays → bloom → saída. "hidden": o que não tampa o sol (o espelho do chão)
export function createEffects(renderer, scene, camera, hidden, sun, lamps) {
  const target = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 2, depthTexture: new THREE.DepthTexture(1, 1) });
  const composer = new EffectComposer(renderer, target);
  composer.addPass(new RenderPass(scene, camera));
  const volume = new VolumetricPass(camera, sun, lamps);
  composer.addPass(volume);
  const rays = new GodRaysPass(scene, camera, hidden);
  composer.addPass(rays);
  const blur = new MotionBlurPass(camera);
  composer.addPass(blur);
  const bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.34, 0.2, 1.1);   // força, raio, limiar
  composer.addPass(bloom);
  const hdr = new HdrPass();
  composer.addPass(hdr);
  composer.addPass(new OutputPass());
  return {
    volume,
    hdr,
    setHdr(name) { hdr.level = HDR_LEVELS[name] ?? 1; },
    setHdrLook(name) { hdr.look = HDR_LOOKS[name] ?? HDR_LOOKS.dusk; },
    rays,
    blur,
    bloom,
    enabled: true,   // bloom e god rays
    glowing: true,   // o visual atual usa bloom?
    resize(width, height) {
      composer.setPixelRatio(renderer.getPixelRatio());
      composer.setSize(width, height);
    },
    // cars: malhas dos carros visíveis (jogador primeiro); vazio desliga o motion blur
    render(dt, cars) {
      rays.follow();
      rays.enabled = this.enabled;
      // com HDR ligado o bloom vale em todos os visuais, só para o que passa do limiar de cada um
      hdr.enabled = hdr.level > 0;
      hdr.dt = dt;
      bloom.enabled = hdr.enabled || (this.enabled && this.glowing);
      bloom.strength = hdr.level === 2 ? 0.62 : hdr.level === 1 ? 0.4 : 0.34;
      bloom.radius = hdr.level === 2 ? 0.45 : 0.3;
      bloom.threshold = hdr.enabled ? hdr.look.threshold : 1.1;
      blur.enabled = blur.shutter > 0 && cars.length > 0;
      if (blur.enabled) blur.update(dt, cars);
      else blur.fresh = false;
      volume.enabled = volume.level > 0;
      if (this.enabled || blur.enabled || volume.enabled || hdr.enabled) composer.render();
      else renderer.render(scene, camera);
    },
  };
}
