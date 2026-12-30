// Desenho da banda de rodagem dos pneus de chuva (sem three.js).
// u dá a volta no pneu; v atravessa o perfil. Devolve a fundura do sulco, de 0 (borracha) a 1.
export const TREAD = { from: 0.25, to: 0.75 };

const line = (dist, half) => Math.max(0, Math.min(1, (half - Math.abs(dist)) / (half * 0.35)));
const wrap = x => x - Math.round(x);

export function treadGroove(kind, u, v) {
  if (v < TREAD.from || v > TREAD.to) return 0;
  const t = (v - 0.5) / (TREAD.to - 0.5), a = Math.abs(t);   // -1 a 1 entre os ombros
  if (kind === 'inter') {
    // muitos sulcos finos em "S", que saem do meio e varrem a água para os ombros
    const sweep = wrap(u * 48 - Math.pow(a, 1.5) * 2.4 + 0.3 * Math.sin(a * Math.PI * 1.7));
    const side = a > 0.14 && a < 0.96 ? line(sweep, 0.085) : 0;
    const middle = line(a - 0.09 - 0.018 * Math.sin(u * Math.PI * 96), 0.025);
    return Math.max(side, middle) * 0.7;
  }
  if (kind === 'wet') {
    // vários canais fundos cortando a banda em blocos pequenos
    const around = Math.max(line(a - 0.12, 0.042), line(a - 0.38, 0.042), line(a - 0.64, 0.038));
    const row = a < 0.12 ? 0 : a < 0.38 ? 1 : a < 0.64 ? 2 : 3;
    const across = line(wrap(u * 58 - a * 2.2 + row * 0.5), a > 0.12 ? 0.14 : 0.09);
    const sipe = a > 0.7 ? line(wrap(u * 116 - a * 4.5), 0.09) * 0.5 : 0;
    return Math.max(around, across, sipe);
  }
  return 0;   // pneu liso
}
