// Som sintetizado (Web Audio), sem arquivos: V6 turbo híbrido, turbo, motor elétrico, pneus, vento.

const BASE_RPM = 9000;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

// Laço sem emenda com as explosões de um V6 quatro tempos girando a BASE_RPM.
function engineLoop(ctx, { decay, grit, low, high }) {
  const rate = ctx.sampleRate, cycles = 40, cycle = 120 / BASE_RPM;   // 2 voltas por ciclo
  const buffer = ctx.createBuffer(1, Math.round(rate * cycle * cycles), rate);
  const data = buffer.getChannelData(0), N = data.length;
  let seed = 11;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const cylinder = [1, 0.82, 0.94, 0.78, 0.9, 0.86];   // cilindros desiguais dão o "ronco"
  for (let k = 0; k < cycles * 6; k++) {
    const start = Math.round((k / 6 + (rnd() - 0.5) * 0.008) * cycle * rate);
    const amp = cylinder[k % 6] * (0.9 + rnd() * 0.2);
    const len = Math.round(decay * 5 * rate);
    for (let i = 0; i < len; i++) {
      const t = i / rate, env = Math.exp(-t / decay) * Math.min(1, i / 12);
      const body = Math.sin(2 * Math.PI * low * t) + 0.55 * Math.sin(2 * Math.PI * high * t);
      data[((start + i) % N + N) % N] += amp * env * (body + grit * (rnd() * 2 - 1));
    }
  }
  let mean = 0, peak = 0;
  for (const v of data) mean += v / N;
  for (let i = 0; i < N; i++) { data[i] -= mean; peak = Math.max(peak, Math.abs(data[i])); }
  for (let i = 0; i < N; i++) data[i] *= 0.9 / peak;
  return buffer;
}

function noiseBuffer(ctx) {
  const buffer = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
  return buffer;
}

