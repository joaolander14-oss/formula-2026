// Sistema de partículas: um reservatório para as "macias" (spray, fumaça, poeira) e outro para as
// luminosas (faíscas, labareda). Cada reservatório é desenhado numa única chamada, por instanciamento.
import * as THREE from 'three';

export const PARTICLE_LEVELS = { off: 0, normal: 1, heavy: 2 };

const VERTEX = `
  attribute vec3 offset, velocity;
  attribute vec4 tint;
  attribute float size;
  uniform float stretch;
  varying vec2 vUv;
  varying vec4 vColor;
  void main() {
    vUv = position.xy * 2.0;
    vColor = tint;
    vec4 mv = viewMatrix * vec4(offset, 1.0);
    vec2 corner = position.xy * size;
    if (stretch > 0.0) {                       // faísca: risco alongado na direção do movimento
      vec2 along = (mat3(viewMatrix) * velocity).xy;
      float speed = length(along);
      if (speed > 0.001) {
        along /= speed;
        corner = along * position.x * (size + speed * stretch) + vec2(-along.y, along.x) * position.y * size;
      }
    }
    mv.xy += corner;
    vColor.a *= smoothstep(1.5, 4.5, -mv.z);      // não vira uma bolha na frente da câmera
    gl_Position = projectionMatrix * mv;
  }
`;

