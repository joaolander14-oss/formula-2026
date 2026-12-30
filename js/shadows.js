// Mapa de sombras: a área coberta acompanha a câmera e o mapa é calculado uma vez por quadro.
import * as THREE from 'three';

// half: metade do lado da área com sombra, em metros
export const SHADOW_LEVELS = {
  off: null,
  medium: { size: 2048, half: 40 },
  high: { size: 4096, half: 80 },
};
const DISTANCE = 180;   // distância da "câmera do sol" até o centro da área

export function createShadows(renderer, scene, sun) {
  let level = SHADOW_LEVELS.high;
  const forward = new THREE.Vector3(), center = new THREE.Vector3(), toSun = new THREE.Vector3(0, 1, 0);
  const rotation = new THREE.Matrix4(), inverse = new THREE.Matrix4(), origin = new THREE.Vector3();
  renderer.shadowMap.autoUpdate = false;   // senão o reflexo e os god rays recalculariam as sombras
  sun.shadow.radius = 1.6;                 // borda levemente suave
  sun.shadow.bias = -0.0002;
  sun.shadow.normalBias = 0.045;

  // quem projeta e quem recebe: tudo que tem altura; o chão e as faixas só recebem
  const size = new THREE.Vector3();
  const refresh = () => scene.traverse(o => {
    if (!o.isMesh || !o.material.isMeshStandardMaterial) return;
    o.geometry.computeBoundingBox();
    const height = o.geometry.boundingBox.getSize(size).y;
    o.receiveShadow = true;
    o.castShadow = height > 0.3 && height < 100;
  });
  refresh();

  return {
    refresh,
    set(name) {
      level = name in SHADOW_LEVELS ? SHADOW_LEVELS[name] : SHADOW_LEVELS.high;
      sun.castShadow = !!level;
      if (!level) return;
      sun.shadow.map?.dispose();
      sun.shadow.map = null;
      sun.shadow.mapSize.set(level.size, level.size);
      const c = sun.shadow.camera;
      Object.assign(c, { left: -level.half, right: level.half, top: level.half, bottom: -level.half, near: 1, far: DISTANCE * 2 });
      c.updateProjectionMatrix();
    },
    // chamar uma vez por quadro, antes de desenhar
    update(camera, direction) {
      toSun.copy(direction).normalize();
      camera.getWorldDirection(forward).setY(0).normalize();
      // a maior parte da área fica à frente, que é o que a câmera enxerga
      center.copy(camera.position).setY(camera.position.y - 2.3).addScaledVector(forward, (level?.half ?? 0) * 0.7);
      if (level) {
        // anda de texel em texel, para as bordas não "ferverem" com o carro em movimento
        const texel = (level.half * 2) / level.size;
        rotation.lookAt(toSun, origin, sun.shadow.camera.up);
        inverse.copy(rotation).invert();
        center.applyMatrix4(inverse);
        center.x = Math.round(center.x / texel) * texel;
        center.y = Math.round(center.y / texel) * texel;
        center.applyMatrix4(rotation);
      }
      sun.position.copy(center).addScaledVector(toSun, DISTANCE);
      sun.target.position.copy(center);
      renderer.shadowMap.needsUpdate = true;
    },
  };
}
