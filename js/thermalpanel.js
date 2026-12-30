// Painel com a temperatura de cada peça (tecla H mostra ou esconde).
import { PARTS, MATERIALS, INFO, WHEELS, TYRES, glowColor } from './thermal.js';

const tint = (temp, material, cores) => {
  const c = glowColor(temp, material, cores);
  if (!c[0]) return '';
  const k = 1 / Math.max(1, ...c);
  return `color:rgb(${c.map(x => Math.round(90 + 165 * Math.sqrt(x * k))).join(',')})`;
};

export function createThermalPanel(box) {
  const cells = {};
  const cell = id => `<td data-part="${id}" title="${INFO[id].name} · ${MATERIALS[INFO[id].material].name} · limite ${MATERIALS[INFO[id].material].limit} °C"></td>`;
  // rodas como no carro visto de cima: esquerda, direita
  const order = ['DE', 'DD', 'TE', 'TD'].filter(w => WHEELS.includes(w));
  box.innerHTML = `<table><tr><td>°C</td>${order.map(w => `<td>${w}</td>`).join('')}</tr>`
    + [['Pneu', 'tyre'], ['Disco', 'disc'], ['Aro', 'rim']]
      .map(([label, key]) => `<tr><td>${label}</td>${order.map(w => cell(key + w)).join('')}</tr>`).join('')
    + '<tr><td>Estoura</td><td class="burst" colspan="4"></td></tr></table><table>'
    + PARTS.filter(p => !/^(tyre|disc|rim)/.test(p.id))
      .map(p => `<tr><td>${p.name}</td>${cell(p.id)}<td>/${MATERIALS[p.material].limit}</td></tr>`).join('')
    + '</table>';
  for (const td of box.querySelectorAll('[data-part]')) cells[td.dataset.part] = td;
  let next = 0;
  box.hidden = true;
  return {
    toggle() { box.hidden = !box.hidden; },
    update(thermal, compound) {
      if (!thermal || box.hidden || performance.now() < next) return;
      next = performance.now() + 150;
      const scale = TYRES[compound] ?? TYRES.medium;
      box.querySelector('.burst').textContent = `${scale.limit} °C`;
      for (const id in cells) {
        const temp = thermal.temps[id], td = cells[id];
        td.textContent = Math.round(temp);
        td.style.cssText = tint(temp, INFO[id].material, id.startsWith('tyre') ? scale.cores : undefined);
        td.className = thermal.melted.has(id) ? 'melted' : '';
      }
    },
  };
}
