// Motion blur: para cada ponto da tela, calcula onde ele estava no quadro anterior (pela profundidade)
// e borra nessa direção. Os carros usam o próprio movimento, para não borrarem junto com o cenário.
import * as THREE from 'three';
import { Pass, FullScreenQuad } from 'three/addons/postprocessing/Pass.js';

export const BLUR_LEVELS = { off: 0, light: 1 / 110, strong: 1 / 55 };   // tempo de "obturador" em s
const CARS = 9;   // o do jogador + os 8 mais próximos

export class MotionBlurPass extends Pass {
  constructor(camera) {
    super();
    this.camera = camera;
    this.shutter = BLUR_LEVELS.light;
    this.previousViewProj = new THREE.Matrix4();
    this.previousPosition = new THREE.Vector3();
    this.previousCars = new WeakMap();   // malha → matriz do quadro anterior
    this.cars = [];
    this.fresh = false;
    const matrices = () => Array.from({ length: CARS }, () => new THREE.Matrix4());
    this.material = new THREE.ShaderMaterial({
      defines: { CARS },
      uniforms: {
        map: { value: null }, depth: { value: null },
        inverseViewProj: { value: new THREE.Matrix4() }, previousViewProj: { value: new THREE.Matrix4() },
        toCar: { value: matrices() }, carMotion: { value: matrices() }, carCount: { value: 0 },
        amount: { value: 0 },
      },
      vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
      fragmentShader: /* glsl */`
        uniform sampler2D map, depth;
        uniform mat4 inverseViewProj, previousViewProj, toCar[CARS], carMotion[CARS];
        uniform int carCount;
        uniform float amount;
        varying vec2 vUv;
        void main() {
          float z = texture2D(depth, vUv).x;
          vec4 world = inverseViewProj * vec4(vec3(vUv, z) * 2.0 - 1.0, 1.0);
          world /= world.w;
          vec4 before = world;
          for (int i = 0; i < CARS; i++) {
            if (i >= carCount) break;
            vec3 p = (toCar[i] * world).xyz;       // ponto dentro da caixa do carro?
            if (abs(p.x) < 1.15 && p.y > 0.035 && p.y < 1.3 && p.z > -2.3 && p.z < 2.6) {
              before = carMotion[i] * world;
              break;
            }
          }
          vec4 clip = previousViewProj * before;
          vec2 velocity = clip.w > 0.0 ? (vUv - (clip.xy / clip.w * 0.5 + 0.5)) * amount : vec2(0.0);
          float len = length(velocity);
          if (len > 0.06) velocity *= 0.06 / len;
          float jitter = fract(sin(dot(vUv, vec2(12.9898, 78.233))) * 43758.5453) - 0.5;
          vec3 sum = vec3(0.0);
          for (int i = 0; i < 8; i++) {
            float t = (float(i) + 0.5 + jitter) / 8.0 - 0.5;
            sum += texture2D(map, vUv + velocity * t).rgb;
          }
          gl_FragColor = vec4(sum / 8.0, 1.0);
        }`,
      depthTest: false, depthWrite: false,
    });
    this.quad = new FullScreenQuad(this.material);
    this.viewProj = new THREE.Matrix4();
  }

  // chamar antes de desenhar: cars = malhas visíveis, a do jogador primeiro
  update(dt, cars) {
    const u = this.material.uniforms, camera = this.camera;
    camera.updateMatrixWorld();
    this.viewProj.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    // troca de câmera ou salto: sem rastro neste quadro
    const jumped = !this.fresh || camera.position.distanceTo(this.previousPosition) > 12;
    u.inverseViewProj.value.copy(this.viewProj).invert();
    u.previousViewProj.value.copy(this.previousViewProj);
    u.amount.value = jumped || dt <= 0 ? 0 : Math.min(this.shutter / dt, 2);
    let n = 0;
    for (const mesh of cars.slice(0, CARS)) {
      mesh.updateMatrixWorld();
      const before = this.previousCars.get(mesh);
      if (before && !jumped) {
        u.toCar.value[n].copy(mesh.matrixWorld).invert();
        u.carMotion.value[n].multiplyMatrices(before, u.toCar.value[n]);
        n++;
      }
      if (before) before.copy(mesh.matrixWorld);
      else this.previousCars.set(mesh, mesh.matrixWorld.clone());
    }
    u.carCount.value = n;
    this.previousViewProj.copy(this.viewProj);
    this.previousPosition.copy(camera.position);
    this.fresh = true;
  }

  render(renderer, writeBuffer, readBuffer) {
    this.material.uniforms.map.value = readBuffer.texture;
    this.material.uniforms.depth.value = readBuffer.depthTexture;
    renderer.setRenderTarget(this.renderToScreen ? null : writeBuffer);
    this.quad.render(renderer);
  }
}
