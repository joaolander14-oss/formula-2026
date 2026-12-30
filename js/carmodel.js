// Carro original em "hard surface": seções lofteadas, chapas chanfradas, aerofólios e rodas torneadas.
// A geometria é criada uma vez e compartilhada entre os 22 carros; só a pintura muda. Frente = +z.
import * as THREE from 'three';
import { treadGroove } from './tread.js';
import { WHEELS } from './thermal.js';
import { COMPOUNDS, rainTyre } from './tyres.js';
import { SURFACES } from './materials.js';
import { NORMALS, treadNormal } from './normals.js';
import { DEFAULT_FINISH, finishOf, paintLook } from './paintwork.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

let envMap = null;
const WHITE = new THREE.Color(0xffffff);
// materiais com reflexo: à noite o "céu" que eles espelham precisa ser mais escuro
const reflective = [];
let envScale = 1, neonVisible = false;
function dim(material) {
  material.userData.envBase ??= material.envMapIntensity;
  material.envMapIntensity = material.userData.envBase * envScale;
}
export function trackEnv(material) {
  reflective.push(material);
  dim(material);
  return material;
}
const underglow = [];
export const environment = () => envMap;
export function setCarLook(env, neonOn) {
  envScale = env;
  neonVisible = neonOn;
  reflective.forEach(dim);
  underglow.forEach(m => { m.visible = neonOn; });
}
// O verniz é um espelho: o que ele mostra é este "autódromo" de reflexo
// (céu em degradê, horizonte claro, chão, arquibancadas, sol e faixas de luz).
function reflectionScene() {
  const scene = new THREE.Scene();
  const sky = new THREE.SphereGeometry(20, 48, 32);
  const p = sky.attributes.position, colors = [], c = new THREE.Color();
  const stops = [[-1, 0x141812], [-0.25, 0x2c3324], [-0.02, 0x55584f], [0.02, 0xeef4fb], [0.15, 0xa8cdf0], [0.5, 0x4f8fd6], [1, 0x1f56a8]];
  const next = new THREE.Color();
  for (let i = 0; i < p.count; i++) {
    const h = p.getY(i) / 20;
    const k = Math.max(1, stops.findIndex(s => s[0] >= h));
    const [a, ca] = stops[k - 1], [b, cb] = stops[k];
    c.set(ca).lerp(next.set(cb), Math.min(1, Math.max(0, (h - a) / (b - a))));
    colors.push(c.r, c.g, c.b);
  }
  sky.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  scene.add(new THREE.Mesh(sky, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide })));

  // cores acima de 1 viram brilho forte no verniz
  const panel = (geometry, color, power, x, y, z) => {
    const m = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(power), side: THREE.DoubleSide }));
    m.position.set(x, y, z);
    m.lookAt(0, 0, 0);
    scene.add(m);
  };
  panel(new THREE.CircleGeometry(1.3, 32), 0xfff1d0, 14, 9, 13, 6);        // sol
  panel(new THREE.PlaneGeometry(14, 0.9), 0xffffff, 3.2, -11, 8, 0);       // faixas que "correm" na carroceria
  panel(new THREE.PlaneGeometry(14, 0.5), 0xffffff, 2.2, 11, 5, -3);
  panel(new THREE.PlaneGeometry(9, 2.2), 0xffffff, 1.6, 0, 15, -4);
  for (let i = -3; i <= 3; i++) panel(new THREE.PlaneGeometry(2.4, 1.3), i % 2 ? 0x2b3f63 : 0x8d98a8, 1, i * 3, 0.7, -15);
  return scene;
}

export function setupEnvironment(renderer) {
  const pmrem = new THREE.PMREMGenerator(renderer);
  envMap = pmrem.fromScene(reflectionScene(), 0.005).texture;   // quase sem desfoque: reflexo nítido
  pmrem.dispose();
}

// mapa de relevo a partir de ruído: flocos metálicos (fino) e "casca de laranja" (suave)
function bumpNormals(size, cell, strength, repeatU, repeatV) {
  let seed = 5;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const n = size / cell;
  const grid = Array.from({ length: n * n }, () => [rnd() * 2 - 1, rnd() * 2 - 1]);
  const at = (i, j) => grid[((j + n) % n) * n + ((i + n) % n)];
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const gx = x / cell, gy = y / cell, i = Math.floor(gx), j = Math.floor(gy), fx = gx - i, fy = gy - j;
      const mix = k => (at(i, j)[k] * (1 - fx) + at(i + 1, j)[k] * fx) * (1 - fy)
        + (at(i, j + 1)[k] * (1 - fx) + at(i + 1, j + 1)[k] * fx) * fy;
      const nx = mix(0) * strength, ny = mix(1) * strength, len = Math.hypot(nx, ny, 1);
      data.set([(nx / len) * 127 + 128, (ny / len) * 127 + 128, (1 / len) * 127 + 128, 255], (y * size + x) * 4);
    }
  }
  const t = new THREE.DataTexture(data, size, size);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(repeatU, repeatV);
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.needsUpdate = true;
  return t;
}

/* ---------- ferramentas de modelagem ---------- */

// nível de detalhe das peças que estão sendo geradas (alto perto da câmera, baixo longe)
let hi = true;

// seções intermediárias por Catmull-Rom: a carroceria fica curva em vez de facetada
function refine(sections, steps) {
  const full = sections.map(([z, w, y0, y1, cx = 0, n = 3.2]) => [z, w, y0, y1, cx, n]);
  const out = [];
  for (let i = 0; i < full.length - 1; i++) {
    const p0 = full[Math.max(i - 1, 0)], p1 = full[i], p2 = full[i + 1], p3 = full[Math.min(i + 2, full.length - 1)];
    for (let k = 0; k < steps; k++) {
      const t = k / steps, t2 = t * t, t3 = t2 * t;
      out.push(p1.map((_, j) => 0.5 * (2 * p1[j] + (p2[j] - p0[j]) * t
        + (2 * p0[j] - 5 * p1[j] + 4 * p2[j] - p3[j]) * t2 + (3 * p1[j] - p0[j] - 3 * p2[j] + p3[j]) * t3)));
    }
  }
  out.push(full.at(-1));
  return out;
}

