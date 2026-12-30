// Painéis de luz dos fiscais ao lado da pista: acendem na cor da bandeira no trecho à sua frente.
import * as THREE from 'three';
import { FLAGS } from './rules.js';
import { PIT } from './pit.js';

export function createFlagPanels(scene, track) {
  const S = track.samples, w = track.width / 2, side = -PIT.side, away = w + Math.min(track.wall - 0.6, 2.4);
  const lamp = new THREE.MeshBasicMaterial({ color: 0xffffff });
  const post = new THREE.MeshStandardMaterial({ color: 0x3a4150 });
  const panels = [];
  const every = Math.round(160 / track.step);
  for (let i = 0; i < S.length; i += every) {
    const p = S[i], x = p.x + p.nx * away * side, z = p.z + p.nz * away * side;
    if (S.some(o => (o.x - x) ** 2 + (o.z - z) ** 2 < (w + 1) ** 2)) continue;
    const group = new THREE.Group();
    const pole = new THREE.Mesh(new THREE.BoxGeometry(0.14, 2.4, 0.14), post);
    pole.position.y = 1.2;
    const face = new THREE.Mesh(new THREE.BoxGeometry(1.7, 1.1, 0.18), lamp);
    face.position.y = 2.9;
    face.visible = false;
    group.add(pole, face);
    group.position.set(x, p.y, z);
    group.rotation.y = p.heading;
    group.traverse(o => { o.userData.noDrape = true; });
    scene.add(group);
    panels.push({ s: p.s, face });
  }
  return {
    update(flag, s) {
      const on = !!flag && (flag !== 'yellow' && flag !== 'white' || Math.floor(performance.now() / 250) % 2 === 0);
      if (on) lamp.color.set(FLAGS[flag].color).multiplyScalar(2.2);
      for (const p of panels) {
        const d = ((p.s - s) % track.length + track.length) % track.length;
        p.face.visible = on && d < 450;
      }
    },
  };
}
