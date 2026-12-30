// Desenho das marcas de borracha: uma faixa sobre o asfalto cuja transparência vem do estado da pista.
import * as THREE from 'three';

export function createRubber(scene, track, surface) {
  const data = new Uint8Array(surface.cols * surface.rows * 4);
  const texture = new THREE.DataTexture(data, surface.cols, surface.rows);
  texture.magFilter = texture.minFilter = THREE.LinearFilter;
  texture.wrapT = THREE.RepeatWrapping;
  const pos = [], uv = [], S = track.samples, w = track.width / 2;
  for (let i = 0; i < S.length; i++) {
    const a = S[i], b = S[(i + 1) % S.length];
    const va = a.s / track.length, vb = i + 1 === S.length ? 1 : b.s / track.length;
    for (const [p, side, v] of [[a, -1, va], [a, 1, va], [b, -1, vb], [b, -1, vb], [a, 1, va], [b, 1, vb]]) {
      pos.push(p.x + p.nx * w * side, p.y + 0.014, p.z + p.nz * w * side);
      uv.push(side < 0 ? 0 : 1, v);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  const mesh = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({
    map: texture, transparent: true, depthWrite: false, side: THREE.DoubleSide,
    polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -6,
  }));
  mesh.userData.noDrape = mesh.userData.flat = true;
  mesh.renderOrder = 1;
  scene.add(mesh);
  let wait = 0;
  return {
    mesh,
    update(dt) {
      wait -= dt;
      if (wait > 0 || !surface.dirty) return;
      wait = 0.2;
      surface.dirty = false;
      const wear = surface.wear;
      for (let i = 0; i < wear.length; i++) data[i * 4 + 3] = wear[i] ? Math.min(225, 380 * Math.sqrt(wear[i])) : 0;
      texture.needsUpdate = true;
    },
  };
}
