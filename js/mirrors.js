// Retrovisores de verdade: uma câmera olha para trás de cada espelho e desenha numa textura.
import * as THREE from 'three';

const PLACE = { x: 0.58, y: 0.74, z: 0.69 };   // espelho esquerdo (o direito é o mesmo com x negativo)

export function createMirrors(renderer, scene) {
  const list = [1, -1].map(side => {
    const target = new THREE.WebGLRenderTarget(384, 192, { type: THREE.HalfFloatType });
    const geometry = new THREE.PlaneGeometry(0.155, 0.078).rotateY(Math.PI);
    const uv = geometry.attributes.uv;
    for (let i = 0; i < uv.count; i++) uv.setX(i, 1 - uv.getX(i));   // imagem espelhada
    const glass = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({ map: target.texture }));
    glass.position.set(side * PLACE.x, PLACE.y, PLACE.z);
    glass.visible = false;
    const camera = new THREE.PerspectiveCamera(24, 2, 0.5, 700);
    camera.layers.enable(1);
    return { side, target, glass, camera };
  });
  const from = new THREE.Vector3(), to = new THREE.Vector3();
  let turn = 0;
  return {
    attach(car) { for (const m of list) car.add(m.glass); },
    show(on) { for (const m of list) m.glass.visible = on; },
    // um espelho por quadro, para não pesar; hidden: o que não entra no reflexo
    render(car, hidden = [], both = false) {
      turn ^= 1;
      car.updateMatrixWorld(true);
      const was = hidden.map(o => o.visible), shadows = renderer.shadowMap.autoUpdate;
      for (const o of hidden) o.visible = false;
      for (const m of list) m.glass.visible = false;
      renderer.shadowMap.autoUpdate = false;
      for (const m of both ? list : [list[turn]]) {
        from.set(m.side * (PLACE.x + 0.02), PLACE.y + 0.02, PLACE.z - 0.04);
        to.set(m.side * (PLACE.x + 1.7), PLACE.y - 0.35, PLACE.z - 10);
        m.camera.position.copy(car.localToWorld(from));
        m.camera.up.set(0, 1, 0).applyQuaternion(car.quaternion);
        m.camera.lookAt(car.localToWorld(to));
        renderer.setRenderTarget(m.target);
        renderer.render(scene, m.camera);
      }
      renderer.setRenderTarget(null);
      renderer.shadowMap.autoUpdate = shadows;
      for (const m of list) m.glass.visible = true;
      hidden.forEach((o, i) => { o.visible = was[i]; });
    },
  };
}
