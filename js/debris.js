// Pedaços que voam quando uma peça quebra.
import * as THREE from 'three';

export function createDebris(scene) {
  const MAX = 120;
  const mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(0.14, 0.035, 0.09),
    new THREE.MeshStandardMaterial({ roughness: 0.5, metalness: 0.3 }), MAX);
  mesh.count = 0;
  mesh.frustumCulled = false;
  mesh.setColorAt(0, new THREE.Color());
  scene.add(mesh);
  const pieces = [], dummy = new THREE.Object3D(), color = new THREE.Color();
  return {
    burst(x, y, z, vx, vz, tone, count = 24) {
      for (let i = 0; i < count; i++) {
        if (pieces.length >= MAX) pieces.shift();
        pieces.push({
          x, y: y + 0.4, z, ground: y + 0.03, life: 6 + Math.random() * 4,
          vx: vx * (0.3 + Math.random() * 0.5) + (Math.random() - 0.5) * 9, vy: 2 + Math.random() * 6,
          vz: vz * (0.3 + Math.random() * 0.5) + (Math.random() - 0.5) * 9,
          r: Math.random() * 6, spin: (Math.random() - 0.5) * 18, size: 0.5 + Math.random() * 1.6,
          tone: Math.random() < 0.6 ? tone : 0x15161a,
        });
      }
    },
    clear() { pieces.length = 0; mesh.count = 0; },
    update(dt) {
      if (!pieces.length) { mesh.count = 0; return; }
      for (let i = pieces.length - 1; i >= 0; i--) {
        const p = pieces[i];
        if ((p.life -= dt) <= 0) { pieces.splice(i, 1); continue; }
        p.vy -= 9.8 * dt;
        p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
        p.r += p.spin * dt;
        if (p.y < p.ground) { p.y = p.ground; p.vy *= -0.3; p.vx *= 0.8; p.vz *= 0.8; p.spin *= 0.7; }
      }
      pieces.forEach((p, i) => {
        dummy.position.set(p.x, p.y, p.z);
        dummy.rotation.set(p.y > p.ground + 0.02 ? p.r : 0, p.r, 0);
        dummy.scale.setScalar(p.size);
        dummy.updateMatrix();
        mesh.setMatrixAt(i, dummy.matrix);
        mesh.setColorAt(i, color.set(p.tone));
      });
      mesh.count = pieces.length;
      mesh.instanceMatrix.needsUpdate = mesh.instanceColor.needsUpdate = true;
    },
  };
}
