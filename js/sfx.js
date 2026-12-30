// Sons de eventos e de ambiente, todos sintetizados: equipes, modos de bateria, bandeiras, boxes, torcida...

// cada equipe tem o seu motor, o seu turbo, o seu motor elétrico, o seu câmbio e a sua vinheta de rádio
//   loop: decay/grit/low/high do ronco · idle: marcha lenta/sem acelerar · tune: afinação · cut: brilho do escapamento
export const TEAM_SOUNDS = {
  aurora:      { loop: [0.0016, 0.35, 620, 1750], idle: [0.0028, 0.12, 330, 900], tune: 1.00, cut: 1.00, sub: 1.0, turbo: 1800, whistle: 'sine', ers: 'triangle', ersPitch: 500, shift: 900, jingle: [523, 659, 784], wave: 'triangle' },
  vulcano:     { loop: [0.0021, 0.45, 520, 2100], idle: [0.0034, 0.20, 280, 1050], tune: 0.96, cut: 1.25, sub: 1.2, turbo: 1500, whistle: 'sine', ers: 'sawtooth', ersPitch: 420, shift: 760, jingle: [392, 494, 587, 784], wave: 'sawtooth' },
  prata:       { loop: [0.0011, 0.22, 860, 2500], idle: [0.0022, 0.08, 430, 1300], tune: 1.07, cut: 1.35, sub: 0.7, turbo: 2600, whistle: 'sine', ers: 'sine', ersPitch: 720, shift: 1300, jingle: [880, 1175, 1568], wave: 'sine' },
  touro:       { loop: [0.0024, 0.55, 440, 1500], idle: [0.0038, 0.28, 240, 760], tune: 0.93, cut: 0.90, sub: 1.4, turbo: 1350, whistle: 'triangle', ers: 'square', ersPitch: 360, shift: 620, jingle: [262, 392, 523, 392], wave: 'square' },
  verde:       { loop: [0.0014, 0.18, 700, 1400], idle: [0.0026, 0.06, 380, 720], tune: 1.02, cut: 0.80, sub: 1.1, turbo: 2100, whistle: 'sine', ers: 'triangle', ersPitch: 610, shift: 1050, jingle: [659, 784, 988, 1319], wave: 'triangle' },
  ipiranga:    { loop: [0.0018, 0.30, 740, 2000], idle: [0.0030, 0.16, 390, 1000], tune: 1.04, cut: 1.10, sub: 0.9, turbo: 2300, whistle: 'triangle', ers: 'triangle', ersPitch: 560, shift: 1150, jingle: [523, 784, 659, 1047], wave: 'triangle' },
  azul:        { loop: [0.0013, 0.40, 580, 2300], idle: [0.0025, 0.14, 310, 1150], tune: 1.05, cut: 1.20, sub: 0.8, turbo: 2450, whistle: 'sine', ers: 'sine', ersPitch: 660, shift: 1400, jingle: [698, 880, 1047], wave: 'sine' },
  noite:       { loop: [0.0027, 0.25, 390, 1250], idle: [0.0042, 0.10, 210, 640], tune: 0.90, cut: 0.70, sub: 1.5, turbo: 1150, whistle: 'sine', ers: 'sawtooth', ersPitch: 300, shift: 520, jingle: [220, 262, 330, 440], wave: 'sawtooth' },
  jaguatirica: { loop: [0.0022, 0.70, 500, 1650], idle: [0.0036, 0.35, 260, 820], tune: 0.95, cut: 1.05, sub: 1.3, turbo: 1650, whistle: 'triangle', ers: 'square', ersPitch: 450, shift: 700, jingle: [330, 330, 494, 659], wave: 'square' },
  glacial:     { loop: [0.0009, 0.14, 980, 2900], idle: [0.0019, 0.05, 500, 1500], tune: 1.10, cut: 1.45, sub: 0.6, turbo: 3000, whistle: 'sine', ers: 'sine', ersPitch: 850, shift: 1700, jingle: [1047, 1319, 1568, 2093], wave: 'sine' },
  carmim:      { loop: [0.0019, 0.50, 560, 1350], idle: [0.0032, 0.22, 300, 690], tune: 0.98, cut: 0.85, sub: 1.25, turbo: 1750, whistle: 'sine', ers: 'triangle', ersPitch: 390, shift: 830, jingle: [440, 554, 659, 554], wave: 'triangle' },
};