const FRAGMENT = `
  varying vec2 vUv;
  varying vec4 vColor;
  uniform float soft;
  void main() {
    float d = length(vUv);
    float lumps = 0.75 + 0.25 * sin(vUv.x * 7.0 + vColor.a * 40.0) * sin(vUv.y * 9.0 - vColor.a * 25.0);
    float a = (1.0 - smoothstep(soft, 1.0, d)) * vColor.a * (soft < 0.3 ? lumps : 1.0);
    if (a < 0.004) discard;
    gl_FragColor = vec4(vColor.rgb, a);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

class Pool {
  constructor(capacity, { additive = false, stretch = 0, soft = 0.0 } = {}) {
    this.capacity = capacity;
    this.live = [];
    const quad = new THREE.PlaneGeometry(1, 1);
    const g = new THREE.InstancedBufferGeometry();
    g.setIndex(quad.index);
    g.setAttribute('position', quad.attributes.position);
    const attribute = (name, size) => {
      const a = new THREE.InstancedBufferAttribute(new Float32Array(capacity * size), size).setUsage(THREE.DynamicDrawUsage);
      g.setAttribute(name, a);
      return a;
    };
    this.offset = attribute('offset', 3);
    this.velocity = attribute('velocity', 3);
    this.tint = attribute('tint', 4);
    this.size = attribute('size', 1);
    g.instanceCount = 0;
    this.light = new THREE.Color(1, 1, 1);
    this.mesh = new THREE.Mesh(g, new THREE.ShaderMaterial({
      uniforms: { stretch: { value: stretch }, soft: { value: soft } },
      vertexShader: VERTEX, fragmentShader: FRAGMENT, transparent: true, depthWrite: false,
      blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
    }));
    this.mesh.frustumCulled = false;
  }

  // p: {x,y,z, vx,vy,vz, life, size, grow, color:[r,g,b], alpha, gravity, drag, bounce}
  add(p) {
    if (this.live.length >= this.capacity) this.live.shift();
    p.age = 0;
    this.live.push(p);
  }

  update(dt) {
    let n = 0;
    for (const p of this.live) {
      p.age += dt;
      if (p.age >= p.life) continue;
      const slow = Math.exp(-(p.drag ?? 0) * dt);
      p.vx *= slow; p.vz *= slow;
      p.vy = p.vy * slow - (p.gravity ?? 0) * dt;
      p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
      if (p.bounce && p.y < p.floor && p.vy < 0) { p.y = p.floor; p.vy *= -p.bounce; }
      const t = p.age / p.life;
      this.offset.setXYZ(n, p.x, p.y, p.z);
      this.velocity.setXYZ(n, p.vx, p.vy, p.vz);
      const fade = Math.min(1, t * 8) * (1 - t);
      this.tint.setXYZW(n, p.color[0] * this.light.r, p.color[1] * this.light.g, p.color[2] * this.light.b, p.alpha * fade);
      this.size.setX(n, p.size * (1 + (p.grow ?? 0) * t));
      this.live[n++] = p;
    }
    this.live.length = n;
    this.mesh.geometry.instanceCount = n;
    for (const a of [this.offset, this.velocity, this.tint, this.size]) {
      a.clearUpdateRanges();
      a.addUpdateRange(0, n * a.itemSize);
      a.needsUpdate = n > 0;
    }
  }
}

const WET = { off: 0, damp: 0.5, wet: 1 };
const LIGHT = { day: [1, 1, 1], dusk: [1, 0.72, 0.62], night: [0.28, 0.33, 0.48] };
const spread = a => (Math.random() - 0.5) * 2 * a;

export function createParticles(scene) {
  const smoke = new Pool(4000);
  const sparks = new Pool(600, { additive: true, stretch: 0.035, soft: 0.4 });
  const flames = new Pool(200, { additive: true, soft: 0.1 });
  const pools = [smoke, sparks, flames];
  pools.forEach(p => scene.add(p.mesh));
  const state = new Map();   // memória por carro: velocidade e marcha anteriores, frações de emissão
  let amount = 1;

  // quantas partículas soltar neste quadro, guardando a fração para o próximo
  const count = (memory, key, rate, dt) => {
    const total = (memory[key] ?? 0) + rate * dt * amount;
    memory[key] = total % 1;
    return Math.floor(total);
  };

  // car: {x, z, heading, v, gear, offTrack, sliding, kerb}; wet: nível de água da pista
  function emit(id, car, wet, dt) {
    let m = state.get(id);
    if (!m) state.set(id, (m = { v: car.v, gear: car.gear }));
    const decel = (m.v - car.v) / dt, shift = car.gear < m.gear;
    m.v = car.v;
    m.gear = car.gear;
    if (!amount) return;
    const sin = Math.sin(car.heading), cos = Math.cos(car.heading);
    // ponto no referencial do carro (lx para o lado, lz para a frente) → mundo
    const ground = car.y ?? 0;
    const at = (lx, y, lz) => ({ x: car.x + lx * cos + lz * sin, y: ground + y, z: car.z - lx * sin + lz * cos, floor: ground + 0.02 });
    const vel = (keep, side, up) => ({ vx: sin * car.v * keep + cos * side, vy: up, vz: cos * car.v * keep - sin * side });
    const rear = () => (Math.random() < 0.5 ? -0.76 : 0.76);

    if (wet > 0 && car.v > 15 && !car.offTrack) {
      const power = Math.min(1, (car.v - 15) / 60);
      for (let i = count(m, 'spray', 380 * power * wet, dt); i > 0; i--) {
        smoke.add({ ...at(rear() + spread(0.25), 0.25, -2 - Math.random() * car.v * dt), ...vel(0.86 + spread(0.06), spread(3), 2 + Math.random() * 6 * power),
          life: 0.35 + Math.random() * 0.55, size: 0.7, grow: 4, color: [0.92, 0.95, 1], alpha: 0.35 + 0.3 * wet, drag: 1.3, gravity: 3 });
      }
    }
    const locking = decel > 17 && car.v > 14;
    if ((locking || car.sliding) && !car.offTrack && car.v > 8) {
      for (let i = count(m, 'smoke', locking ? 110 : 140, dt); i > 0; i--) {
        const front = locking && Math.random() < 0.5;
        smoke.add({ ...at((front ? Math.sign(spread(1)) * 0.81 : rear()) + spread(0.1), 0.15, front ? 1.55 : -1.9), ...vel(0.6 + spread(0.15), spread(1.5), 0.8 + Math.random()),
          life: 0.8 + Math.random() * 0.7, size: 0.3, grow: 7, color: [0.82, 0.82, 0.84], alpha: 0.42, drag: 1.4, gravity: -0.6 });
      }
    }
    if (car.offTrack && car.v > 4) {
      for (let i = count(m, 'dust', Math.min(260, car.v * 9), dt); i > 0; i--) {
        const clod = Math.random() < 0.3;
        smoke.add({ ...at(rear() + spread(0.3), 0.1, -1.8), ...vel(clod ? 0.75 : 0.65, spread(3.5), clod ? 2 + Math.random() * 4 : 1.2 + Math.random()),
          life: clod ? 0.7 : 1.1, size: clod ? 0.12 : 0.7, grow: clod ? 0 : 5, color: clod ? [0.2, 0.3, 0.08] : [0.6, 0.48, 0.3],
          alpha: clod ? 1 : 0.6, drag: clod ? 0.4 : 1.8, gravity: clod ? 11 : -0.3 });
      }
    }
    // faíscas: o assoalho raspa em altíssima velocidade e nas zebras
    const scraping = (car.v > 72 && Math.sin(car.x * 0.11 + car.z * 0.07) > 0.55) || (car.kerb && car.v > 30);
    if (scraping && !car.offTrack) {
      for (let i = count(m, 'spark', 130, dt); i > 0; i--) {
        sparks.add({ ...at(spread(0.45), 0.08, -1.9), ...vel(0.55 + spread(0.15), spread(5), Math.random() * 3.5),
          life: 0.25 + Math.random() * 0.45, size: 0.035, color: [9, 4.5 + Math.random() * 2, 1.2], alpha: 1, gravity: 12, drag: 0.8, bounce: 0.45 });
      }
    }
    if (shift && car.v > 20 && decel > 4) {
      for (let i = 0; i < 9 * amount; i++) {
        flames.add({ ...at(spread(0.04), 0.45 + spread(0.03), -2.42), ...vel(0.9, spread(0.7), spread(0.5)),
          life: 0.05 + Math.random() * 0.09, size: 0.22, grow: 1.2, color: i % 3 ? [6, 2.2, 0.4] : [2, 2.6, 6], alpha: 0.9, drag: 6 });
      }
    }
  }

  return {
    meshes: pools.map(p => p.mesh),
    emit,
    setLevel(name) {
      amount = PARTICLE_LEVELS[name] ?? 1;
      if (!amount) this.clear();
    },
    setLook(name) { smoke.light.setRGB(...(LIGHT[name] ?? LIGHT.dusk)); },
    wetness: level => WET[level] ?? 0,
    clear() {
      pools.forEach(p => { p.live.length = 0; p.update(0); });
      state.clear();
    },
    update(dt) { pools.forEach(p => p.update(dt)); },
    get count() { return pools.reduce((a, p) => a + p.live.length, 0); },
  };
}
