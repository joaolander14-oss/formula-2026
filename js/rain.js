// Chuva: riscos que caem numa caixa em volta da câmera, inclinados pela velocidade do carro.
import * as THREE from 'three';

const DROPS = 9000, SIZE = new THREE.Vector3(50, 26, 50);

export function createRain(scene) {
  const seed = new Float32Array(DROPS * 6), end = new Float32Array(DROPS * 2);
  for (let i = 0; i < DROPS; i++) {
    const s = [Math.random(), Math.random(), Math.random()];
    seed.set([...s, ...s], i * 6);
    end[i * 2 + 1] = 1;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(seed, 3));
  g.setAttribute('end', new THREE.BufferAttribute(end, 1));
  const material = new THREE.ShaderMaterial({
    uniforms: {
      time: { value: 0 }, eye: { value: new THREE.Vector3() }, streak: { value: new THREE.Vector3(0, -0.5, 0) },
      size: { value: SIZE }, alpha: { value: 0.3 },
    },
    vertexShader: /* glsl */`
      attribute float end;
      uniform float time;
      uniform vec3 eye, streak, size;
      varying float vFade;
      void main() {
        vec3 fall = vec3(1.5, -17.0, 0.6) * time;
        vec3 p = mod(position * size + fall - eye, size) - size * 0.5;
        vFade = (1.0 - end * 0.8) * smoothstep(1.5, 4.0, length(p));
        gl_Position = projectionMatrix * viewMatrix * vec4(p + eye - streak * end, 1.0);
      }`,
    fragmentShader: /* glsl */`
      uniform float alpha;
      varying float vFade;
      void main() { gl_FragColor = vec4(0.72, 0.8, 0.95, alpha * vFade); }`,
    transparent: true, depthWrite: false,
  });
  const lines = new THREE.LineSegments(g, material);
  lines.frustumCulled = false;
  lines.visible = false;
  scene.add(lines);
  let water = 0, time = 0;
  return {
    mesh: lines,
    set(amount) {
      water = amount;
      lines.visible = amount > 0;
      g.setDrawRange(0, Math.round(DROPS * (0.2 + 0.8 * amount)) * 2);
      material.uniforms.alpha.value = 0.22 + 0.2 * amount;
    },
    update(dt, eye, vx, vz) {
      if (!water) return;
      time = (time + dt) % 600;
      material.uniforms.time.value = time;
      material.uniforms.eye.value.copy(eye);
      material.uniforms.streak.value.set(1.5 - vx * 0.7, -17, 0.6 - vz * 0.7).multiplyScalar(0.035);
    },
  };
}
