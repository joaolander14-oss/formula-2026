// Direção de prova: avisos de limite de pista, punições e bandeiras. Sem three.js (testa no Node).

export const FLAGS = {
  green: { name: 'PISTA LIVRE', color: 0x19d65a },
  yellow: { name: 'AMARELA · PERIGO', color: 0xffd400 },
  white: { name: 'CARRO LENTO', color: 0xffffff },
  blue: { name: 'AZUL · DÊ PASSAGEM', color: 0x1f6bff },
  blackwhite: { name: 'PRETA E BRANCA · ÚLTIMO AVISO', color: 0xbbbbbb },
  slippery: { name: 'PISTA ESCORREGADIA', color: 0xff8a00 },
  chequered: { name: 'BANDEIRADA', color: 0xeeeeee },
};
export const LIMIT = 3;   // o terceiro aviso é o último: depois dele vem punição

export const createRules = () => ({
  warnings: 0, penalty: 0, speeding: 0, flag: null,
  time: 0, off: 0, on: 9, counted: false, green: 0, black: 0, ignored: 0, wasYellow: false, near: new Map(), debt: null,
});

// um aviso em qualquer sessão; passando do limite vira tempo somado, que só conta na corrida
export function strike(r, reason, race = true) {
  r.warnings++;
  if (r.warnings < LIMIT) return { text: `AVISO ${r.warnings}/${LIMIT} · ${reason}`, kind: 'warn', seconds: 4 };
  if (r.warnings === LIMIT) {
    r.black = 7;
    return { text: `BANDEIRA PRETA E BRANCA · ${reason} · ÚLTIMO AVISO`, kind: 'warn', seconds: 5 };
  }
  const penalty = r.warnings === LIMIT + 1 ? 5 : 10;
  if (!race) return { text: `AVISO EXTRA · ${reason} · NA CORRIDA SERIA +${penalty} s`, kind: 'warn', seconds: 5 };
  r.penalty += penalty;
  return { text: `+${penalty} s DE PUNIÇÃO · ${reason}`, kind: '', seconds: 5, penalty };
}

// velocidade nos boxes: a primeira vez é só aviso
export function speeding(r, race) {
  if (++r.speeding > 1 && !race) return { text: 'AVISO · MUITO RÁPIDO NOS BOXES · NA CORRIDA SERIA +5 s', kind: 'warn', seconds: 4 };
  if (r.speeding === 1) return { text: 'AVISO · MUITO RÁPIDO NOS BOXES', kind: 'warn', seconds: 4 };
  r.penalty += 5;
  return { text: '+5 s DE PUNIÇÃO · VELOCIDADE NOS BOXES', kind: '', seconds: 4, penalty: 5 };
}

// metros de "from" até "to" pela pista: positivo é à frente
const ahead = (from, to, length) => {
  const d = to - from;
  return d - Math.round(d / length) * length;
};

// ctx: { race, length, lap, car: {s, v, offTrack, inPit}, others: [{id, s, v, dist, pit, done}], dist, finishing, wet }
export function stepRules(r, ctx, dt) {
  const events = [], { car, race, length } = ctx;
  r.time += dt;
  r.black = Math.max(0, r.black - dt);
  r.green = Math.max(0, r.green - dt);

  // ---------- limite de pista: um aviso por saída ----------
  if (car.offTrack && !car.inPit) {
    r.off += dt;
    r.on = 0;
    if (!r.counted && r.off > 0.12 && car.v > 8) {
      r.counted = true;
      const voided = !race && ctx.lap > 0;   // no treino e na classificação a volta também não vale
      events.push(strike(r, voided ? 'LIMITE DE PISTA · VOLTA ANULADA' : 'LIMITE DE PISTA', race));
    }
  } else {
    r.off = 0;
    r.on += dt;
    if (r.on > 1) r.counted = false;   // só conta de novo depois de voltar de verdade
  }

  // ---------- carros em volta ----------
  let yellow = false, white = false, blue = false;
  const started = r.time > 12;   // na largada todo mundo está lento
  for (const o of ctx.others) {
    if (o.done || o.pit) { r.near.delete(o.id); continue; }
    const d = ahead(car.s, o.s, length);
    const stopped = started && o.v < 12, slow = started && !stopped && o.v < 28;
    if (stopped && d > -20 && d < 260) yellow = true;
    else if (slow && d > 0 && d < 180) white = true;
    if (d < -2 && d > -60 && !car.inPit) {
      if (race ? o.dist - ctx.dist > length * 0.8 : started && o.v > car.v + 18) blue = true;
    }
  }

  // ultrapassagem na amarela: devolva a posição, senão leva punição
  for (const o of ctx.others) {
    const d = ahead(car.s, o.s, length), before = r.near.get(o.id);
    r.near.set(o.id, d);
    if (!yellow || car.inPit || o.done || o.pit || o.v < 28 || before === undefined) continue;
    if (!r.debt && before > 0 && before < 25 && d <= 0 && d > -25) {
      r.debt = { id: o.id, left: 10 };
      events.push({ text: 'ULTRAPASSOU NA AMARELA · DEVOLVA A POSIÇÃO', kind: 'warn', seconds: 5 });
    }
  }
  if (r.debt) {
    const o = ctx.others.find(x => x.id === r.debt.id);
    r.debt.left -= dt;
    if (!o || o.done || o.pit) r.debt = null;
    else if (ahead(car.s, o.s, length) > 0) {
      r.debt = null;
      events.push({ text: 'POSIÇÃO DEVOLVIDA', kind: 'good', seconds: 2.5 });
    } else if (r.debt.left <= 0) {
      r.debt = null;
      if (race) {
        r.penalty += 5;
        events.push({ text: '+5 s DE PUNIÇÃO · ULTRAPASSAGEM NA AMARELA', kind: '', seconds: 5, penalty: 5 });
      } else events.push(strike(r, 'ULTRAPASSAGEM NA AMARELA', false));
    }
  }

  // azul ignorada por muito tempo também conta aviso
  r.ignored = blue ? r.ignored + dt : 0;
  if (r.ignored > 12) { r.ignored = 0; events.push(strike(r, 'IGNOROU A BANDEIRA AZUL', race)); }

  if (r.wasYellow && !yellow) r.green = 3;
  if (r.time === dt) r.green = 3;
  r.wasYellow = yellow;
  r.flag = ctx.finishing ? 'chequered' : yellow ? 'yellow' : white ? 'white' : blue ? 'blue' : r.black > 0 ? 'blackwhite'
    : ctx.wet && r.time < 8 ? 'slippery' : r.green > 0 ? 'green' : null;
  return events;
}
