// Nuvens volumétricas: raios atravessam uma camada de ruído 3D, com a luz do sol marchada dentro dela.
// O resultado vai para uma textura do céu, atualizada em fatias (uma por quadro), o que sai barato.
import * as THREE from 'three';

export const CLOUD_LEVELS = { off: 0, light: 0.42, heavy: 0.6 };   // cobertura do céu
const WIDTH = 1536, HEIGHT = 384, SLICES = 16;

const LOOKS = {
  dusk:  { sun: [1.55, 0.78, 0.42], top: [0.34, 0.2, 0.4],  bottom: [0.42, 0.2, 0.22] },
  night: { sun: [0.16, 0.2, 0.32],  top: [0.035, 0.045, 0.09], bottom: [0.02, 0.022, 0.04] },
  day:   { sun: [1.05, 1.0, 0.92],  top: [0.55, 0.66, 0.85], bottom: [0.34, 0.4, 0.5] },
};

// ruído 3D sem emenda: valor em várias escalas, "inchado" por células para ficar com cara de couve-flor
function noiseTexture(size = 64) {
  let seed = 9;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const octave = cells => {
    const grid = Array.from({ length: cells ** 3 }, rnd);
    const points = Array.from({ length: cells ** 3 }, () => [rnd(), rnd(), rnd()]);
    const id = (i, j, k) => ((k + cells) % cells) * cells * cells + ((j + cells) % cells) * cells + ((i + cells) % cells);
    return { cells, grid, points, id };
  };
  const value = ({ cells, grid, id }, x, y, z) => {
    const gx = x * cells, gy = y * cells, gz = z * cells, i = Math.floor(gx), j = Math.floor(gy), k = Math.floor(gz);
    const s = t => t * t * (3 - 2 * t), fx = s(gx - i), fy = s(gy - j), fz = s(gz - k);
    const lerp = (a, b, t) => a + (b - a) * t;
    const plane = dz => lerp(lerp(grid[id(i, j, k + dz)], grid[id(i + 1, j, k + dz)], fx),
      lerp(grid[id(i, j + 1, k + dz)], grid[id(i + 1, j + 1, k + dz)], fx), fy);
    return lerp(plane(0), plane(1), fz);
  };
  const cell = ({ cells, points, id }, x, y, z) => {
    const gx = x * cells, gy = y * cells, gz = z * cells, i = Math.floor(gx), j = Math.floor(gy), k = Math.floor(gz);
    let best = 1;
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (let c = -1; c <= 1; c++) {
      const p = points[id(i + a, j + b, k + c)];
      best = Math.min(best, (i + a + p[0] - gx) ** 2 + (j + b + p[1] - gy) ** 2 + (k + c + p[2] - gz) ** 2);
    }
    return 1 - Math.sqrt(best);
  };
  const v = [octave(4), octave(8), octave(16)], w = [octave(4), octave(10)];
  const data = new Uint8Array(size ** 3);
  for (let z = 0, n = 0; z < size; z++) {
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++, n++) {
        const p = [x / size, y / size, z / size];
        const soft = value(v[0], ...p) * 0.55 + value(v[1], ...p) * 0.3 + value(v[2], ...p) * 0.15;
        const puffy = cell(w[0], ...p) * 0.7 + cell(w[1], ...p) * 0.3;
        data[n] = Math.max(0, Math.min(255, (soft * 0.55 + puffy * 0.6) * 255));
      }
    }
  }
  const t = new THREE.Data3DTexture(data, size, size, size);
  t.format = THREE.RedFormat;
  t.minFilter = t.magFilter = THREE.LinearFilter;
  t.wrapS = t.wrapT = t.wrapR = THREE.RepeatWrapping;
  t.unpackAlignment = 1;
  t.needsUpdate = true;
  return t;
}

