// Reflexo planar: a cena é desenhada de novo, espelhada no chão, e aplicada sobre o asfalto.
import * as THREE from 'three';
import { Reflector } from 'three/addons/objects/Reflector.js';
import { PIT, relative, laneOffset } from './pit.js';

export const REFLECTION_LEVELS = {
  off: null,
  damp: { strength: 0.75, puddles: 0.55, scale: 0.5 },   // pista úmida
  wet: { strength: 1, puddles: 0.95, scale: 0.75 },      // pista molhada
};

const shader = {
  name: 'WetAsphalt',
  uniforms: {
    color: { value: null }, tDiffuse: { value: null }, textureMatrix: { value: null },
    strength: { value: 0.75 }, puddles: { value: 0.55 },
  },
  vertexShader: /* glsl */`
    uniform mat4 textureMatrix;
    varying float vOff;
    varying vec4 vUv;
    varying vec3 vWorld;
    void main() {
      // o espelho é plano e acompanha a inclinação sob o carro; a pista desenhada segue o relevo
      vec4 local = inverse(modelMatrix) * vec4(position, 1.0);
      vOff = local.z;
      vUv = textureMatrix * local;
      vWorld = position;
      gl_Position = projectionMatrix * viewMatrix * vec4(vWorld, 1.0);
    }`,
  fragmentShader: /* glsl */`
    uniform sampler2D tDiffuse;
    uniform float strength, puddles;
    varying float vOff;
    varying vec4 vUv;
    varying vec3 vWorld;
    float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
    float noise(vec2 p) {
      vec2 i = floor(p), f = fract(p);
      f = f * f * (3.0 - 2.0 * f);
      return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
    }
    void main() {
      vec3 toEye = cameraPosition - vWorld;
      float dist = length(toEye);
      // manchas de água: onde há poça o reflexo é nítido, no resto é borrado pelo grão do asfalto
      float water = smoothstep(0.38, 0.72, noise(vWorld.xz * 0.11) * 0.7 + noise(vWorld.xz * 0.47) * 0.3);
      float pool = water * puddles;
      vec2 uv = vUv.xy / vUv.w;
      vec2 grain = vec2(noise(vWorld.xz * 9.0), noise(vWorld.xz * 9.0 + 31.0)) - 0.5;
      uv += grain * 0.012 * (1.0 - pool) / (1.0 + dist * 0.08);
      float blur = 0.0045 * (1.0 - pool * 0.85);
      vec3 refl = texture2D(tDiffuse, uv).rgb * 0.28;
      for (int i = 0; i < 6; i++) {
        float y = (float(i) - 2.5) * blur;          // o borrão estica na vertical, como em piso molhado
        float x = (i % 2 == 0 ? 0.25 : -0.25) * blur;
        refl += texture2D(tDiffuse, uv + vec2(x, y)).rgb * 0.12;
      }
      // Fresnel: quanto mais rasante o olhar, mais espelhado
      float fresnel = pow(1.0 - clamp(toEye.y / dist, 0.0, 1.0), 4.0);
      float alpha = (0.07 + 0.5 * fresnel + 0.3 * pool) * strength;
      alpha *= 1.0 - smoothstep(180.0, 420.0, dist);
      alpha *= 1.0 - smoothstep(2.0, 9.0, abs(vOff));   // longe do plano do espelho, some
      gl_FragColor = vec4(refl * 0.9, clamp(alpha, 0.0, 0.85));
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    }`,
};

// faixa do asfalto em coordenadas do mundo (o Reflector espelha em torno do +Z local do objeto)
function roadGeometry(track) {
  const pos = [], S = track.samples, w = track.width / 2;
  for (let i = 0; i < S.length; i++) {
    const p = S[i], q = S[(i + 1) % S.length];
    for (const [s, o] of [[p, -w], [p, w], [q, -w], [q, -w], [p, w], [q, w]]) {
      pos.push(s.x + s.nx * o, s.y + 0.006, s.z + s.nz * o);
    }
  }
  // o pit lane molhado reflete igual à pista
  for (let i = 0; i < S.length; i++) {
    const p = S[i], q = S[(i + 1) % S.length];
    const a = relative(p.s, track.length), b = relative(q.s, track.length);
    if (a < PIT.entry || b >= PIT.exit || b < a) continue;
    const from = r => (r < PIT.limitStart || r > PIT.limitEnd ? -2.6 : -6.6);
    for (const [s, o] of [[p, laneOffset(a) + from(a)], [p, laneOffset(a) + 2.6], [q, laneOffset(b) + from(b)], [q, laneOffset(b) + from(b)], [p, laneOffset(a) + 2.6], [q, laneOffset(b) + 2.6]]) {
      if (Math.abs(o) < w) { pos.push(s.x + s.nx * o, s.y - 1, s.z + s.nz * o); continue; }
      pos.push(s.x + s.nx * o, s.y + 0.02, s.z + s.nz * o);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  return g;
}

export function createReflections(scene, track, renderer) {
  const mirror = new Reflector(roadGeometry(track), { shader, textureWidth: 512, textureHeight: 512, multisample: 2 });
  mirror.rotation.x = -Math.PI / 2;
  mirror.frustumCulled = false;
  const up = new THREE.Vector3(), front = new THREE.Vector3(0, 0, 1);
  Object.assign(mirror.material, {
    transparent: true, depthWrite: false, side: THREE.DoubleSide,
    polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -4,
  });
  scene.add(mirror);
  // o próprio chão não entra no reflexo: nas mudanças de inclinação ele tamparia o céu e faria manchas
  const floor = [];
  scene.traverse(x => { if (x.userData.flat) floor.push(x); });
  const reflect = mirror.onBeforeRender;
  mirror.onBeforeRender = (...args) => {
    for (const m of floor) m.visible = false;
    reflect.apply(mirror, args);
    for (const m of floor) m.visible = true;
  };
  let level = REFLECTION_LEVELS.damp;
  const size = new THREE.Vector2();
  function resize() {
    if (!level) return;
    renderer.getDrawingBufferSize(size).multiplyScalar(level.scale);
    mirror.getRenderTarget().setSize(Math.round(size.x), Math.round(size.y));
  }
  return {
    mirror,
    resize,
    follow(car) {
      const slope = Math.tan(car.pitch ?? 0);
      up.set(-Math.sin(car.heading) * slope, 1, -Math.cos(car.heading) * slope).normalize();
      mirror.quaternion.setFromUnitVectors(front, up);
      mirror.position.set(car.x, car.y + 0.006, car.z);
    },
    set(name) {
      level = name in REFLECTION_LEVELS ? REFLECTION_LEVELS[name] : REFLECTION_LEVELS.damp;
      mirror.visible = !!level;
      if (!level) return;
      mirror.material.uniforms.strength.value = level.strength;
      mirror.material.uniforms.puddles.value = level.puddles;
      resize();
    },
  };
}
