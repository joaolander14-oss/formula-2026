// Estado do asfalto: cada carro que passa gasta um pouco da aderência onde os pneus tocam e deixa
// borracha marcada ali (sem three.js, para rodar também no Node).
const ROW = 2, COL = 0.5;          // metros por célula, ao longo e de lado
const TYRES = [-0.8, 0.8];         // distância dos pneus ao meio do carro
export const GRIP_LOSS = 0.18;     // aderência perdida numa zona totalmente marcada

export function createSurface(track) {
  const rows = Math.round(track.length / ROW), cols = Math.ceil(track.width / COL);
  const wear = new Float32Array(rows * cols);
  const row = s => ((Math.floor(s / track.length * rows) % rows) + rows) % rows;
  const col = lateral => Math.floor((lateral + track.width / 2) / track.width * cols);
  const surface = {
    rows, cols, wear, dirty: true,
    clear() { wear.fill(0); this.dirty = true; },
    // strength: quanto uma passada marca (0..1); distance: metros andados neste passo
    mark(s, lateral, strength, distance) {
      if (!(distance > 0)) return;
      const r = row(s), amount = strength * Math.min(1, distance / ROW);
      for (const t of TYRES) {
        const c = col(lateral + t);
        if (c < 0 || c >= cols) continue;
        const i = r * cols + c;
        wear[i] = Math.min(1, wear[i] + amount);
      }
      this.dirty = true;
    },
    // marcas gastas sob os dois pneus, de 0 a 1
    worn(s, lateral) {
      const r = row(s);
      let sum = 0;
      for (const t of TYRES) {
        const c = col(lateral + t);
        if (c >= 0 && c < cols) sum += wear[r * cols + c];
      }
      return sum / TYRES.length;
    },
    grip(s, lateral) { return 1 - GRIP_LOSS * this.worn(s, lateral); },
  };
  return surface;
}