// superfície contínua por seções [z, meiaLargura, base, topo, x, "quadratura"]
function loft(source, around = 28) {
  const sections = refine(source, hi ? 3 : 1);
  const segments = hi ? Math.round(around * 1.6) : Math.ceil(around * 0.5);
  const pos = [], uv = [], index = [];
  const ring = ([z, w, y0, y1, cx = 0, n = 3.2], i) => {
    const a = (i / segments) * Math.PI * 2, c = Math.cos(a), s = Math.sin(a), e = 2 / n;
    return [cx + w * Math.sign(c) * Math.abs(c) ** e, (y0 + y1) / 2 + ((y1 - y0) / 2) * Math.sign(s) * Math.abs(s) ** e, z];
  };
  // as seções vêm de trás (z menor) para a frente
  for (const section of sections) {
    for (let i = 0; i <= segments; i++) {
      pos.push(...ring(section, i));
      uv.push(i / segments, section[0]);
    }
  }
  const row = segments + 1;
  for (let j = 0; j < sections.length - 1; j++) {
    for (let i = 0; i < segments; i++) {
      const a = j * row + i, b = a + 1, c = a + row, d = c + 1;
      index.push(a, b, c, b, d, c);
    }
  }
  // tampas com vértices próprios, para a quina ficar viva
  for (const [section, front] of [[sections[0], false], [sections.at(-1), true]]) {
    const start = pos.length / 3;
    pos.push(section[4] ?? 0, (section[2] + section[3]) / 2, section[0]);
    uv.push(0.5, 0.5);
    for (let i = 0; i <= segments; i++) { pos.push(...ring(section, i)); uv.push(0, 0); }
    for (let i = 0; i < segments; i++) {
      const a = start + 1 + i, b = a + 1;
      index.push(...(front ? [start, a, b] : [start, b, a]));
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(index);
  g.computeVertexNormals();
  return g;
}

function extrude(points, depth, bevel = 0.01) {
  const shape = new THREE.Shape(points.map(([u, v]) => new THREE.Vector2(u, v)));
  return new THREE.ExtrudeGeometry(shape, {
    depth: Math.max(depth - bevel * 2, 0.001), bevelEnabled: true,
    bevelThickness: bevel, bevelSize: bevel, bevelOffset: -bevel, bevelSegments: hi ? 3 : 1,
  }).translate(0, 0, -depth / 2 + bevel);
}
// chapa vertical vista de lado: pontos [z, y]
const side = (points, thick, x, bevel) => extrude(points, thick, bevel).rotateY(-Math.PI / 2).translate(x, 0, 0);
// chapa deitada vista de cima: pontos [x, z]
const plan = (points, thick, y, bevel) => extrude(points, thick, bevel).rotateX(Math.PI / 2).translate(0, y, 0);

// elemento de asa com perfil de aerofólio, centrado na origem
function foil(span, chord, thick, camber) {
  const top = [], bottom = [];
  const points = hi ? 24 : 7;
  for (let i = 0; i <= points; i++) {
    const t = i / points, u = (0.5 - t) * chord;   // t = 0 é o bordo de ataque (frente)
    const th = 5 * thick * (0.2969 * Math.sqrt(t) - 0.126 * t - 0.3516 * t * t + 0.2843 * t ** 3 - 0.1036 * t ** 4);
    const mid = -camber * 4 * t * (1 - t);     // asa invertida: gera carga para baixo
    top.push([u, mid + th]);
    bottom.push([u, mid - th]);
  }
  return extrude([...top, ...bottom.reverse().slice(1, -1)], span, 0.004).rotateY(-Math.PI / 2);
}

function rod(a, b, radius = 0.022) {
  const A = new THREE.Vector3(...a), B = new THREE.Vector3(...b), d = B.clone().sub(A);
  const g = new THREE.CylinderGeometry(radius, radius, d.length(), hi ? 12 : 5);
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize()));
  return g.translate((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2);
}

const tube = (points, radius) =>
  new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points.map(p => new THREE.Vector3(...p))), hi ? 72 : 20, radius, hi ? 16 : 6);

const box = (w, h, d, x, y, z) => new THREE.BoxGeometry(w, h, d).translate(x, y, z);

// junta tudo que usa o mesmo material numa malha só (poucas chamadas de desenho)
function merge(list) {
  return mergeGeometries(list.map(g => (g.index ? g.toNonIndexed() : g)));
}

/* ---------- peças ---------- */

