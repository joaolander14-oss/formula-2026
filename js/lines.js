// Linhas pintadas da pista, como nas de verdade: tinta própria com grão antiderrapante (para não
// escorregar tanto na chuva), borrifada com fita de máscara e gasta nos lugares por onde se passa.
import * as THREE from 'three';
import { PIT } from './pit.js';

function paintTexture() {
  const size = 256, canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const g = canvas.getContext('2d');
  g.fillStyle = '#fff'; g.fillRect(0, 0, size, size);
  let seed = 9;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  // o grão da areia misturada na tinta e o asfalto que aparece onde ela gastou
  for (let i = 0; i < 9000; i++) {
    const v = 150 + Math.floor(rnd() * 90);
    g.fillStyle = `rgb(${v},${v},${v})`;
    g.fillRect(rnd() * size, rnd() * size, 1.5, 1.5);
  }
  for (let i = 0; i < 40; i++) {
    g.fillStyle = `rgba(60,62,68,${0.1 + rnd() * 0.25})`;
    g.beginPath(); g.ellipse(rnd() * size, rnd() * size, 2 + rnd() * 12, 1 + rnd() * 4, rnd() * 3, 0, 7); g.fill();
  }
  const t = new THREE.CanvasTexture(canvas);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

export function buildLines(scene, track) {
  const S = track.samples, n = S.length, L = track.length, w = track.width / 2, side = PIT.side;
  const at = s => S[((Math.round(s / track.step) % n) + n) % n];
  const map = paintTexture();
  const batches = new Map();   // cor -> vértices
  const value = (v, s) => (typeof v === 'function' ? v(s) : v);
  // faixa do trecho [from, to] (metros ao longo da pista) entre os deslocamentos laterais a e b
  function line(from, to, a, b, color = 0xf4f4f4, lift = 0.012) {
    let list = batches.get(color);
    if (!list) batches.set(color, list = { pos: [], uv: [] });
    // acompanha o relevo ponto a ponto, mesmo em pedaços menores que uma amostra
    const point = (s, lat) => {
      const p = at(s), d = s - Math.round(s / track.step) * track.step;
      const fx = Math.sin(p.heading), fz = Math.cos(p.heading);
      return [p.x + p.nx * lat + fx * d, p.y + p.slope * d + lift, p.z + p.nz * lat + fz * d];
    };
    for (let s = from; s < to - 1e-6;) {
      const e = Math.min(to, s + track.step);
      for (const [d, f] of [[s, a], [s, b], [e, a], [e, a], [s, b], [e, b]]) {
        const v = point(d, value(f, d));
        list.pos.push(...v);
        list.uv.push(v[0] / 2, -v[2] / 2);
      }
      s = e;
    }
  }
  // linha atravessada na pista
  const across = (s, width = 0.3, a = -w + 0.2, b = w - 0.2, color) => line(s - width / 2, s + width / 2, a, b, color, 0.016);

  // bordas
  line(0, L, -w + 0.2, -w + 0.42);
  line(0, L, w - 0.42, w - 0.2);
  // linha azul logo depois da branca, para as câmeras de limite de pista (nas curvas sem zebra)
  for (let s = 0; s < L; s += track.step) {
    const p = at(s);
    if (p.kerb || Math.abs(p.curv) < 1 / 160) continue;
    const out = p.curv > 0 ? 1 : -1;
    line(s, s + track.step, out * (w + 0.02), out * (w + 0.14), 0x8fd8ff, 0.006);
  }

  // grid: um colchete por carro, no mesmo lugar em que os adversários largam
  for (let pos = 0; pos < 22; pos++) {
    const s = -(9 + pos * 8) + 3, lat = pos % 2 ? 2.8 : -2.8;
    across(s, 0.2, lat - 1.35, lat + 1.35);
    line(s - 1.4, s, lat - 1.35, lat - 1.2);
    line(s - 1.4, s, lat + 1.2, lat + 1.35);
    across(s + 0.45, 0.12, lat - 0.5, lat + 0.5, 0xffd400);   // marca de parada do piloto
  }
  across(-4.6, 0.25);   // linha de largada (a de chegada é a quadriculada)

  // linhas do safety car, na altura da entrada e da saída dos boxes
  across(PIT.entry - 6, 0.35);
  across(PIT.exit + 6, 0.35);
  // entrada dos boxes: a linha que não pode ser cortada e as faixas inclinadas antes dela
  const mix = (from, to, a, b) => s => a + (b - a) * Math.max(0, Math.min(1, (s - from) / (to - from)));
  const edge = side * (w - 0.3), inner = side * (w - 2.6);
  for (const [from, to, a, b] of [[PIT.entry - 45, PIT.entry, edge, inner], [PIT.exit, PIT.exit + 70, inner, edge]]) {
    const path = mix(from, to, a, b);
    line(from, to, s => path(s) - 0.11, s => path(s) + 0.11);
    for (let s = from + 6; s < to - 3; s += 4) {
      const reach = Math.abs(edge - path(s));
      if (reach < 0.5) continue;
      line(s, s + 0.7, q => path(s) + side * reach * (q - s) / 3, q => path(s) + side * reach * (q - s) / 3 + side * 0.35);
    }
  }

  for (const [color, { pos, uv }] of batches) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.computeVertexNormals();
    const mesh = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ color, map, roughness: 0.6, side: THREE.DoubleSide,
      polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2 }));
    mesh.receiveShadow = true;
    mesh.userData.noDrape = mesh.userData.flat = true;
    scene.add(mesh);
  }
}