const MARCH = /* glsl */`
  precision highp float;
  precision highp sampler3D;
  uniform sampler3D noise;
  uniform vec3 sunDir, sunColor, topColor, bottomColor;
  uniform float coverage, time;
  varying vec2 vUv;

  const float BASE = 700.0, TOP = 1250.0;

  float density(vec3 p) {
    float h = (p.y - BASE) / (TOP - BASE);
    if (h <= 0.0 || h >= 1.0) return 0.0;
    vec3 q = (p + vec3(time * 9.0, 0.0, time * 3.0)) / 2600.0;
    float shape = texture(noise, q).r;
    float detail = texture(noise, q * 5.3).r;
    float profile = smoothstep(0.0, 0.18, h) * smoothstep(1.0, 0.45, h);   // base reta, topo arredondado
    float d = shape * profile - (1.0 - coverage) * 0.95 - (1.0 - detail) * 0.16;
    return clamp(d * 3.5, 0.0, 1.0);
  }

  void main() {
    float azimuth = (vUv.x - 0.5) * 6.2831853;
    float y = max(vUv.y * vUv.y, 0.004);                 // mais resolução perto do horizonte
    float r = sqrt(1.0 - y * y);
    vec3 dir = vec3(cos(azimuth) * r, y, sin(azimuth) * r);

    float t0 = BASE / y, t1 = min(TOP / y, t0 + 2600.0);
    const int STEPS = 40;
    float stride = (t1 - t0) / float(STEPS);
    float t = t0 + stride * fract(sin(dot(vUv, vec2(12.9898, 78.233))) * 43758.5453);

    float mu = dot(dir, sunDir);
    float silver = 0.6 + 1.6 * pow(max(mu, 0.0), 8.0);   // borda prateada contra o sol
    vec3 color = vec3(0.0);
    float through = 1.0;
    for (int i = 0; i < STEPS && through > 0.02; i++, t += stride) {
      vec3 p = dir * t;
      float d = density(p);
      if (d <= 0.0) continue;
      float shade = 0.0;
      for (int k = 1; k <= 5; k++) shade += density(p + sunDir * float(k) * 55.0);
      float light = exp(-shade * 0.9) + 0.18 * exp(-shade * 0.2);
      float h = (p.y - BASE) / (TOP - BASE);
      vec3 sample_ = sunColor * light * silver + mix(bottomColor, topColor, h);
      float alpha = 1.0 - exp(-d * stride * 0.014);
      color += through * alpha * sample_;
      through *= 1.0 - alpha;
    }
    float alpha = (1.0 - through) * smoothstep(0.015, 0.14, dir.y);   // some na névoa do horizonte
    gl_FragColor = vec4(color / max(1.0 - through, 0.001), alpha);
  }
`;

export function createClouds(renderer, scene) {
  const target = new THREE.WebGLRenderTarget(WIDTH, HEIGHT, { type: THREE.HalfFloatType, depthBuffer: false });
  target.texture.wrapS = THREE.RepeatWrapping;
  target.scissorTest = true;

  const march = new THREE.ShaderMaterial({
    uniforms: {
      noise: { value: noiseTexture() }, coverage: { value: CLOUD_LEVELS.light }, time: { value: 0 },
      sunDir: { value: new THREE.Vector3(0, 1, 0) }, sunColor: { value: new THREE.Vector3() },
      topColor: { value: new THREE.Vector3() }, bottomColor: { value: new THREE.Vector3() },
    },
    vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
    fragmentShader: MARCH, depthTest: false, depthWrite: false,
  });
  const quad = new THREE.Scene();
  quad.add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), march));
  const ortho = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);

  // cúpula sempre "no infinito", centrada em quem estiver olhando (inclusive o reflexo da pista)
  const dome = new THREE.Mesh(new THREE.SphereGeometry(1, 48, 24, 0, Math.PI * 2, 0, Math.PI / 2), new THREE.ShaderMaterial({
    uniforms: { sky: { value: target.texture } },
    vertexShader: `varying vec3 vDir;
      void main() {
        vDir = position;
        gl_Position = projectionMatrix * vec4(mat3(viewMatrix) * position * 1000.0, 1.0);
        gl_Position.z = gl_Position.w * 0.99999;
      }`,
    fragmentShader: `uniform sampler2D sky; varying vec3 vDir;
      void main() {
        vec3 d = normalize(vDir);
        vec2 uv = vec2(atan(d.z, d.x) / 6.2831853 + 0.5, sqrt(max(d.y, 0.0)));
        gl_FragColor = textureGrad(sky, uv, vec2(0.0), vec2(0.0));
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
    transparent: true, depthWrite: false, side: THREE.BackSide,
  }));
  dome.frustumCulled = false;
  dome.renderOrder = -1;
  scene.add(dome);

  let slice = 0, dirty = true, clock = 0;
  const draw = (x, width) => {
    target.scissor.set(x, 0, width, HEIGHT);
    const previous = renderer.getRenderTarget();
    renderer.setRenderTarget(target);
    renderer.render(quad, ortho);
    renderer.setRenderTarget(previous);
  };

  return {
    dome,
    set(name) {
      const coverage = CLOUD_LEVELS[name] ?? CLOUD_LEVELS.light;
      march.uniforms.coverage.value = coverage;
      dome.visible = coverage > 0;
      dirty = true;
    },
    setLook(name, direction) {
      const look = LOOKS[name] ?? LOOKS.dusk, u = march.uniforms;
      u.sunDir.value.set(...direction).normalize();
      u.sunColor.value.set(...look.sun);
      u.topColor.value.set(...look.top);
      u.bottomColor.value.set(...look.bottom);
      dirty = true;
    },
    update(dt) {
      clock += Math.min(dt, 0.1);
      if (!dome.visible) return;
      march.uniforms.time.value = clock;
      if (dirty) { draw(0, WIDTH); dirty = false; return; }
      const width = WIDTH / SLICES;
      draw(slice * width, width);
      slice = (slice + 1) % SLICES;
    },
  };
}
