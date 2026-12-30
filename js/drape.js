// Assenta o cenário no relevo: o que foi montado no plano sobe até a altura do terreno em cada ponto.
import * as THREE from 'three';

export function drape(root, terrain) {
  root.updateMatrixWorld(true);
  const m = new THREE.Matrix4(), v = new THREE.Vector3(), size = new THREE.Vector3(), box = new THREE.Box3();
  root.traverse(o => {
    if (!o.isMesh || o.userData.noDrape) return;
    if (o.isInstancedMesh) {   // cada peça sobe inteira
      for (let i = 0; i < o.count; i++) {
        o.getMatrixAt(i, m);
        v.setFromMatrixPosition(m).applyMatrix4(o.matrixWorld);
        m.elements[13] += terrain(v.x, v.z).y;
        o.setMatrixAt(i, m);
      }
      o.instanceMatrix.needsUpdate = true;
      o.boundingSphere = o.boundingBox = null;
      return;
    }
    box.setFromObject(o).getSize(size);
    if (Math.max(size.x, size.z) < 25) {   // objeto pequeno: sobe sem entortar
      box.getCenter(v);
      o.position.y += terrain(v.x, v.z).y;
      return;
    }
    // objeto comprido: cada vértice acompanha o chão
    o.geometry = o.geometry.clone();
    const p = o.geometry.attributes.position, inverse = o.matrixWorld.clone().invert();
    for (let i = 0; i < p.count; i++) {
      v.fromBufferAttribute(p, i).applyMatrix4(o.matrixWorld);
      v.y += terrain(v.x, v.z).y;
      v.applyMatrix4(inverse);
      p.setXYZ(i, v.x, v.y, v.z);
    }
    o.geometry.computeBoundingSphere();
    o.geometry.computeBoundingBox();
  });
}

// As estruturas da largada foram desenhadas em linha reta; aqui elas são curvadas para seguir a pista.
// No grupo: z = distância na volta, x = deslocamento lateral (positivo à direita, com o grupo espelhado).
export function wrapToTrack(scene, group, track) {
  const S = track.samples, L = track.length;
  const frame = z => {
    const f = (((z % L) + L) % L) / track.step, i = Math.floor(f) % S.length, k = f - Math.floor(f);
    const a = S[i], b = S[(i + 1) % S.length];
    const h = a.heading + Math.atan2(Math.sin(b.heading - a.heading), Math.cos(b.heading - a.heading)) * k;
    return {
      x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k, z: a.z + (b.z - a.z) * k, h,
      tx: Math.sin(h), tz: Math.cos(h), nx: -Math.cos(h), nz: Math.sin(h),
    };
  };
  group.updateMatrixWorld(true);
  const toGroup = group.matrixWorld.clone().invert(), mirror = new THREE.Matrix4().makeScale(-1, 1, 1);
  const meshes = [];
  const mirrored = group.scale.x < 0, sign = mirrored ? 1 : -1;   // +x do grupo → direita da pista
  group.traverse(o => o.isMesh && meshes.push(o));
  const m = new THREE.Matrix4(), rel = new THREE.Matrix4(), v = new THREE.Vector3(), turn = new THREE.Matrix4();
  for (const o of meshes) {
    rel.multiplyMatrices(toGroup, o.matrixWorld);
    if (o.isInstancedMesh) {   // cada peça vai inteira para o seu lugar na curva
      for (let i = 0; i < o.count; i++) {
        o.getMatrixAt(i, m);
        m.premultiply(rel);
        v.setFromMatrixPosition(m);
        const f = frame(v.z), x = f.x + f.nx * v.x * sign, y = f.y + v.y, z = f.z + f.nz * v.x * sign;
        if (mirrored) m.premultiply(mirror).multiply(mirror);
        m.premultiply(turn.makeRotationY(f.h)).setPosition(x, y, z);
        o.setMatrixAt(i, m);
      }
      o.instanceMatrix.needsUpdate = true;
      o.boundingSphere = o.boundingBox = null;
    } else {
      o.geometry = bend(o.geometry.index ? o.geometry.toNonIndexed() : o.geometry.clone(), rel, frame, sign);
    }
    o.removeFromParent();
    o.position.set(0, 0, 0);
    o.rotation.set(0, 0, 0);
    o.scale.set(1, 1, 1);
    o.userData.noDrape = true;
    scene.add(o);
  }
  group.removeFromParent();
}

// corta os triângulos compridos (até 4 m ao longo da pista) e leva cada vértice para a curva
function bend(geometry, rel, frame, sign) {
  geometry.applyMatrix4(rel);
  const names = Object.keys(geometry.attributes), sizes = names.map(n => geometry.attributes[n].itemSize);
  const zAt = names.indexOf('position');
  const read = i => names.map((n, k) => Array.from({ length: sizes[k] }, (_, c) => geometry.attributes[n].getComponent(i, c)));
  const mid = (a, b) => a.map((list, k) => list.map((x, c) => (x + b[k][c]) / 2));
  const out = [];
  const split = (t, depth) => {
    const len = [0, 1, 2].map(i => Math.abs(t[i][zAt][2] - t[(i + 1) % 3][zAt][2]));
    const i = len.indexOf(Math.max(...len));
    if (len[i] <= 4 || depth > 12) return sign > 0 ? out.push(t[0], t[2], t[1]) : out.push(t[0], t[1], t[2]);   // a ordem invertida compensa o espelho
    const a = t[i], b = t[(i + 1) % 3], c = t[(i + 2) % 3], half = mid(a, b);
    split([a, half, c], depth + 1);
    split([half, b, c], depth + 1);
  };
  for (let i = 0; i < geometry.attributes.position.count; i += 3) split([read(i), read(i + 1), read(i + 2)], 0);
  const result = new THREE.BufferGeometry();
  names.forEach((name, k) => {
    const data = new Float32Array(out.length * sizes[k]);
    out.forEach((vertex, i) => {
      const value = vertex[k], gz = vertex[zAt][2];
      if (name === 'position') {
        const f = frame(gz);
        data.set([f.x + f.nx * value[0] * sign, f.y + value[1], f.z + f.nz * value[0] * sign], i * 3);
      } else if (name === 'normal') {
        const f = frame(gz);
        data.set([f.nx * value[0] * sign + f.tx * value[2], value[1], f.nz * value[0] * sign + f.tz * value[2]], i * 3);
      } else data.set(value, i * sizes[k]);
    });
    result.setAttribute(name, new THREE.BufferAttribute(data, sizes[k]));
  });
  result.computeBoundingSphere();
  return result;
}