let parts = null, lowParts = null, rainGeometry = null, stripGeometry = null;
function buildParts(high) {
  hi = high;
  const n = (a, b) => (hi ? a : b);   // segmentos: perto / longe
  const paint = [], accent = [], carbon = [], metal = [], glass = [];
  const wingFPaint = [], wingFAccent = [], wingFCarbon = [], wingRPaint = [], wingRCarbon = [], wingRAccent = [];
  const headAccent = [], headGlass = [], headCarbon = [];   // capacete: some na câmera de dentro

  // monocoque e bico numa superfície só
  paint.push(loft([
    [-0.55, 0.34, 0.2, 0.66, 0, 4], [-0.1, 0.36, 0.2, 0.68, 0, 4], [0.45, 0.34, 0.2, 0.66, 0, 3.5],
    [0.85, 0.27, 0.23, 0.62, 0, 3], [1.35, 0.19, 0.27, 0.54, 0, 2.8], [1.85, 0.13, 0.25, 0.44, 0, 2.6],
    [2.2, 0.085, 0.21, 0.33, 0, 2.4], [2.34, 0.045, 0.2, 0.27, 0, 2],
  ]));
  // tampa do motor, afinando até o câmbio
  paint.push(loft([
    [-2.05, 0.05, 0.36, 0.5], [-1.7, 0.09, 0.3, 0.6], [-1.2, 0.17, 0.26, 0.72], [-0.8, 0.22, 0.26, 0.86],
    [-0.5, 0.2, 0.3, 1.02, 0, 2.6], [-0.3, 0.14, 0.62, 1.06, 0, 2.4],
  ]));
  for (const s of [-1, 1]) {
    // sidepods com boca de entrada e rebaixo na traseira
    paint.push(loft([
      [-1.35, 0.08, 0.2, 0.36, s * 0.34, 3], [-0.95, 0.17, 0.2, 0.46, s * 0.45, 3.5], [-0.45, 0.24, 0.19, 0.55, s * 0.56, 4],
      [0.0, 0.25, 0.24, 0.6, s * 0.58, 5], [0.32, 0.22, 0.34, 0.6, s * 0.56, 5],
    ]));
    carbon.push(box(0.36, 0.17, 0.03, s * 0.56, 0.47, 0.325));                  // entrada de ar
    accent.push(side([[-1.0, 0.44], [0.25, 0.54], [0.25, 0.585], [-0.75, 0.52]], 0.012, s * 0.815, 0.003));
    // retrovisores
    carbon.push(rod([s * 0.28, 0.58, 0.7], [s * 0.5, 0.71, 0.75], 0.015));
    accent.push(loft([[0.7, 0.085, 0.69, 0.79, s * 0.52, 4], [0.79, 0.1, 0.685, 0.795, s * 0.52, 4], [0.83, 0.07, 0.7, 0.78, s * 0.52, 3]], 12));
    metal.push(box(0.16, 0.08, 0.008, s * 0.52, 0.74, 0.697));
    // bargeboards / defletores
    carbon.push(side([[0.35, 0.12], [0.85, 0.12], [0.78, 0.42], [0.45, 0.5]], 0.018, s * 0.66, 0.005));

    // suspensão: braços em V na frente e atrás
    for (const [z, x] of [[1.55, 0.8], [-1.55, 0.78]]) {
      const hub = s * (x - 0.16), body = s * 0.17, fwd = z > 0 ? 1 : -1;
      for (const y of [0.28, 0.5]) {
        carbon.push(rod([body, y, z + 0.32], [hub, y, z]), rod([body, y, z - 0.28], [hub, y, z]));
      }
      carbon.push(rod([body, 0.6, z - 0.05 * fwd], [hub, 0.3, z], 0.018));
      carbon.push(box(0.09, 0.3, 0.2, hub, 0.36, z));                            // duto de freio
    }
    // endplates das asas
    wingFAccent.push(side([[1.98, 0.09], [2.5, 0.09], [2.46, 0.2], [2.14, 0.38], [1.98, 0.36]], 0.025, s * 0.93, 0.008));
    wingRPaint.push(side([[-2.16, 0.62], [-1.86, 0.55], [-1.68, 0.86], [-1.7, 1.08], [-2.16, 1.12]], 0.025, s * 0.56, 0.008));
    wingRCarbon.push(side([[-2.02, 0.3], [-1.9, 0.3], [-1.82, 0.62], [-1.98, 0.62]], 0.02, s * 0.54, 0.005));
  }

  // assoalho com bordas recortadas e difusor
  carbon.push(plan([
    [-0.32, 1.1], [0.32, 1.1], [0.72, 0.65], [0.82, 0.1], [0.74, -0.7], [0.6, -1.15], [0.52, -2.0],
    [-0.52, -2.0], [-0.6, -1.15], [-0.74, -0.7], [-0.82, 0.1], [-0.72, 0.65],
  ], 0.045, 0.13, 0.012));
  for (const x of [-0.4, -0.2, 0, 0.2, 0.4]) carbon.push(side([[-2.08, 0.1], [-1.65, 0.11], [-2.08, 0.34]], 0.012, x, 0.003));

  // asa dianteira: plano principal + segundo elemento fixos
  wingFCarbon.push(foil(1.84, 0.36, 0.045, 0.02).translate(0, 0.13, 2.32));
  wingFPaint.push(foil(1.82, 0.22, 0.03, 0.025).rotateX(-0.12).translate(0, 0.185, 2.17));
  for (const x of [-0.07, 0.07]) carbon.push(box(0.018, 0.11, 0.2, x, 0.19, 2.24));
  // asa traseira: plano principal, beam wing e pilar
  wingRAccent.push(foil(1.1, 0.34, 0.04, 0.03).rotateX(-0.08).translate(0, 0.93, -1.9));
  wingRCarbon.push(foil(1.06, 0.2, 0.025, 0.02).rotateX(-0.2).translate(0, 0.56, -1.99));
  carbon.push(side([[-1.98, 0.45], [-1.82, 0.45], [-1.86, 0.93], [-1.95, 0.93]], 0.05, 0, 0.012));

  // cockpit, halo, santantônio e barbatana
  carbon.push(loft([[-0.22, 0.2, 0.64, 0.7], [0.1, 0.23, 0.65, 0.705], [0.5, 0.17, 0.64, 0.68]]));
  headCarbon.push(tube([[-0.29, 0.66, -0.22], [-0.33, 0.85, 0.05], [-0.2, 0.9, 0.42], [0, 0.91, 0.53], [0.2, 0.9, 0.42], [0.33, 0.85, 0.05], [0.29, 0.66, -0.22]], 0.035));
  headCarbon.push(rod([0, 0.66, 0.66], [0, 0.91, 0.53], 0.032));
  carbon.push(box(0.17, 0.12, 0.02, 0, 0.93, -0.29));                            // tomada de ar do motor
  accent.push(side([[-1.85, 0.56], [-1.55, 0.6], [-0.6, 0.92], [-0.55, 1.08], [-1.1, 1.0]], 0.018, 0, 0.005));
  accent.push(box(0.32, 0.025, 0.07, 0, 1.085, -0.4), box(0.04, 0.07, 0.04, 0, 1.05, -0.4));  // câmera
  metal.push(new THREE.CylinderGeometry(0.07, 0.065, 0.2, n(32, 10), 1, true).rotateX(Math.PI / 2).translate(0, 0.45, -2.08));

  // capacete e volante
  headAccent.push(new THREE.SphereGeometry(0.15, n(48, 12), n(32, 8)).scale(1, 0.95, 1.1).translate(0, 0.75, 0.08));
  headGlass.push(new THREE.SphereGeometry(0.153, n(48, 10), n(12, 4), Math.PI * 0.2, Math.PI * 0.6, Math.PI * 0.36, Math.PI * 0.2).scale(1, 0.95, 1.1).translate(0, 0.75, 0.08));
  carbon.push(box(0.24, 0.09, 0.04, 0, 0.68, 0.38));

  if (hi) detailBody({ paint, accent, carbon, metal, glass, headCarbon, wingFAccent, wingFCarbon, wingRCarbon });
  else {
    headCarbon.push(box(0.02, 0.01, 0.06, 0, 0.893, 0.08));
    glass.push(box(0.11, 0.05, 0.004, 0, 0.695, 0.358));   // tela do volante
  }

  // pneu torneado com ombros arredondados e roda de 18"
  const lathe = (pts, seg) => new THREE.LatheGeometry(pts.map(([r, y]) => new THREE.Vector2(r, y)), seg).rotateZ(-Math.PI / 2);
  const wheel = (width) => {
    const h = width / 2;
    const rubber = lathe([[0.235, -h + 0.02], [0.262, -h + 0.008], [0.3, -h], [0.322, -h + 0.004], [0.34, -h + 0.015],
      [0.352, -h + 0.03], [0.358, -h + 0.05], [0.36, -h * 0.5], [0.36, 0], [0.36, h * 0.5], [0.358, h - 0.05],
      [0.352, h - 0.03], [0.34, h - 0.015], [0.322, h - 0.004], [0.3, h], [0.262, h - 0.008], [0.235, h - 0.02]], n(64, 14));
    const rim = [lathe([[0.235, -h + 0.02], [0.228, -h + 0.035], [0.2, -h + 0.05], [0.19, -h * 0.4], [0.19, h * 0.4],
      [0.2, h - 0.05], [0.228, h - 0.035], [0.235, h - 0.02]], n(48, 12))];
    const stripe = [], disc = [];
    for (const s of [-1, 1]) {
      stripe.push(new THREE.TorusGeometry(0.29, 0.008, n(6, 3), n(64, 16)).rotateY(Math.PI / 2).translate(s * (h + 0.001), 0, 0));
      const spokes = n(11, 5);
      for (let k = 0; k < spokes; k++) {
        const turn = (k / spokes) * Math.PI * 2;
        rim.push(box(0.022, 0.15, 0.024, 0, 0.125, -0.014).rotateX(turn + 0.09).translate(s * (h - 0.05), 0, 0));
        if (hi) rim.push(box(0.022, 0.15, 0.012, 0, 0.125, 0.018).rotateX(turn - 0.07).translate(s * (h - 0.058), 0, 0));
      }
      rim.push(new THREE.CylinderGeometry(0.065, 0.075, 0.035, n(32, 8)).rotateZ(Math.PI / 2).translate(s * (h - 0.04), 0, 0));
      if (!hi) continue;
      rim.push(new THREE.CylinderGeometry(0.032, 0.032, 0.05, 6).rotateZ(Math.PI / 2).translate(s * (h - 0.012), 0, 0));   // porca central
      rim.push(new THREE.TorusGeometry(0.222, 0.007, 8, 72).rotateY(Math.PI / 2).translate(s * (h - 0.02), 0, 0));
      for (let k = 0; k < 20; k++) {   // parafusos do aro
        rim.push(new THREE.CylinderGeometry(0.008, 0.008, 0.012, 6).rotateZ(Math.PI / 2)
          .translate(s * (h - 0.012), 0.21, 0).rotateX((k / 20) * Math.PI * 2));
      }
      for (const arc of [0, Math.PI]) {   // marcas na lateral do pneu (dá para ver a roda girar)
        for (let k = 0; k < 9; k++) stripe.push(box(0.004, 0.022, 0.016, s * (h + 0.004), 0.318, 0).rotateX(arc + k * 0.075));
      }
    }
    disc.push(new THREE.CylinderGeometry(0.17, 0.17, 0.018, n(40, 10)).rotateZ(Math.PI / 2).translate(-0.022, 0, 0));
    disc.push(new THREE.CylinderGeometry(0.17, 0.17, 0.018, n(40, 10)).rotateZ(Math.PI / 2).translate(0.022, 0, 0));
    if (hi) for (let k = 0; k < 36; k++) disc.push(box(0.03, 0.045, 0.008, 0, 0.142, 0).rotateX((k / 36) * Math.PI * 2));   // aletas de ventilação
    return { rubber: merge([rubber]), rim: merge(rim), stripe: merge(stripe), disc: merge(disc) };
  };

  return {
    paint: merge(paint), accent: merge(accent), carbon: merge(carbon), metal: merge(metal), glass: merge(glass),
    wingFPaint: merge(wingFPaint), wingFAccent: merge(wingFAccent), wingFCarbon: merge(wingFCarbon),
    wingRPaint: merge(wingRPaint), wingRAccent: merge(wingRAccent), wingRCarbon: merge(wingRCarbon),
    // halo da câmera do piloto: mais fino e mais alto, para não tampar a pista
    viewHalo: merge([
      tube([[-0.34, 0.66, -0.22], [-0.42, 0.9, 0.08], [-0.27, 0.99, 0.44], [0, 1.0, 0.54], [0.27, 0.99, 0.44], [0.42, 0.9, 0.08], [0.34, 0.66, -0.22]], 0.017),
      rod([0, 0.6, 0.68], [0, 1.0, 0.54], 0.013),
    ]),
    headAccent: merge(headAccent), headGlass: merge(headGlass), headCarbon: merge(headCarbon),
    ...glowParts(),
    frontFlap: merge([-1, 1].map(s => foil(0.78, 0.15, 0.02, 0.022).translate(s * 0.5, 0, 0))),
    rearFlap: merge([foil(1.08, 0.2, 0.022, 0.025)]),
    front: wheel(0.3), rear: wheel(0.4),
  };
}

