// Luz volumétrica: um raio por pixel atravessa o ar e soma a luz que cada ponto recebe. O mapa de
// sombras diz onde o sol está tampado (daí saem os feixes); à noite, os postes formam cones.
import * as THREE from 'three';
import { Pass, FullScreenQuad } from 'three/addons/postprocessing/Pass.js';

export const VOLUME_LEVELS = { off: 0, normal: 1, strong: 2 };
const LAMPS = 8;

// cor e quantidade de luz espalhada pelo ar em cada visual
const LOOKS = {
  dusk:  { sun: [1.0, 0.55, 0.26], power: 0.0038, lamps: 0 },
  night: { sun: [0.3, 0.42, 0.75], power: 0.0012, lamps: 0.07 },
  day:   { sun: [1.0, 0.93, 0.8],  power: 0.0012, lamps: 0 },
};

const vertexShader = 'out vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';

const fragmentShader = /* glsl */`
  precision highp float;
  precision highp sampler2DShadow;
  uniform sampler2D depth;
  uniform sampler2DShadow shadowMap;
  uniform mat4 inverseViewProj, shadowMatrix;
  uniform vec3 eye, sunDir, sunColor, lampColor, lamps[LAMPS];
  uniform float sunPower, lampPower, shadowed, floorY;
  uniform int lampCount;
  in vec2 vUv;
  out vec4 color;

  const float REACH = 90.0;
  const int STEPS = 32;

  float sunlight(vec3 p) {
    if (shadowed < 0.5) return 1.0;
    vec4 s = shadowMatrix * vec4(p, 1.0);
    vec3 c = s.xyz / s.w;
    if (c.x <= 0.0 || c.x >= 1.0 || c.y <= 0.0 || c.y >= 1.0 || c.z >= 1.0) return 1.0;
    return texture(shadowMap, vec3(c.xy, c.z - 0.001));
  }

  void main() {
    vec4 world = inverseViewProj * vec4(vec3(vUv, texture(depth, vUv).x) * 2.0 - 1.0, 1.0);
    vec3 ray = world.xyz / world.w - eye;
    float far = min(length(ray), REACH);
    vec3 dir = normalize(ray);
    float stride = far / float(STEPS);
    float t = stride * fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));

    // fase: o ar espalha mais luz quando se olha contra o sol
    float mu = dot(dir, sunDir);
    float phase = 0.25 + 0.3 / pow(1.25 - 0.95 * mu, 1.5);

    float sun = 0.0, lamp = 0.0;
    for (int i = 0; i < STEPS; i++, t += stride) {
      vec3 p = eye + dir * t;
      float air = exp(-max(p.y - floorY, 0.0) / 14.0) * stride;     // poeira e umidade se concentram embaixo
      sun += sunlight(p) * air;
      for (int k = 0; k < LAMPS; k++) {
        if (k >= lampCount) break;
        vec3 d = p - lamps[k];
        float r2 = dot(d, d);
        if (r2 > 260.0) continue;
        float cone = smoothstep(0.72, 0.93, -d.y / sqrt(r2 + 0.001));
        lamp += cone * stride / (1.0 + 0.045 * r2);
      }
    }
    color = vec4(sunColor * sun * phase * sunPower + lampColor * lamp * lampPower, 1.0);
  }
`;

export class VolumetricPass extends Pass {
  constructor(camera, sun, lampPositions) {
    super();
    this.needsSwap = false;
    Object.assign(this, { camera, sun, lampPositions });
    this.level = 1;
    this.dim = 1;
    this.floor = 0;
    this.look = LOOKS.dusk;
    this.target = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, depthBuffer: false });
    this.march = new FullScreenQuad(new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3,
      defines: { LAMPS },
      uniforms: {
        depth: { value: null }, shadowMap: { value: null },
        inverseViewProj: { value: new THREE.Matrix4() }, shadowMatrix: { value: new THREE.Matrix4() },
        eye: { value: new THREE.Vector3() }, sunDir: { value: new THREE.Vector3(0, 1, 0) },
        sunColor: { value: new THREE.Vector3() }, lampColor: { value: new THREE.Vector3(0.75, 0.86, 1.0) },
        lamps: { value: Array.from({ length: LAMPS }, () => new THREE.Vector3()) },
        sunPower: { value: 0 }, lampPower: { value: 0 }, shadowed: { value: 0 }, lampCount: { value: 0 }, floorY: { value: 0 },
      },
      vertexShader, fragmentShader, depthTest: false, depthWrite: false,
    }));
    this.add = new FullScreenQuad(new THREE.ShaderMaterial({
      uniforms: { map: { value: this.target.texture } },
      vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
      fragmentShader: 'uniform sampler2D map; varying vec2 vUv; void main() { gl_FragColor = vec4(texture2D(map, vUv).rgb, 1.0); }',
      blending: THREE.AdditiveBlending, transparent: true, depthTest: false, depthWrite: false,
    }));
    this.forward = new THREE.Vector3();
  }

  setLevel(name) { this.level = VOLUME_LEVELS[name] ?? 1; }
  setLook(name) { this.look = LOOKS[name] ?? LOOKS.dusk; }
  setSize(width, height) { this.target.setSize(Math.ceil(width / 2), Math.ceil(height / 2)); }

  render(renderer, writeBuffer, readBuffer) {
    const u = this.march.material.uniforms, { camera, sun, look } = this;
    u.depth.value = readBuffer.depthTexture;
    u.inverseViewProj.value.multiplyMatrices(camera.matrixWorld, camera.projectionMatrixInverse);
    u.eye.value.setFromMatrixPosition(camera.matrixWorld);
    u.sunDir.value.subVectors(sun.position, sun.target.position).normalize();
    u.sunColor.value.set(...look.sun);
    u.sunPower.value = look.power * this.level * this.dim;
    u.floorY.value = this.floor;
    u.lampPower.value = look.lamps * this.level;
    const map = sun.castShadow ? sun.shadow.map : null;
    u.shadowed.value = map?.depthTexture ? 1 : 0;
    u.shadowMap.value = map?.depthTexture ?? null;
    u.shadowMatrix.value.copy(sun.shadow.matrix);
    // só os postes mais próximos à frente entram na conta
    let n = 0;
    if (look.lamps) {
      camera.getWorldDirection(this.forward);
      const eye = u.eye.value;
      const near = this.lampPositions
        .map(p => ({ p, d: (p.x - eye.x) ** 2 + (p.z - eye.z) ** 2, ahead: (p.x - eye.x) * this.forward.x + (p.z - eye.z) * this.forward.z }))
        .filter(o => o.ahead > -20).sort((a, b) => a.d - b.d).slice(0, LAMPS);
      for (const o of near) u.lamps.value[n++].copy(o.p);
    }
    u.lampCount.value = n;

    const autoClear = renderer.autoClear;
    renderer.setRenderTarget(this.target);
    this.march.render(renderer);
    renderer.autoClear = false;
    renderer.setRenderTarget(readBuffer);
    this.add.render(renderer);
    renderer.autoClear = autoClear;
  }
}