export function createAudio(ctx) {
  const master = ctx.createGain();
  const comp = ctx.createDynamicsCompressor();
  comp.threshold.value = -14;
  comp.ratio.value = 6;
  master.connect(comp).connect(ctx.destination);
  master.gain.value = 0;

  const gain = (to = master, value = 0) => {
    const g = ctx.createGain();
    g.gain.value = value;
    g.connect(to);
    return g;
  };
  const filter = (type, freq, q, to) => {
    const f = ctx.createBiquadFilter();
    f.type = type; f.frequency.value = freq; f.Q.value = q;
    f.connect(to);
    return f;
  };
  const loop = (buffer, to) => {
    const s = ctx.createBufferSource();
    s.buffer = buffer; s.loop = true;
    s.connect(to); s.start();
    return s;
  };
  const osc = (type, to) => {
    const o = ctx.createOscillator();
    o.type = type; o.connect(to); o.start();
    return o;
  };

  // motor: escapamento com leve saturação, camada "acelerando" e "desacelerando"
  const engine = gain(master, 1);
  const tone = filter('lowpass', 3000, 0.8, engine);
  const shaper = ctx.createWaveShaper();
  shaper.curve = Float32Array.from({ length: 512 }, (_, i) => Math.tanh((i / 255.5 - 1) * 2.2));
  shaper.connect(tone);
  const onGain = gain(shaper), offGain = gain(shaper);
  const onLoop = loop(engineLoop(ctx, { decay: 0.0016, grit: 0.35, low: 620, high: 1750 }), onGain);
  const offLoop = loop(engineLoop(ctx, { decay: 0.0028, grit: 0.12, low: 330, high: 900 }), offGain);
  const subGain = gain(engine), sub = osc('sawtooth', filter('lowpass', 260, 0.7, subGain));

  const noise = noiseBuffer(ctx);
  const turboGain = gain(), turbo = osc('sine', turboGain);
  const ersGain = gain(), ers = osc('triangle', ersGain);
  const windGain = gain(), wind = filter('bandpass', 700, 0.6, windGain);
  loop(noise, wind);
  const squealGain = gain();
  loop(noise, filter('bandpass', 1150, 9, squealGain));
  const rumbleGain = gain();
  loop(noise, filter('lowpass', 220, 1, rumbleGain));
  const kerbGain = gain(), kerbAm = gain(kerbGain, 0.5), kerbLfo = osc('square', kerbAm.gain);
  loop(noise, filter('lowpass', 500, 2, kerbAm));

  const rainGain = gain();
  loop(noise, filter('highpass', 2600, 0.5, rainGain));

  const set = (param, value, time = 0.03) => param.setTargetAtTime(value, ctx.currentTime, time);

  // som curto: tom (freq) ou ruído filtrado
  function blip({ freq, type = 'sine', noisy = false, volume = 0.3, length = 0.12, delay = 0 }) {
    const t = ctx.currentTime + delay;
    const g = gain();
    g.gain.setValueAtTime(volume, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + length);
    let source;
    if (noisy) {
      source = ctx.createBufferSource();
      source.buffer = noise;
      source.connect(filter('bandpass', freq, 1.2, g));
      source.start(t, Math.random());
    } else {
      source = ctx.createOscillator();
      source.type = type; source.frequency.value = freq;
      source.connect(g); source.start(t);
    }
    source.stop(t + length);
  }

  let gear = 1, throttleBefore = 0, aeroBefore = false, speedBefore = 0, boostLevel = 0;

  // s: { rpm, throttle, v, gear, electric, harvesting, sliding, offTrack, kerb, aeroX }
  function update(s, dt) {
    const rate = s.rpm / BASE_RPM;
    set(onLoop.playbackRate, rate, 0.02);
    set(offLoop.playbackRate, rate, 0.02);
    set(sub.frequency, s.rpm / 40, 0.02);
    set(onGain.gain, 0.12 + 0.55 * s.throttle);
    set(offGain.gain, 0.34 * (1 - s.throttle));
    set(subGain.gain, 0.08 + 0.1 * s.throttle);
    set(tone.frequency, 900 + s.rpm * 0.25 + s.throttle * 2800);

    // turbo enche e esvazia devagar
    boostLevel += (s.throttle * clamp((s.rpm - 4500) / 6000, 0, 1) - boostLevel) * Math.min(1, dt * 3);
    set(turbo.frequency, 1800 + boostLevel * 4200, 0.08);
    set(turboGain.gain, boostLevel * 0.025, 0.08);
    set(ers.frequency, 500 + s.v * 26 + (s.harvesting ? 0 : 350));
    set(ersGain.gain, s.electric > 0 ? 0.03 * s.electric : s.harvesting ? 0.022 : 0, 0.06);

    set(windGain.gain, clamp((s.v / 95) ** 2, 0, 1) * 0.3, 0.1);
    set(wind.frequency, 350 + s.v * 9, 0.1);
    set(squealGain.gain, s.sliding && !s.offTrack ? 0.35 : 0);
    set(rumbleGain.gain, s.offTrack ? clamp(s.v / 30, 0, 1) * 0.9 : 0);
    set(kerbGain.gain, s.kerb * 0.9, 0.01);
    set(rainGain.gain, (s.rain ?? 0) * 0.16, 0.2);
    set(kerbLfo.frequency, clamp(s.v / 1.6, 8, 60));

    // troca de marcha: corte de ignição e estalo
    if (s.gear !== gear && s.v > 5) {
      const t = ctx.currentTime;
      engine.gain.cancelScheduledValues(t);
      engine.gain.setValueAtTime(0.25, t);
      engine.gain.setTargetAtTime(1, t + 0.04, 0.02);
      blip({ freq: s.gear > gear ? 900 : 1500, noisy: true, volume: s.gear > gear ? 0.25 : 0.4, length: 0.09, delay: 0.02 });
    }
    gear = s.gear;
    // tirando o pé em alta rotação: válvula do turbo e pipocos
    if (throttleBefore > 0.6 && s.throttle < 0.2 && s.rpm > 8000) {
      blip({ freq: 3200, noisy: true, volume: 0.18, length: 0.25 });
      for (const delay of [0.08, 0.17, 0.29]) blip({ freq: 450, noisy: true, volume: 0.4, length: 0.05, delay });
    }
    throttleBefore = s.throttle;
    if (s.aeroX !== aeroBefore) blip({ freq: 2400, noisy: true, volume: 0.25, length: 0.08 });
    aeroBefore = s.aeroX;
    // batida no muro: perda brusca de velocidade
    if (speedBefore - s.v > Math.max(3, dt * 90)) blip({ freq: 140, noisy: true, volume: 1, length: 0.3 });
    speedBefore = s.v;
  }

  return {
    update,
    blip,
    volume: v => set(master.gain, v, 0.08),
  };
}