// peças pequenas, só na malha detalhada
function detailBody({ paint, accent, carbon, metal, glass, headCarbon, wingFAccent, wingFCarbon, wingRCarbon }) {
  // elementos extras da asa dianteira e apoios dos endplates
  for (const s of [-1, 1]) {
    for (let k = 0; k < 2; k++) {
      (k ? wingFAccent : wingFCarbon).push(foil(0.8, 0.11, 0.015, 0.02).rotateX(-0.25 - k * 0.14).translate(s * 0.5, 0.215 + k * 0.04, 2.1 - k * 0.09));
    }
    wingFCarbon.push(plan([[s * 0.86, 2.5], [s * 0.99, 2.45], [s * 0.99, 2.02], [s * 0.86, 1.98]], 0.012, 0.085, 0.003));
    for (const x of [0.3, 0.55, 0.78]) wingFCarbon.push(side([[2.1, 0.135], [2.34, 0.135], [2.16, 0.21]], 0.008, s * x, 0.002));
    // aletas na borda do assoalho
    for (let k = 0; k < 7; k++) carbon.push(box(0.11, 0.012, 0.035, s * (0.76 - k * 0.012), 0.165, 0.35 - k * 0.14).rotateY(s * 0.02));
    carbon.push(side([[-0.9, 0.15], [0.4, 0.15], [0.3, 0.23], [-0.8, 0.19]], 0.008, s * 0.8, 0.002));
    // saídas de ar em persiana na carroceria
    for (let k = 0; k < 8; k++) carbon.push(box(0.15, 0.008, 0.028, s * (0.5 - k * 0.012), 0.585 - k * 0.022, -0.3 - k * 0.075));
    // pushrod, barra de direção e pinças de freio
    metal.push(rod([s * 0.16, 0.62, 1.42], [s * 0.6, 0.27, 1.55], 0.012));
    carbon.push(rod([s * 0.14, 0.4, 1.72], [s * 0.64, 0.4, 1.66], 0.012));
    for (const [z, x] of [[1.55, 0.62], [-1.55, 0.56]]) {
      metal.push(new THREE.TorusGeometry(0.145, 0.028, 8, 20, Math.PI * 0.6).rotateY(Math.PI / 2).rotateX(-0.4).translate(s * x, 0.36, z));
      for (let k = 0; k < 3; k++) carbon.push(box(0.03, 0.012, 0.26, s * (x + 0.05), 0.46 + k * 0.045, z));
    }
    // endplate traseiro com fendas
    for (let k = 0; k < 4; k++) wingRCarbon.push(box(0.031, 0.012, 0.17, s * 0.56, 1.075 - k * 0.04, -1.86));
    // ombros, braços e luvas do piloto
    accent.push(new THREE.SphereGeometry(0.09, 20, 12).scale(1, 0.75, 1.1).translate(s * 0.15, 0.66, 0.06));
    accent.push(rod([s * 0.17, 0.66, 0.09], [s * 0.14, 0.68, 0.34], 0.036));
    carbon.push(new THREE.SphereGeometry(0.042, 14, 10).translate(s * 0.12, 0.69, 0.36));
    carbon.push(loft([[-0.2, 0.035, 0.66, 0.78, s * 0.22], [0.05, 0.035, 0.66, 0.77, s * 0.235], [0.3, 0.025, 0.66, 0.72, s * 0.2]], 8));
    metal.push(box(0.012, 0.02, 0.5, s * 0.815, 0.29, -0.45));
  }
  // difusor, antenas, sonda e escape
  for (const x of [-0.5, -0.3, -0.1, 0.1, 0.3, 0.5]) carbon.push(side([[-2.1, 0.095], [-1.75, 0.105], [-2.1, 0.24]], 0.008, x, 0.002));
  metal.push(rod([0, 0.44, 1.9], [0, 0.6, 1.93], 0.006), rod([0, 0.6, 1.93], [0, 0.6, 2.02], 0.005));
  for (const [x, h] of [[-0.06, 0.13], [0.07, 0.09]]) carbon.push(rod([x, 0.6, 0.95], [x, 0.6 + h, 0.93], 0.004));
  metal.push(new THREE.TorusGeometry(0.072, 0.008, 8, 32).translate(0, 0.45, -2.18));
  carbon.push(new THREE.CircleGeometry(0.062, 32).rotateY(Math.PI).translate(0, 0.45, -2.12));
  carbon.push(box(0.2, 0.14, 0.04, 0, 0.36, -2.06));
  // faixas no bico e na tampa, volante com botões, viseira e respiros do capacete
  accent.push(box(0.05, 0.006, 0.5, 0, 0.662, 0.62));
  glass.push(box(0.11, 0.05, 0.004, 0, 0.695, 0.358));
  for (const [x, y] of [[-0.085, 0.7], [-0.085, 0.665], [0.085, 0.7], [0.085, 0.665]]) {
    metal.push(new THREE.CylinderGeometry(0.01, 0.01, 0.012, 10).rotateX(Math.PI / 2).translate(x, y, 0.357));
  }
  headCarbon.push(new THREE.TorusGeometry(0.151, 0.006, 6, 40).rotateX(Math.PI / 2).scale(1, 0.95, 1.1).translate(0, 0.71, 0.08));
  for (const x of [-0.04, 0, 0.04]) headCarbon.push(box(0.016, 0.01, 0.06, x, 0.893, 0.08));
}