// o motor elétrico muda de voz em cada modo de bateria
export const MODE_VOICES = [
  { wave: 'sine', pitch: 0.7, vibrato: 3, depth: 18, level: 0.8 },      // recarga: zumbido grave que pulsa
  { wave: 'triangle', pitch: 1.0, vibrato: 0, depth: 0, level: 1 },     // equilibrado
  { wave: 'sawtooth', pitch: 1.35, vibrato: 9, depth: 12, level: 1.15 }, // ataque: rasgado
  { wave: 'square', pitch: 1.75, vibrato: 14, depth: 30, level: 1.05 },  // classificação: sirene
];

export function createSfx(ctx, out, noise) {
  const master = ctx.createGain();
  master.connect(out);
  let played = 0;

  const env = (t, length, volume, to = master) => {
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(volume, t + Math.min(0.012, length / 3));
    g.gain.exponentialRampToValueAtTime(0.0001, t + length);
    g.connect(to);
    return g;
  };
  // nota: pode deslizar até "to" e ter vibrato
  function note(freq, { at = 0, length = 0.12, type = 'sine', volume = 0.16, to = null, vibrato = 0, depth = 0 } = {}) {
    const t = ctx.currentTime + at, o = ctx.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(freq, t);
    if (to) o.frequency.exponentialRampToValueAtTime(to, t + length);
    if (vibrato) {
      const lfo = ctx.createOscillator(), amount = ctx.createGain();
      lfo.frequency.value = vibrato; amount.gain.value = depth;
      lfo.connect(amount).connect(o.frequency);
      lfo.start(t); lfo.stop(t + length);
    }
    o.connect(env(t, length, volume));
    o.start(t); o.stop(t + length + 0.02);
    played++;
  }
  // ruído filtrado: ar, batida, pistola de roda, torcida...
  function hiss(freq, { at = 0, length = 0.2, volume = 0.2, q = 1.2, type = 'bandpass', to = null } = {}) {
    const t = ctx.currentTime + at, s = ctx.createBufferSource(), f = ctx.createBiquadFilter();
    s.buffer = noise; s.loop = true;
    f.type = type; f.Q.value = q;
    f.frequency.setValueAtTime(freq, t);
    if (to) f.frequency.exponentialRampToValueAtTime(to, t + length);
    s.connect(f).connect(env(t, length, volume));
    s.start(t, (freq % 17) / 10); s.stop(t + length + 0.02);
    played++;
  }
  const tune = (notes, { step = 0.09, length = 0.11, type = 'triangle', volume = 0.14, at = 0 } = {}) =>
    notes.forEach((f, i) => note(f, { at: at + i * step, length, type, volume }));
  const radio = (at = 0) => { hiss(3200, { at, length: 0.07, volume: 0.12, q: 2 }); note(1750, { at: at + 0.07, length: 0.05, type: 'square', volume: 0.05 }); };

  const recipes = {
    // ---------- equipes ----------
    team(id) {
      const v = TEAM_SOUNDS[id] ?? TEAM_SOUNDS.aurora;
      radio();
      tune(v.jingle, { at: 0.14, type: v.wave, volume: v.wave === 'sine' || v.wave === 'triangle' ? 0.18 : 0.08 });
    },
    // ---------- bateria ----------
    mode0() { tune([880, 660, 440], { type: 'sine', volume: 0.2 }); hiss(1800, { length: 0.35, to: 300, volume: 0.12 }); },
    mode1() { tune([660, 660], { step: 0.11, length: 0.08, volume: 0.16 }); },
    mode2() { tune([440, 660, 990], { step: 0.06, type: 'sawtooth', volume: 0.09 }); hiss(500, { length: 0.25, to: 2600, volume: 0.14 }); },
    mode3() { tune([784, 988, 1175, 1568, 1976], { step: 0.05, type: 'square', volume: 0.07 }); note(300, { length: 0.5, to: 1800, type: 'sawtooth', volume: 0.06 }); },
    boostOn() { note(180, { length: 0.45, to: 1400, type: 'sawtooth', volume: 0.1 }); hiss(400, { length: 0.45, to: 4000, volume: 0.22 }); },
    boostOff() { note(900, { length: 0.3, to: 160, type: 'sawtooth', volume: 0.07 }); },
    overtakeOn() { tune([523, 784, 1047, 1568], { step: 0.07, type: 'square', volume: 0.08 }); note(200, { at: 0.2, length: 0.8, to: 2200, type: 'sawtooth', volume: 0.08, vibrato: 18, depth: 40 }); hiss(800, { at: 0.2, length: 0.7, to: 5000, volume: 0.18 }); },
    overtakeOff() { tune([988, 659], { step: 0.1, type: 'square', volume: 0.06 }); },
    overtakeReady() { tune([1319, 1760], { step: 0.07, length: 0.09, type: 'sine', volume: 0.14 }); },
    harvestOn() { note(260, { length: 0.22, to: 620, volume: 0.1, vibrato: 22, depth: 20 }); },
    batteryLow() { for (let i = 0; i < 3; i++) note(1400, { at: i * 0.14, length: 0.07, type: 'square', volume: 0.09 }); },
    batteryEmpty() { note(700, { length: 0.9, to: 55, type: 'sawtooth', volume: 0.14 }); tune([300, 220], { at: 0.5, step: 0.2, length: 0.18, type: 'square', volume: 0.08 }); },
    batteryFull() { tune([1047, 1319, 1568, 2093], { step: 0.05, length: 0.3, type: 'sine', volume: 0.1 }); },
    // ---------- bandeiras e direção de prova ----------
    green() { tune([784, 1175], { step: 0.14, length: 0.22, type: 'sine', volume: 0.2 }); },
    yellow() { for (let i = 0; i < 2; i++) { note(880, { at: i * 0.36, length: 0.16, type: 'square', volume: 0.1 }); note(622, { at: i * 0.36 + 0.18, length: 0.16, type: 'square', volume: 0.1 }); } },
    white() { tune([523, 523], { step: 0.25, length: 0.2, volume: 0.15 }); },
    blue() { tune([988, 1319, 988, 1319], { step: 0.1, length: 0.09, type: 'sine', volume: 0.18 }); },
    blackwhite() { tune([330, 247, 330, 247], { step: 0.17, length: 0.15, type: 'sawtooth', volume: 0.09 }); },
    slippery() { note(1200, { length: 0.6, to: 500, volume: 0.12, vibrato: 12, depth: 90 }); },
    chequered() { tune([523, 659, 784, 1047, 784, 1047, 1319], { step: 0.14, length: 0.24, type: 'triangle', volume: 0.18 }); recipes.cheer(1); hiss(350, { at: 0.3, length: 1.2, volume: 0.1 }); },
    warning() { radio(); tune([740, 740], { at: 0.14, step: 0.16, length: 0.12, type: 'square', volume: 0.09 }); },
    penalty() { note(150, { length: 0.7, type: 'sawtooth', volume: 0.16 }); note(156, { length: 0.7, type: 'square', volume: 0.08 }); },
    // ---------- carro ----------
    crash(force = 0.5) { hiss(130, { length: 0.45, volume: 0.3 + 0.6 * force, type: 'lowpass' }); hiss(2600, { at: 0.02, length: 0.18 + force * 0.2, volume: 0.15 + 0.2 * force, q: 0.6 }); note(95, { length: 0.3, to: 45, type: 'triangle', volume: 0.3 }); },
    debris() { for (let i = 0; i < 9; i++) hiss(900 + (i * 733) % 3400, { at: i * 0.055 + (i % 3) * 0.02, length: 0.05, volume: 0.22, q: 6 }); },
    puncture() { hiss(1800, { length: 0.08, volume: 0.9, q: 0.5 }); hiss(5000, { at: 0.08, length: 0.9, volume: 0.2, type: 'highpass', to: 1500 }); for (let i = 0; i < 7; i++) hiss(180, { at: 0.2 + i * 0.13, length: 0.08, volume: 0.35, type: 'lowpass' }); },
    brakeSqueal() { note(3100, { length: 0.28, to: 2700, volume: 0.035, vibrato: 30, depth: 60 }); },
    // ---------- boxes ----------
    pitIn() { radio(); tune([587, 784, 587], { at: 0.14, step: 0.12, volume: 0.15 }); },
    wheelGun() { for (let k = 0; k < 9; k++) { note(170 + k * 6, { at: k * 0.024, length: 0.022, type: 'square', volume: 0.12 }); hiss(2400, { at: k * 0.024, length: 0.02, volume: 0.25 }); } },
    jack() { note(120, { length: 0.2, to: 70, type: 'triangle', volume: 0.3 }); hiss(900, { length: 0.18, volume: 0.2 }); },
    pitStop(seconds = 2.5) {
      recipes.jack();
      for (const [at, k] of [[0.12, 0], [0.2, 1], [seconds * 0.62, 2], [seconds * 0.7, 3]]) {
        for (let i = 0; i < 9; i++) { note(150 + k * 25 + i * 6, { at: at + i * 0.024, length: 0.022, type: 'square', volume: 0.1 }); hiss(2000 + k * 300, { at: at + i * 0.024, length: 0.02, volume: 0.2 }); }
      }
      hiss(600, { at: Math.max(0, seconds - 0.25), length: 0.2, volume: 0.3 });
    },
    pitOut() { radio(); tune([784, 1047, 1319], { at: 0.14, step: 0.08, volume: 0.17 }); },
    // ---------- tempos e posições ----------
    sector() { note(1175, { length: 0.1, volume: 0.1 }); },
    sectorBest() { tune([1175, 1760], { step: 0.07, type: 'sine', volume: 0.14 }); },
    lap() { tune([784, 988], { step: 0.1, volume: 0.13 }); },
    bestLap() { tune([784, 988, 1175, 1568], { step: 0.08, length: 0.2, type: 'triangle', volume: 0.17 }); recipes.cheer(0.6); },
    gainPlace() { note(600, { length: 0.14, to: 1200, volume: 0.13, type: 'triangle' }); },
    losePlace() { note(700, { length: 0.18, to: 320, volume: 0.11, type: 'triangle' }); },
    // ---------- ambiente ----------
    cheer(strength = 0.7) { hiss(900, { length: 1.8, volume: 0.16 * strength, q: 0.8, to: 1300 }); hiss(1900, { at: 0.15, length: 1.3, volume: 0.09 * strength, q: 1.5 }); },
    airHorn() { for (const [f, at] of [[370, 0], [466, 0], [370, 0.45], [466, 0.45]]) note(f, { at, length: 0.34, type: 'sawtooth', volume: 0.03 }); },
    thunder() { hiss(160, { length: 2.6, volume: 0.55, type: 'lowpass', to: 45 }); hiss(700, { length: 0.3, volume: 0.25, to: 200 }); },
    bird(n = 0) { const base = [3100, 2500, 3600][n % 3]; for (let i = 0; i < 3 + (n % 2); i++) note(base, { at: i * 0.11, length: 0.08, to: base * 1.3, volume: 0.025 }); },
    wave() { hiss(500, { length: 2.8, volume: 0.09, q: 0.5, to: 180 }); },
    cityHorn(n = 0) { note(n % 2 ? 420 : 350, { length: 0.4, type: 'square', volume: 0.018 }); },
    gull() { for (let i = 0; i < 2; i++) note(1500, { at: i * 0.3, length: 0.22, to: 900, type: 'sawtooth', volume: 0.02, vibrato: 20, depth: 60 }); },
    // ---------- menu ----------
    click() { note(900, { length: 0.04, type: 'square', volume: 0.05 }); },
    start() { tune([392, 523, 659, 784], { step: 0.08, volume: 0.15 }); },
    lightsOut() { hiss(500, { length: 0.7, to: 3000, volume: 0.2 }); recipes.cheer(1); },
  };

  const last = new Map();
  // toca um som pelo nome; "gap" evita repetir o mesmo em seguida
  function play(name, arg, gap = 0.08) {
    const now = ctx.currentTime;
    if (now - (last.get(name) ?? -9) < gap) return false;
    last.set(name, now);
    recipes[name](arg);
    return true;
  }

  // compara o estado do jogo com o do quadro anterior e toca o que mudou
  let before = null, clock = 0, next = { horn: 9, bird: 4, wave: 1, city: 6, thunder: 12, squeal: 0 }, n = 0;
  function watch(s, dt) {
    if (!s) { before = null; return; }
    clock += dt;
    const b = before;
    before = { ...s };
    if (!b) return;
    n++;
    if (s.mode !== b.mode) play(`mode${s.mode}`);
    if (s.boosting !== b.boosting) play(s.boosting ? 'boostOn' : 'boostOff', undefined, 0.4);
    if (s.overtake && !b.overtake) play('overtakeOn');
    if (!s.overtake && b.overtake) play('overtakeOff');
    if (s.overtakeReady && !b.overtakeReady) play('overtakeReady', undefined, 1);
    if (s.harvesting && !b.harvesting) play('harvestOn', undefined, 1.5);
    if (s.battery < 0.2 && b.battery >= 0.2) play('batteryLow', undefined, 3);
    if (s.battery < 0.01 && b.battery >= 0.01) play('batteryEmpty', undefined, 3);
    if (s.battery > 0.995 && b.battery <= 0.995) play('batteryFull', undefined, 5);
    if (s.flag !== b.flag && s.flag) play(s.flag);
    if (s.penalty > b.penalty) play('penalty');
    else if (s.warnings > b.warnings) play('warning');
    if (s.flats > b.flats) play('puncture');
    if (s.broken > b.broken) play('debris');
    if (s.inPit && !b.inPit) play('pitIn');
    if (!s.inPit && b.inPit) play('pitOut');
    if (s.lap > b.lap && b.lap > 0) play(s.best !== b.best ? 'bestLap' : 'lap');
    else if (s.sector > b.sector) play(s.sectorBest ? 'sectorBest' : 'sector');
    if (s.position && b.position && s.position !== b.position && s.racing) play(s.position < b.position ? 'gainPlace' : 'losePlace', undefined, 0.6);
    if (s.racing && !b.racing) play('lightsOut');
    if (s.brake > 0.85 && s.v > 55 && clock > next.squeal) { play('brakeSqueal'); next.squeal = clock + 0.9; }

    // ambiente de cada lugar
    const due = (key, every, spread) => {
      if (clock < next[key]) return false;
      next[key] = clock + every + ((n * 7919) % 100) / 100 * spread;
      return true;
    };
    if (s.stands && due('horn', 11, 14)) { play('airHorn'); play('cheer', 0.5); }
    if (s.birds && !s.rain && due('bird', 3, 6)) play('bird', n);
    if (s.sea && due('wave', 3.2, 2)) { play('wave'); if (n % 4 === 0) play('gull'); }
    if (s.city && due('city', 6, 12)) play('cityHorn', n);
    if (s.rain > 0.5 && due('thunder', 18, 25)) play('thunder');
  }

  return { play, watch, names: Object.keys(recipes), recipes, get played() { return played; }, volume: v => master.gain.setTargetAtTime(v, ctx.currentTime, 0.05) };
}

