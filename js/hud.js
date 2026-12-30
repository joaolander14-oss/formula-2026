// HUD de corrida: torre, tempos com delta e setores, conta-giros, diagrama do carro e avisos.
import { CAR } from './config.js';
import { formatTime } from './physics.js';
import { TYRES, glowColor, INFO, WHEELS, MATERIALS } from './thermal.js';

// peças mostradas no quadro ao lado do carro (os pneus já estão no desenho)
const PANEL = [
  ...WHEELS.map(w => ['disc' + w, 'Freio ' + w]),
  ['engine', 'Motor'], ['exhaust', 'Escape'], ['sideL', 'Radiador E'], ['sideR', 'Radiador D'],
  ['wingF', 'Asa diant.'], ['wingR', 'Asa tras.'], ['nose', 'Bico'], ['floor', 'Assoalho'], ['halo', 'Halo'],
];

const $ = id => document.getElementById(id);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const STEP = 10;   // metros entre as marcas do delta

export function createHud() {
  const leds = [...$('leds').children];
  let trace = [], bestTrace = null, bestTraceTime = Infinity, lap = 0, clock = null;
  let bestSectors = [Infinity, Infinity, Infinity], marks = ['', '', ''], seen = 0;
  let known = new Set(), banner = null, valid = true;

  const fit = () => $('hud').style.setProperty('--k', clamp(Math.min(innerWidth / 1280, innerHeight / 800), 0.55, 1.3).toFixed(3));
  addEventListener('resize', fit);
  fit();

  function say(text, kind = '', seconds = 3) {
    const box = $('banner');
    box.textContent = text;
    box.className = 'glass ' + kind;
    box.hidden = false;
    banner = performance.now() + seconds * 1000;
  }

  function sectors(timer) {
    // um setor acabou de fechar (o terceiro fecha junto com a volta)
    if (timer.sectors.length && timer.sector > seen) {
      for (let i = seen; i < timer.sector; i++) judge(i, timer.sectors[i], timer.valid);
      seen = timer.sector;
    }
    if (timer.lap !== lap) {
      if (lap > 0 && timer.last !== null) {
        judge(2, timer.sectors[2], valid);
        const good = timer.message === 'volta';
        if (good && timer.last < bestTraceTime) { bestTraceTime = timer.last; bestTrace = trace; }
        if (good && timer.last === timer.best) say(`MELHOR VOLTA  ${formatTime(timer.last)}`, 'good', 4);
      }
      lap = timer.lap;
      trace = [];
      seen = 0;
      setTimeout(() => { if (seen === 0) marks = ['', '', '']; }, 3000);
    }
    [...$('secbars').children].forEach((el, i) => { el.className = marks[i]; });
  }

  function judge(i, time, ok) {
    if (!(time > 0)) return;
    marks[i] = !ok ? 'bad' : time <= bestSectors[i] ? 'best' : 'slow';
    if (ok) bestSectors[i] = Math.min(bestSectors[i], time);
  }

  function delta(car, timer) {
    const el = $('delta');
    if (!timer.lap) { el.textContent = ''; return; }
    const i = Math.floor(car.s / STEP);
    if (i >= 0 && trace[i] === undefined && (i < 5 || timer.time > 3)) trace[i] = timer.time;
    const ref = bestTrace?.[i];
    if (ref === undefined || timer.time < 1) { el.textContent = ''; return; }
    const d = timer.time - ref;
    el.textContent = `${d < 0 ? '−' : '+'}${Math.abs(d).toFixed(2)}`;
    el.className = d < 0 ? 'fast' : 'slow';
  }

  function dash(car, input) {
    const rev = clamp((car.rpm - 6000) / 6000, 0, 1);
    $('rpm').setAttribute('stroke-dasharray', `${(car.v < 0.5 ? 0 : rev * 100).toFixed(1)} 100`);
    $('rpm').classList.toggle('high', rev > 0.85);
    const lit = car.v < 0.5 ? 0 : Math.round(clamp((rev - 0.4) / 0.55, 0, 1) * leds.length);
    leds.forEach((l, i) => l.classList.toggle('on', i < lit));
    $('speed').textContent = Math.round(car.v * 3.6);
    $('gear').textContent = car.v < 0.5 && !car.manual ? 'N' : car.gear;
    $('gear').classList.toggle('shift', !!car.manual && rev > 0.92);
    // as barras mostram o pé, mesmo quando derrapando o carro aproveita menos
    $('thr').style.height = `${(car.pedals?.throttle ?? input?.throttle ?? 0) * 100}%`;
    $('brk').style.height = `${(car.pedals?.brake ?? input?.brake ?? 0) * 100}%`;
    const pct = car.battery / CAR.battery * 100;
    $('batt').style.height = `${pct}%`;
    $('battpct').textContent = `${Math.round(pct)}%`;
    $('dash').classList.toggle('boosting', car.boosting);
    $('dash').classList.toggle('harvesting', car.harvesting);
  }

  const paintPart = (id, fill, stroke = 'rgba(255,255,255,.35)') => {
    const el = $(id);
    el.style.fill = fill;
    el.style.stroke = stroke;
  };
  const rgb = c => `rgb(${c.map(x => Math.round(255 * Math.min(1, Math.sqrt(x)))).join(',')})`;

  function diagram(car, thermal) {
    if (!thermal) return;
    const d = car.damage, t = thermal.temps, scale = (TYRES[car.tyre.compound] ?? TYRES.medium).cores;
    const health = id => (d ? d.hp[id] : 1);
    const shade = h => (h >= 1 ? '#3b4258' : h > 0 ? '#c98a00' : '#b3130d');
    for (const id of ['wingF', 'wingR', 'sideL', 'sideR', 'engine']) paintPart('m-' + id, shade(health(id)));
    paintPart('m-nose', '#2b3145');
    for (const w of WHEELS) {
      const temp = t['tyre' + w], flat = d?.tyre[w], gone = d?.wheel[w];
      const fill = gone ? 'none' : flat ? '#111' : temp < 80 ? '#2f6fd0' : temp < scale[0] ? '#1f9d5c' : rgb(glowColor(temp, 'borracha', scale));
      paintPart('m-tyre' + w, fill, gone || flat ? '#ff3030' : 'rgba(255,255,255,.55)');
      const hot = glowColor(t['disc' + w], INFO['disc' + w].material);
      paintPart('m-disc' + w, d?.brake[w] ? '#b3130d' : hot[0] > 0.02 ? rgb(hot) : '#596079');
      $('m-temp' + w).textContent = gone ? 'SEM RODA' : flat ? 'FURADO' : `${Math.round(temp)}°`;
    }
  }

  const panel = PANEL.map(([id, name]) => {
    const row = document.createElement('div');
    row.innerHTML = `<span>${name}</span><u><i></i></u><b></b>`;
    $('parts').append(row);
    return { id, row, bar: row.querySelector('i'), text: row.querySelector('b'), limit: MATERIALS[INFO[id].material].limit };
  });

  // cada peça: temperatura e o quanto falta para o material dela derreter
  function parts(thermal) {
    if (!thermal) return;
    for (const p of panel) {
      const temp = thermal.temps[p.id], used = clamp(temp / p.limit, 0, 1);
      p.bar.style.width = `${used * 100}%`;
      p.text.textContent = `${Math.round(temp)}°`;
      p.row.className = used > 0.8 ? 'hot' : used > 0.6 ? 'warm' : '';
    }
  }

  function news(lost, timer) {
    for (const name of lost) if (!known.has(name)) say(`${name.toUpperCase()} QUEBRADO`.replace(/(ASA|RODA) (.*) QUEBRADO/, '$1 $2 QUEBRADA'), '', 4);
    known = new Set(lost);
    if (valid && !timer.valid) say('LIMITE DE PISTA · VOLTA ANULADA', 'warn');
    valid = timer.valid;
    if (banner && performance.now() > banner) { $('banner').hidden = true; banner = null; }
  }

  return {
    say,
    update({ car, timer, input, thermal, lost }) {
      // corrida nova: esquece o que era da volta anterior
      if (clock !== timer) { clock = timer; lap = 0; trace = []; seen = 0; marks = ['', '', '']; valid = true; known = new Set(); $('banner').hidden = true; }
      news(lost, timer);
      // aviso antes de estourar
      const hot = thermal && WHEELS.find(w => thermal.over[w] > 0.4 && !car.damage?.tyre[w]);
      if (hot && !banner) say(`PNEU ${hot} SUPERAQUECENDO · ALIVIE`, 'warn', 1.2);
      sectors(timer);
      delta(car, timer);
      dash(car, input);
      diagram(car, thermal);
      parts(thermal);
      $('lap').textContent = timer.lap || '-';
      $('time').textContent = formatTime(timer.lap ? timer.time : null);
      $('time').className = timer.valid ? '' : 'bad';
      $('last').textContent = formatTime(timer.last);
      $('best').textContent = formatTime(timer.best);
    },
    // em telas baixas mostra os primeiros e os que estão à sua volta
    tower(head, rows) {
      const me = rows.findIndex(r => r.me);
      const k = parseFloat($('hud').style.getPropertyValue('--k')) || 1;
      const room = clamp(Math.floor((innerHeight / k - 340) / 20), 8, rows.length);
      let shown = rows.map((_, i) => i);
      if (rows.length > room) {
        const around = room - 3, start = clamp((me < 0 ? 3 : me) - Math.floor(around / 2), 3, rows.length - around);
        shown = [0, 1, 2, ...Array.from({ length: around }, (_, i) => start + i)];
      }
      $('towerhead').textContent = head;
      $('towerrows').innerHTML = shown.map((i, n) => {
        const r = rows[i];
        return `<div class="row${r.me ? ' me' : ''}${n && i !== shown[n - 1] + 1 ? ' cut' : ''}"><b>${i + 1}</b><i style="background:${r.color}"></i>${r.code}`
          + `${r.pit ? '<span class="pit">BOX</span>' : ''}<span class="gap">${r.gap}</span><s style="color:${r.tyreColor}">${r.tyre}</s></div>`;
      }).join('');
      $('pos').hidden = me < 0;
      if (me >= 0) $('pos').innerHTML = `P${me + 1}<small>DE ${rows.length}</small>`;
    },
  };
}