/* ---------- peças que esquentam: cascas que somam brilho por cima das peças ---------- */

// shade(x, z) dá a força do brilho em cada ponto, para o calor ter um degradê
function shaded(list, shade) {
  const g = merge(list), p = g.attributes.position, colors = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i++) colors.fill(Math.max(0, Math.min(1, shade(p.getX(i), p.getZ(i), p.getY(i)))), i * 3, i * 3 + 3);
  g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return g;
}

function glowParts() {
  const exhaust = [
    new THREE.CylinderGeometry(0.076, 0.072, 0.22, 24, 1, true).rotateX(Math.PI / 2).translate(0, 0.45, -2.09),
    new THREE.TorusGeometry(0.072, 0.014, 8, 32).translate(0, 0.45, -2.195),
    new THREE.CircleGeometry(0.06, 24).rotateY(Math.PI).translate(0, 0.45, -2.14),
  ];
  const engine = loft([[-2.06, 0.056, 0.355, 0.508], [-1.7, 0.096, 0.295, 0.608], [-1.2, 0.177, 0.255, 0.728], [-0.75, 0.228, 0.255, 0.878]]);
  const sidepod = s => loft([
    [-1.355, 0.086, 0.195, 0.367, s * 0.34, 3], [-0.95, 0.176, 0.195, 0.467, s * 0.45, 3.5], [-0.4, 0.247, 0.185, 0.558, s * 0.565, 4],
  ]);
  const floor = [-1, 1].flatMap(s => [box(0.028, 0.02, 0.62, s * 0.79, 0.145, -0.12), box(0.028, 0.02, 0.6, s * 0.62, 0.135, -1.3)]);
  floor.push(box(1.02, 0.022, 0.03, 0, 0.105, -2.015));
  const tyre = width => {
    const h = width / 2, list = [new THREE.CylinderGeometry(0.3625, 0.3625, width - 0.09, 40, 1, true).rotateZ(Math.PI / 2)];
    for (const s of [-1, 1]) list.push(new THREE.RingGeometry(0.3, 0.338, 40).rotateY(s * Math.PI / 2).translate(s * (h + 0.006), 0, 0));
    return shaded(list, () => 1);
  };
  const middle = width => shaded(
    [new THREE.CylinderGeometry(0.3632, 0.3632, width - 0.09, 40, 10, true).rotateZ(Math.PI / 2)],
    x => (1 - Math.abs(x) / (width * 0.33)) * 1.5);
  const core = (width, side) => shaded(
    [new THREE.CylinderGeometry(0.3638, 0.3638, width - 0.1, 48, 18, true).rotateZ(Math.PI / 2)],
    x => Math.exp(-(((x + side * width * 0.09) / (width * 0.17)) ** 2)));
  const disc = shaded([-0.022, 0.022].map(x => new THREE.CylinderGeometry(0.1725, 0.1725, 0.0196, 40).rotateZ(Math.PI / 2).translate(x, 0, 0)), () => 1);
  const rim = width => shaded([-1, 1].map(s => new THREE.TorusGeometry(0.212, 0.012, 8, 48).rotateY(Math.PI / 2).translate(s * (width / 2 - 0.014), 0, 0)), () => 1);
  return {
    glowDisc: disc, glowRimF: rim(0.3), glowRimR: rim(0.4),
    glowMidF: middle(0.3), glowMidR: middle(0.4), glowCoreFL: core(0.3, 1), glowCoreFR: core(0.3, -1), glowCoreRL: core(0.4, 1), glowCoreRR: core(0.4, -1),
    glowExhaust: shaded(exhaust, () => 1),
    glowEngine: shaded([engine], (x, z) => (-0.7 - z) / 1.3),
    glowSideL: shaded([sidepod(1)], (x, z) => Math.min((-0.4 - z) / 0.6, (z + 1.45) / 0.3)),
    glowSideR: shaded([sidepod(-1)], (x, z) => Math.min((-0.4 - z) / 0.6, (z + 1.45) / 0.3)),
    glowFloor: shaded(floor, () => 1),
    glowTyreF: tyre(0.3), glowTyreR: tyre(0.4),
  };
}