// ---------- o que soa sem parar: torcida e os motores dos carros em volta ----------
export function createField(ctx, out, noise, engineFor) {
  const bus = ctx.createGain();
  bus.gain.value = 0;
  bus.connect(out);
  const crowd = ctx.createGain(), crowdFilter = ctx.createBiquadFilter();
  crowd.gain.value = 0;
  crowdFilter.type = 'bandpass'; crowdFilter.frequency.value = 800; crowdFilter.Q.value = 0.7;
  const source = ctx.createBufferSource();
  source.buffer = noise; source.loop = true;
  source.connect(crowdFilter).connect(crowd).connect(bus);
  source.start();

  // quatro vozes para os carros mais próximos, cada uma com o motor da sua equipe
  const voices = Array.from({ length: 4 }, () => {
    const gain = ctx.createGain(), pan = ctx.createStereoPanner(), tone = ctx.createBiquadFilter();
    gain.gain.value = 0;
    tone.type = 'lowpass'; tone.frequency.value = 3000;
    tone.connect(gain).connect(pan).connect(bus);
    return { gain, pan, tone, source: null, team: null };
  });
  const set = (param, value, time = 0.05) => param.setTargetAtTime(value, ctx.currentTime, time);

  return {
    voices,
    // cars: [{ team, dist, side (-1..1), closing (m/s), rpm }] já em ordem de distância
    update(cars, crowdLevel) {
      set(crowd.gain, crowdLevel * 0.22, 0.4);
      voices.forEach((voice, i) => {
        const c = cars[i];
        if (!c) return set(voice.gain.gain, 0, 0.2);
        if (voice.team !== c.team) {
          voice.source?.stop();
          voice.team = c.team;
          voice.source = ctx.createBufferSource();
          voice.source.buffer = engineFor(c.team);
          voice.source.loop = true;
          voice.source.connect(voice.tone);
          voice.source.start();
        }
        const tune = TEAM_SOUNDS[c.team]?.tune ?? 1;
        set(voice.source.playbackRate, c.rpm / 9000 * tune * (1 + Math.max(-60, Math.min(60, c.closing)) / 340), 0.04);   // efeito Doppler
        set(voice.gain.gain, 0.5 / (1 + (c.dist / 11) ** 2));
        set(voice.pan.pan, Math.max(-1, Math.min(1, c.side)));
        set(voice.tone.frequency, 600 + 6000 / (1 + c.dist / 20), 0.1);
      });
    },
    volume: v => set(bus.gain, v, 0.08),
  };
}
