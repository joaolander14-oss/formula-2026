// Instanciamento dos adversários: cada peça igual (pneu, roda, asa, carroceria...) é desenhada
// uma única vez para todos os carros. Os grupos de cada carro continuam guardando posição e
// animação, mas ficam fora da cena; aqui copiamos as matrizes deles para as malhas instanciadas.
import * as THREE from 'three';
import { trackEnv } from './carmodel.js';

const CAPACITY = 22 * 4;   // pior caso: quatro rodas iguais por carro
const COLORED = new Set(['paint', 'accent', 'headAccent', 'stripe', 'neon', 'rain']);
const tinted = slot => COLORED.has(slot) || slot.startsWith('glow');   // cor própria por instância
const color = new THREE.Color();

function batchMaterial(slot, source) {
  const material = source.clone();
  if (tinted(slot)) material.color.set(0xffffff);
  if (material.envMap) trackEnv(material);
  if (source.userData.finish) material.userData = { finish: source.userData.finish, instanced: true, envBase: source.userData.envBase };
  return material;
}

export function createCarBatch(scene) {
  const batches = new Map();   // peça + geometria (perto ou longe) -> malha instanciada
  const forward = new THREE.Vector3(), offset = new THREE.Vector3();

  function batch(mesh) {
    const slot = mesh.userData.slot, key = `${slot}|${mesh.geometry.uuid}|${mesh.material.userData.tread ?? ''}`;
    let b = batches.get(key);
    if (!b) {
      b = new THREE.InstancedMesh(mesh.geometry, batchMaterial(slot, mesh.material), CAPACITY);
      if (tinted(slot)) b.setColorAt(0, color);
      b.castShadow = slot !== 'neon' && slot !== 'rain' && !slot.startsWith('glow');
      b.receiveShadow = true;
      b.frustumCulled = false;   // as instâncias se espalham pela pista; o corte é feito por carro
      b.userData = { slot, n: 0, source: mesh.material };
      batches.set(key, b);
      scene.add(b);
    }
    return b;
  }

  return {
    // as pinturas dos adversários, para a chuva valer para eles também
    paints: () => [...batches.values()].map(b => b.material).filter(m => m.userData.finish),
    // all: não descarta os carros de trás (os retrovisores precisam deles)
    sync(cars, camera, all = false) {
      for (const b of batches.values()) b.userData.n = 0;
      camera.getWorldDirection(forward);
      for (const car of cars) {
        if (!car.visible) continue;
        car.updateMatrixWorld(true);
        // carros bem atrás da câmera não são enviados para a placa de vídeo
        if (!all && offset.copy(car.position).sub(camera.position).dot(forward) < -8) continue;
        car.traverseVisible(mesh => {
          if (!mesh.isMesh) return;
          const b = batch(mesh), slot = b.userData.slot, i = b.userData.n++;
          b.setMatrixAt(i, mesh.matrixWorld);
          if (tinted(slot)) b.setColorAt(i, mesh.material.color);
          if (slot === 'neon') b.material.visible = mesh.material.visible;
        });
      }
      for (const b of batches.values()) {
        b.count = b.userData.n;
        b.visible = b.count > 0;
        b.instanceMatrix.needsUpdate = true;
        if (b.instanceColor) b.instanceColor.needsUpdate = true;
      }
    },
  };
}