const glowMaterial = () => new THREE.MeshBasicMaterial({
  color: 0x000000, vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false,
  polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
});

/* ---------- materiais ---------- */

function weave() {
  const c = document.createElement('canvas');
  c.width = c.height = 32;
  const g = c.getContext('2d');
  for (let i = 0; i < 8; i++) {
    for (let j = 0; j < 8; j++) {
      g.fillStyle = (i + j * 2) % 4 < 2 ? '#2b2d31' : '#17181b';
      g.fillRect(i * 4, j * 4, 4, 4);
    }
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(9, 9);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

let shared = null, flakes = null;
function sharedMaterials() {
  return {
    // fibra de carbono: reflexo alongado na direção das fibras, sob uma camada de resina
    carbon: new THREE.MeshPhysicalMaterial({ map: weave(), normalMap: NORMALS.twill, normalScale: new THREE.Vector2(0.55, 0.55), roughness: 0.42, metalness: 0.35, anisotropy: 0.7, anisotropyRotation: Math.PI / 4, clearcoat: 0.4, clearcoatRoughness: 0.12, envMap, envMapIntensity: 0.4 }),
    // titânio do escape, com as cores que o calor deixa
    metal: new THREE.MeshPhysicalMaterial({ color: 0xaab0b8, metalness: 1, roughness: 0.26, iridescence: 0.7, iridescenceIOR: 1.8, iridescenceThicknessMinimum: 180, iridescenceThicknessMaximum: 420, envMap }),
    glass: new THREE.MeshPhysicalMaterial({ color: 0x2a3648, metalness: 0.9, roughness: 0.03, iridescence: 1, iridescenceIOR: 1.6, clearcoat: 1, envMap, side: THREE.DoubleSide }),
    // borracha: fosca, com o brilho rasante típico (sheen)
    rubber: new THREE.MeshPhysicalMaterial({ color: 0x1b1b1e, roughness: 0.95, normalMap: NORMALS.tyre, roughnessMap: SURFACES.rubber.roughnessMap, normalScale: new THREE.Vector2(0.9, 0.9), sheen: 0.6, sheenColor: new THREE.Color(0x6a7080), sheenRoughness: 0.45 }),
    rim: new THREE.MeshPhysicalMaterial({ color: 0x4a4f59, metalness: 1, roughness: 0.34, anisotropy: 0.8, envMap }),
    stripe: new THREE.MeshStandardMaterial({ color: 0xffd400, roughness: 0.6 }),
    disc: new THREE.MeshStandardMaterial({ color: 0x3a3634, metalness: 0.3, roughness: 0.65, emissive: 0xff4a0a, emissiveIntensity: 0 }),
  };
}

// gotas de chuva: calotinhas espalhadas, num mapa de relevo que escorre sobre o verniz
let drops = null;
function dropNormals(size = 256) {
  let seed = 41;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const data = new Uint8Array(size * size * 4);
  for (let i = 0; i < size * size; i++) data.set([128, 128, 255, 255], i * 4);
  for (let n = 0; n < 420; n++) {
    const cx = rnd() * size, cy = rnd() * size, r = 2 + rnd() ** 3 * 9, stretch = 1 + rnd() * 1.6;
    for (let y = -Math.ceil(r * stretch); y <= r * stretch; y++) {
      for (let x = -Math.ceil(r); x <= r; x++) {
        const u = x / r, v = y / (r * stretch), d = u * u + v * v;
        if (d >= 1) continue;
        const z = Math.sqrt(1 - d * 0.85), len = Math.hypot(u, v, z);
        const i = ((((cy + y) | 0) % size + size) % size * size + (((cx + x) | 0) % size + size) % size) * 4;
        data.set([u / len * 127 + 128, v / len * 127 + 128, z / len * 127 + 128], i);
      }
    }
  }
  const t = new THREE.DataTexture(data, size, size);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(3, 3);
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.needsUpdate = true;
  return t;
}

const DUST = new THREE.Color(0x8a7350), SCUFF = new THREE.Color(0x8d9097), SILVER = new THREE.Color(0xdfe5ee);
let weaveMap = null;
// pintura em duas camadas (base + verniz) com o acabamento escolhido
export function paintMaterial(color, finish) {
  flakes ??= bumpNormals(256, 2, 0.9, 10, 7);
  drops ??= dropNormals();
  const f = finishOf(finish), extra = f.extra ?? {};
  const material = new THREE.MeshPhysicalMaterial({
    color, normalMap: flakes, clearcoatNormalMap: NORMALS.panels, envMap,
    ...(extra.iridescence && { iridescence: extra.iridescence, iridescenceIOR: extra.iridescenceIOR, iridescenceThicknessRange: extra.thickness }),
    ...(extra.weave && { map: (weaveMap ??= weave()) }),
  });
  material.userData = { finish, color: new THREE.Color(color), instanced: false };
  applyPaint(material, paintLook(finish));
  return material;
}

// aplica a aparência calculada (seco/molhado/sujo/riscado) ao material
export function applyPaint(material, look) {
  const u = material.userData, c = material.color;
  // nas malhas instanciadas a cor vem de cada carro: aqui só escurece
  if (u.instanced) c.copy(WHITE).multiplyScalar(look.tint);
  else {
    c.copy(u.color);
    if (look.silver) c.lerp(SILVER, look.silver);
    c.lerp(DUST, look.dirt * 0.65).lerp(SCUFF, look.scuff * 0.3).multiplyScalar(look.tint * (material.map ? 7 : 1));
  }
  material.roughness = look.roughness;
  material.metalness = look.metalness;
  material.clearcoat = look.clearcoat;
  material.clearcoatRoughness = look.clearcoatRoughness;
  material.normalScale.setScalar(look.flakes);
  const wet = look.drops > 0;
  material.clearcoatNormalMap = wet ? drops : NORMALS.panels;
  material.clearcoatNormalScale.setScalar(wet ? 0.35 + 0.6 * look.drops : 0.9);
  material.userData.envBase = look.env;
  material.envMapIntensity = look.env * envScale;
}
// as gotas escorrem para trás, mais depressa com o carro rápido
export function runDrops(v, dt) {
  if (!drops) return;
  drops.offset.y = (drops.offset.y + dt * (0.02 + v * 0.012)) % 1;
}

// faixa colorida do pneu mostra o composto
const bands = {}, treads = {};
// intermediário e chuva: sulcos em relevo e escurecidos, um desenho para cada
function treadMaterial(kind, slick) {
  const w = 1024, h = 256, data = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const c = 255 - 215 * treadGroove(kind, (x + 0.5) / w, (y + 0.5) / h);
    data.set([c, c, c, 255], (y * w + x) * 4);
  }
  const map = new THREE.DataTexture(data, w, h);
  map.wrapS = THREE.RepeatWrapping;
  map.colorSpace = THREE.SRGBColorSpace;
  map.magFilter = THREE.LinearFilter;
  map.minFilter = THREE.LinearMipmapLinearFilter;
  map.generateMipmaps = true;
  map.anisotropy = 8;
  map.needsUpdate = true;
  const material = slick.clone();
  material.map = map;
  material.normalMap = treadNormal(kind);
  material.color.set(0x34343a);
  material.roughnessMap = null;
  material.roughness = 0.82;
  material.userData = { tread: kind };
  return material;
}
export function setCompound(car, compound) {
  if (car.userData.compound === compound) return;
  car.userData.compound = compound;
  bands[compound] ??= new THREE.MeshStandardMaterial({ color: COMPOUNDS[compound].color, roughness: 0.6 });
  car.userData.stripes.forEach(s => { s.material = bands[compound]; });
  const slick = car.userData.slick ??= car.userData.rubbers[0].material;
  const rubber = rainTyre(compound) ? (treads[compound] ??= treadMaterial(compound, slick)) : slick;
  car.userData.rubbers.forEach(m => { m.material = rubber; });
}

// troca a malha do carro conforme a distância da câmera
export function setDetail(car, high) {
  const u = car.userData;
  if (u.high === high) return;
  u.high = high;
  const set = high ? parts : lowParts;
  for (const [mesh, path] of u.swap) mesh.geometry = path.split('.').reduce((o, k) => o[k], set);
}

export function buildCar(team, finish = DEFAULT_FINISH) {
  parts ??= buildParts(true);
  lowParts ??= buildParts(false);
  if (!shared) {
    shared = sharedMaterials();
    for (const m of Object.values(shared)) if (m.envMap) trackEnv(m);
  }
  flakes ??= bumpNormals(256, 2, 0.9, 10, 7);
  const body = trackEnv(paintMaterial(team.c1, finish)), trim = trackEnv(paintMaterial(team.c2, finish));

  const car = new THREE.Group();
  const swap = [];   // [malha, caminho da geometria em parts]
  const add = (path, material, parent = car, slot = path.split?.('.').at(-1)) => {
    const geometry = typeof path === 'string' ? path.split('.').reduce((o, k) => o[k], parts) : path;
    const mesh = new THREE.Mesh(geometry, material);
    if (typeof path === 'string') swap.push([mesh, path]);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.userData.slot = slot;   // nome da peça, usado no instanciamento
    parent.add(mesh);
    return mesh;
  };
  add('paint', body);
  add('accent', trim);
  add('carbon', shared.carbon);
  add('metal', shared.metal);
  add('glass', shared.glass);
  const wingF = [add('wingFPaint', body, car, 'paint'), add('wingFAccent', trim, car, 'accent'), add('wingFCarbon', shared.carbon, car, 'carbon')];
  const wingR = [add('wingRPaint', body, car, 'paint'), add('wingRAccent', trim, car, 'accent'), add('wingRCarbon', shared.carbon, car, 'carbon')];
  const head = [add('headAccent', trim), add('headGlass', shared.glass), add('headCarbon', shared.carbon)];
  const viewHalo = add('viewHalo', shared.carbon);
  viewHalo.visible = false;
  // cada peça quente tem o seu material, para ter o seu próprio brilho
  const glows = {}, hot = {};
  const addGlow = (key, path, parent) => {
    const mesh = add(path, glows[key] = glowMaterial(), parent);
    mesh.castShadow = mesh.receiveShadow = false;
    mesh.visible = false;
    hot[key] = mesh;
  };
  addGlow('exhaust', 'glowExhaust'); addGlow('engine', 'glowEngine');
  addGlow('sideL', 'glowSideL'); addGlow('sideR', 'glowSideR'); addGlow('floor', 'glowFloor');
  const frontFlap = add('frontFlap', trim);
  frontFlap.position.set(0, 0.25, 2.08);
  const rearFlap = add('rearFlap', body);
  rearFlap.position.set(0, 1.05, -2.02);
  rainGeometry ??= new THREE.BoxGeometry(0.14, 0.09, 0.05);
  const rain = add(rainGeometry, new THREE.MeshBasicMaterial({ color: 0x551111 }), car, 'rain');
  rain.position.set(0, 0.36, -2.09);

  // neon sob o assoalho, na cor mais viva da equipe (só aparece à noite)
  const tone = new THREE.Color(team.c1), hsl = tone.getHSL({});
  tone.setHSL(hsl.h, Math.max(hsl.s, 0.9), 0.55);
  const neon = new THREE.MeshBasicMaterial({ color: tone.multiplyScalar(3.2) });
  neon.visible = neonVisible;
  underglow.push(neon);
  for (const s of [-1, 1]) {
    stripGeometry ??= new THREE.BoxGeometry(0.035, 0.03, 1.9);
    const strip = new THREE.Mesh(stripGeometry, neon);
    strip.userData.slot = 'neon';
    strip.position.set(s * 0.8, 0.12, -0.25);
    car.add(strip);
  }

  const wheels = [], steering = [], stripes = [], hubs = [], tyres = [], rubbers = [];
  for (const [x, z, set] of [[-0.8, 1.55, 'front'], [0.8, 1.55, 'front'], [-0.77, -1.55, 'rear'], [0.77, -1.55, 'rear']]) {
    const hub = new THREE.Group(), spin = new THREE.Group();
    hub.position.set(x, 0.36, z);
    for (const key of ['rubber', 'rim', 'stripe', 'disc']) {
      const part = add(`${set}.${key}`, shared[key], spin);
      if (key === 'rubber') rubbers.push(part);
      if (key === 'stripe') stripes.push(part);
      if (key === 'rubber' || key === 'stripe') (tyres[wheels.length] ??= []).push(part);
    }
    const end = z > 0 ? 'F' : 'R', w = WHEELS[wheels.length];
    addGlow('tyre' + w, 'glowTyre' + end, spin); addGlow('mid' + w, 'glowMid' + end, spin); addGlow('spot' + w, 'glowCore' + end + (x > 0 ? 'L' : 'R'), spin);
    addGlow('disc' + w, 'glowDisc', spin); addGlow('rim' + w, 'glowRim' + end, spin);
    hub.add(spin);
    hubs.push(hub);
    car.add(hub);
    wheels.push(spin);
    if (z > 0) steering.push(hub);
  }
  car.userData = { wheels, steering, frontFlap, rearFlap, rain, stripes, rubbers, compound: null, swap, head, viewHalo, hubs, tyres, wingF, wingR, glows, hot, high: true };
  return car;
}
