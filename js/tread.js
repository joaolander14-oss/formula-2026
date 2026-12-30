// Desenho da banda de rodagem dos pneus de chuva (sem three.js).
// u dá a volta no pneu; v atravessa o perfil. Devolve a fundura do sulco, de 0 (borracha) a 1.
export const TREAD = { from: 0.25, to: 0.75 };

const line = (dist, half) => Math.max(0, Math.min(1, (half - Math.abs(dist)) / (half * 0.35)));
const wrap = x => x - Math.round(x);

export function treadGroove(kind, u, v) {
  if (v < TREAD.from || v > TREAD.to) return 0;
  const t = (v - 0.5) / (TREAD.to - 0.5), a = Math.abs(t);   // -1 a 1 entre os ombros
  if (kind === 'inter') {
    // sulcos finos em "S", que saem do meio e varrem a água para os ombros
    const sweep = wrap(u * 24 - Math.pow(a, 1.5) * 1.5 + 0.22 * Math.sin(a * Math.PI * 1.7));
    const side = a > 0.2 && a < 0.96 ? line(sweep, 0.1) : 0;
    const middle = line(a - 0.14 - 0.035 * Math.sin(u * Math.PI * 48), 0.045);
    return Math.max(side, middle) * 0.7;
  }
  if (kind === 'wet') {
    // canais largos e fundos cortando a banda em blocos
    const around = Math.max(line(a - 0.17, 0.07), line(a - 0.56, 0.065));
    const across = line(wrap(u * 30 - a * 1.2 + (a > 0.56 ? 0.5 : 0)), a > 0.17 ? 0.17 : 0.1);
    const sipe = a > 0.66 ? line(wrap(u * 60 - a * 2.4), 0.07) * 0.5 : 0;
    return Math.max(around, across, sipe);
  }
  return 0;   // pneu liso
}
