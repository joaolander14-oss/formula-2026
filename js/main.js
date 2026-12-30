import * as THREE from 'three';
import { TEAMS, CAR, ERS_MODES, TRACK_ID, TRACK } from './config.js';
import { buildTown } from './monaco_scenery.js';
import { buildTrack, createTerrain, heightAt } from './track.js';
import { drape, wrapToTrack } from './drape.js';
import { buildScenery } from './scenery.js';
import { createTrackside } from './trackside.js';
import { buildLandscape } from './landscape.js';
import { createRain } from './rain.js';
import { pressPedals, shift, createCar, stepCar, createTimer, stepTimer, formatTime } from './physics.js';
import { buildWorld, updateCarMesh } from './scene.js';
import { buildCar, setupEnvironment, setCarLook, setCompound, setDetail, environment, trackEnv, applyPaint, runDrops } from './carmodel.js';
import { FINISHES, DEFAULT_FINISH, finishOf, createCondition, stepCondition, paintLook } from './paintwork.js';
import { buildNeon, createEffects } from './neon.js';
import { BLUR_LEVELS } from './motionblur.js';
import { createAudio } from './audio.js';
import { createLimits } from './limits.js';
import { createCarBatch } from './instancing.js';
import { createShadows } from './shadows.js';
import { createClouds } from './clouds.js';
import { createParticles } from './particles.js';
import { applyEnvironment } from './materials.js';
import { gripFactor, COMPOUNDS, WEATHERS, createTyre } from './tyres.js';
import { PIT, relative, boxPosition, createVisit, stepVisit } from './pit.js';
import { createReflections } from './reflections.js';
import { createSurface } from './surface.js';
import { createRubber } from './rubber.js';
import { createMirrors } from './mirrors.js';
import { createThermalPanel } from './thermalpanel.js';
import { createThermal, stepThermal } from './thermal.js';
import { createDamage, applyImpact, applyMelted, effects as damageEffects, broken, isDamaged } from './damage.js';
import { createDebris } from './debris.js';
import { createHud } from './hud.js';
import { createRules, stepRules, speeding, FLAGS, LIMIT } from './rules.js';
import { createFlagPanels } from './flags.js';
import { createLink, createRival, receive, stepRival, snapshot, progress, bump, cleanCode, SEND_EVERY } from './online.js';
import { createGuides } from './guides.js';
import { speedProfile, createSession, stepSession, standings, fastForward } from './bots.js';
import { createWeekend, sessionList, currentSession, participants, finishSession, ADVANCE } from './weekend.js';

const $ = id => document.getElementById(id);
const BEST_KEY = 'f1_2026_best_' + TRACK_ID;
// cada pista guarda o seu fim de semana
const SAVE_KEY = TRACK_ID === 'interlagos' ? 'f1_2026_weekend_v1' : 'f1_2026_weekend_' + TRACK_ID;

const track = buildTrack();
const profile = speedProfile(track);
const renderer = new THREE.WebGLRenderer({ canvas: $('view'), antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5));
renderer.shadowMap.enabled = true;
renderer.toneMapping = THREE.NeutralToneMapping;   // segura o brilho do verniz sem estourar
setupEnvironment(renderer);
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(65, 1, 0.3, 3000);
camera.layers.enable(1);   // miudezas do cenário
const terrain = createTerrain(track);
const { sun, ground, garage, start: grid, setLook: setSky } = buildWorld(scene, track, terrain);
applyEnvironment(scene, environment(), trackEnv);
const shadows = createShadows(renderer, scene, sun);
const sunOffset = new THREE.Vector3();
let effects = null;
const neon = buildNeon(track);
scene.add(neon);
// largada e boxes curvam junto com a pista; o resto só acompanha o relevo
wrapToTrack(scene, garage, track);
wrapToTrack(scene, grid, track);
wrapToTrack(neon, neon.userData.start, track);
drape(scene, terrain);
for (const lamp of neon.userData.lamps ?? []) lamp.y += terrain(lamp.x, lamp.z).y;
const scenery = buildScenery(scene, track, ground, terrain);
const trackside = createTrackside(scene, track);
const town = TRACK.buildings ? buildTown(TRACK, scene, track, ground, terrain) : null;
const landscape = buildLandscape(TRACK, scene, track, ground, terrain);
landscape.build(TRACK.landscape, town);
shadows.refresh();
const lampSpots = [...(neon.userData.lamps ?? []), ...scenery.lamps];
ground.castShadow = false;
scene.traverse(o => { if (o.userData.flat) o.castShadow = false; });

const surface = createSurface(track);
const rubber = createRubber(scene, track, surface);
const reflections = createReflections(scene, track, renderer);
$('reflections').value = localStorage.getItem('f1_2026_reflections') || 'damp';
$('reflections').onchange = () => {
  localStorage.setItem('f1_2026_reflections', $('reflections').value);
  reflections.set($('reflections').value);
};
const clouds = createClouds(renderer, scene);
const particles = createParticles(scene);
const rain = createRain(scene);
let water = 0;
effects = createEffects(renderer, scene, camera, [reflections.mirror, clouds.dome, rain.mesh, ...particles.meshes], sun, lampSpots);
function setLook(name) {
  const look = setSky(name, water);
  setCarLook(look.night, look.neon);
  neon.visible = look.neon;
  scenery.lights.visible = look.neon;
  town?.night(look.neon);
  landscape.night(look.neon);
  effects.glowing = look.bloom;
  effects.rays.setSun({ ...look.rays, strength: look.rays.strength * (1 - 0.85 * water) });
  effects.volume.dim = 1 - 0.8 * water;
  clouds.setLook(name, look.rays.direction);
  particles.setLook(name);
  effects.volume.setLook(name);
  effects.setHdrLook(name);
  // a luz direta vem do mesmo lado do sol, um pouco mais alta para as sombras não sumirem
  const [x, y, z] = look.rays.direction;
  sunOffset.set(x, Math.max(y, 0.55), z).normalize();
}
const setBlur = () => { effects.blur.shutter = BLUR_LEVELS[$('blur').value] ?? BLUR_LEVELS.light; };
$('blur').value = localStorage.getItem('f1_2026_blur') || 'light';
$('blur').onchange = () => {
  localStorage.setItem('f1_2026_blur', $('blur').value);
  setBlur();
};
setBlur();
$('shadows').value = localStorage.getItem('f1_2026_shadows') || 'high';
$('shadows').onchange = () => {
  localStorage.setItem('f1_2026_shadows', $('shadows').value);
  shadows.set($('shadows').value);
};
shadows.set($('shadows').value);
$('clouds').value = localStorage.getItem('f1_2026_clouds') || 'light';
$('clouds').onchange = () => {
  localStorage.setItem('f1_2026_clouds', $('clouds').value);
  clouds.set($('clouds').value);
};
clouds.set($('clouds').value);
$('particles').value = localStorage.getItem('f1_2026_particles') || 'normal';
$('particles').onchange = () => {
  localStorage.setItem('f1_2026_particles', $('particles').value);
  particles.setLevel($('particles').value);
};
particles.setLevel($('particles').value);
$('volume').value = localStorage.getItem('f1_2026_volume') || 'normal';
$('volume').onchange = () => {
  localStorage.setItem('f1_2026_volume', $('volume').value);
  effects.volume.setLevel($('volume').value);
};
effects.volume.setLevel($('volume').value);
$('hdr').value = localStorage.getItem('f1_2026_hdr') || 'normal';
$('hdr').onchange = () => {
  localStorage.setItem('f1_2026_hdr', $('hdr').value);
  effects.setHdr($('hdr').value);
};
effects.setHdr($('hdr').value);
// malha simples: carros com poucos polígonos e sem as miudezas do cenário (camada 1)
const setMesh = () => {
  camera.layers[$('mesh').value === 'simple' ? 'disable' : 'enable'](1);
};
$('mesh').value = localStorage.getItem('f1_2026_mesh') || 'high';
$('mesh').onchange = () => {
  localStorage.setItem('f1_2026_mesh', $('mesh').value);
  setMesh();
};
setMesh();
$('effects').value = localStorage.getItem('f1_2026_effects') || 'on';
effects.enabled = $('effects').value === 'on';
$('effects').onchange = () => {
  localStorage.setItem('f1_2026_effects', $('effects').value);
  effects.enabled = $('effects').value === 'on';
};
$('look').value = localStorage.getItem('f1_2026_visual') || 'dusk';
$('look').onchange = () => {
  localStorage.setItem('f1_2026_visual', $('look').value);
  setLook($('look').value);
};
if (TRACK.look) $('look').value = TRACK.look;
setLook($('look').value);
// clima: água na pista, chuva caindo, céu fechado e reflexo de pista molhada
function applyWeather(name) {
  water = (WEATHERS[name] ?? WEATHERS.dry).water;
  rain.set(water);
  setLook($('look').value);
  reflections.set(water && $('reflections').value !== 'off' ? 'wet' : $('reflections').value);
}
function resize() {
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight);
  reflections.resize();
  effects?.resize(innerWidth, innerHeight);
}
addEventListener('resize', resize);
resize();
reflections.set($('reflections').value);

const mirrors = createMirrors(renderer, scene);
const thermalPanel = createThermalPanel($('temps'));
const hud = createHud();
const guides = createGuides(scene, track);
const flagPanels = createFlagPanels(scene, track);
let rules = createRules();
$('guide').value = localStorage.getItem('f1_2026_guide') || 'corners';
$('guide').onchange = () => localStorage.setItem('f1_2026_guide', $('guide').value);
const playerBox = () => boxPosition(session ? weekend.drivers[weekend.playerId].team : TEAMS.indexOf(team));
const debris = createDebris(scene);
let team = TEAMS[0], mesh, car, timer;
let pitRequest = false, nextCompound = 'hard', stops = 0;
let ersMode = 1, overtakeAsked = false;
let sausageSeen = 0;
// pintura escolhida e o estado dela (molhada, suja, riscada)
let finish = localStorage.getItem('f1_2026_paint') in FINISHES ? localStorage.getItem('f1_2026_paint') : DEFAULT_FINISH;
let paintState = createCondition(), botPaint = createCondition(), paintHit = false;
let limits;
let state = 'menu', countdown = 0, camMode = 0, aeroOn = false, accumulator = 0;

function setTeam(t) {
  team = t;
  sound?.setTeam(t.id);
  if (mesh) scene.remove(mesh);
  mesh = buildCar(t, finish);
  mirrors.attach(mesh);
  scene.add(mesh);
  document.querySelectorAll('#teams button').forEach(b => b.classList.toggle('on', b.dataset.id === t.id));
}

function reset() {
  paintState = createCondition();
  paintState.wet = water;
  limits ??= createLimits(track);
  car = createCar(track);
  rules = createRules();
  car.visit = createVisit();
  car.manual = $('gearbox').value === 'manual';
  car.mode = ersMode;
  car.water = water;
  car.tyre = createTyre($('compound').value);
  pitRequest = false;
  stops = 0;
  const rainy = Object.values(WEATHERS).find(w => w.water === water)?.tyre;
  nextCompound = rainy ?? ($('compound').value === 'hard' ? 'medium' : 'hard');
  overtakeAsked = false;
  timer = createTimer();
  timer.best = Number(localStorage.getItem(BEST_KEY)) || null;
  limits.reset();
  aeroOn = false;
  surface.clear();
  repair();
  debris.clear();
}

function repair() {
  paintState.scuff = 0;   // peça nova, pintura nova
  car.damage = createDamage();
  car.damageFx = null;
  car.thermal = createThermal(car);
}

// temperaturas, batidas e peças quebradas do seu carro, a cada passo da simulação
function wear(input, dt) {
  car.thermal ??= createThermal(car);
  car.brakeInput = car.pedals?.brake ?? input.brake;
  car.throttleInput = car.pedals?.throttle ?? input.throttle;
  stepThermal(car.thermal, car, dt);
  const d = car.damage;
  if (car.sausageHits !== sausageSeen) {
    if (car.sausageHits > sausageSeen) { hud.say('ZEBRA SALSICHA · CARRO NO AR', 'warn', 1.4); sound?.sfx.play('crash', 0.25, 0.3); }
    sausageSeen = car.sausageHits;
  }
  if (car.impact) {
    const force = Math.min(1, car.impact.speed / 30);
    if (car.impact.speed > 6) sound?.sfx.play('crash', force, 0.3);
    applyImpact(d, car.impact);
    paintHit ||= car.impact.speed > 4;
    car.impact = null;
  }
  applyMelted(d, car.thermal.melted);
  if (!d.events.length) return;
  debris.burst(car.x, car.y, car.z, Math.sin(car.course) * car.v, Math.cos(car.course) * car.v, team.c1, 10 + 8 * d.events.length);
  d.events.length = 0;
  car.damageFx = damageEffects(d);
}

let sound = null, audioCtx = null, muted = false, lastInput = null, lit = 0;
// o navegador só libera áudio depois de um clique ou tecla
function ensureAudio() {
  if (!sound) {
    audioCtx = new AudioContext();
    sound = createAudio(audioCtx, team.id);
  }
  audioCtx.resume();
}
document.addEventListener('visibilitychange', () => {
  if (audioCtx) audioCtx[document.hidden ? 'suspend' : 'resume']();
});

// o que os sons de evento precisam saber do jogo neste quadro
let lastPosition = null, bestSector = [];
function soundWatch(dt) {
  const driving = state === 'drive' || state === 'lights';
  if (!driving) return sound.sfx.watch(null);
  const sector = timer.sector, done = sector ? timer.sectors[sector - 1] : null;
  const sectorBest = done > 0 && timer.valid && done <= (bestSector[sector - 1] ?? Infinity);
  if (sectorBest) bestSector[sector - 1] = done;
  const rel = relative(car.s, track.length), curve = Math.abs(track.samples[car.index].curv);
  sound.sfx.watch({
    mode: car.mode, boosting: car.boosting, overtake: car.overtake > 0, overtakeReady: car.overtakeReady,
    harvesting: car.harvesting, battery: car.battery / CAR.battery, flag: rules.flag, warnings: rules.warnings, penalty: rules.penalty,
    flats: Object.values(car.damage?.tyre ?? {}).filter(Boolean).length, broken: broken(car.damage).length, inPit: !!car.inPit,
    lap: timer.lap, sector, sectorBest, best: timer.best, position: session?.race || race ? lastPosition : null,
    racing: state === 'drive', brake: lastInput?.brake ?? 0, v: car.v, rain: water,
    stands: !track.street && (curve > 1 / 90 || Math.abs(rel) < 150), birds: !track.street && TRACK.landscape !== 'arabia',
    sea: !!TRACK.coast?.length, city: track.street || TRACK_ID === 'spain',
  }, dt);
}
// os carros em volta, cada um com o motor da sua equipe
function nearbyCars() {
  const list = session ? session.entries.filter(e => !e.player && !e.pit && (!e.done || session.race)).map(e => ({ o: e, team: TEAMS[e.driver.team].id }))
    : race && !race.gone && race.rival.seen ? [{ o: race.rival, team: TEAMS[race.team].id }] : [];
  const fx = Math.sin(car.heading), fz = Math.cos(car.heading);
  return list.map(({ o, team: id }) => {
    const dx = o.x - car.x, dz = o.z - car.z, dist = Math.hypot(dx, dz) || 1;
    const closing = ((car.v * fx - o.v * Math.sin(o.heading)) * dx + (car.v * fz - o.v * Math.cos(o.heading)) * dz) / dist;
    return { team: id, dist, closing, side: (dz * fx - dx * fz) / 8, rpm: 6500 + ((o.v * 3.6) % 48) / 48 * 5000 };
  }).filter(c => c.dist < 90).sort((a, b) => a.dist - b.dist);
}

function updateSound(dt) {
  if (!sound) return;
  const quiet = state === 'menu' || state === 'hub';
  sound.volume(quiet || muted ? 0 : 0.7);
  sound.extraVolume(muted ? 0 : 1);
  sound.field.volume(quiet ? 0 : 0.8);
  if (!quiet) sound.field.update(nearbyCars(), !track.street && Math.abs(relative(car.s, track.length)) < 180 ? 1 : 0.15);
  soundWatch(dt);
  const racing = state === 'drive';
  // na largada dá para "esquentar" o motor acelerando parado
  const revving = state === 'lights' && (keys.has('KeyW') || keys.has('ArrowUp'));
  const low = Math.max(0, 1 - car.v / 15);
  sound.update({
    rpm: state === 'lights' ? (revving ? 10500 : 4500) : car.rpm - 1500 * low,
    throttle: racing ? lastInput?.throttle ?? 0 : revving ? 0.7 : 0,
    v: car.v,
    gear: car.gear,
    electric: car.power / CAR.ersPower,
    harvesting: racing && car.harvesting,
    sliding: racing && car.sliding,
    offTrack: car.offTrack,
    kerb: racing ? car.rumble : 0,
    rain: water,
    aeroX: car.aeroX,
    mode: car.mode,
    boosting: car.boosting,
    overtake: car.overtake > 0,
    limiter: racing && car.limiter && car.v > 15,
  }, dt);
}

let weekend = null, session = null, towerClock = 0;
let race = null;   // corrida online em andamento
const botMeshes = new Map();
const carBatch = createCarBatch(scene);   // desenha todos os adversários juntos
try { weekend = JSON.parse(localStorage.getItem(SAVE_KEY)); } catch { weekend = null; }
const save = () => (weekend ? localStorage.setItem(SAVE_KEY, JSON.stringify(weekend)) : localStorage.removeItem(SAVE_KEY));

function show(screen) {
  $('menu').hidden = screen !== 'menu';
  $('hub').hidden = screen !== 'hub';
  $('hud').hidden = screen !== 'drive';
  $('resume').hidden = !weekend || !!net.role;
  if (screen !== 'drive') $('lights').hidden = true;
  document.activeElement?.blur();
}

function hideBots() {
  particles.clear();
  for (const b of botMeshes.values()) b.visible = false;
}

function toMenu() {
  if (race) { net.send({ t: 'quit' }); endRace(); }
  state = 'menu';
  session = null;
  hideBots();
  setTeam(team);
  applyWeather($('weather').value);
  reset();
  show('menu');
}

// larga o carro do jogador; na tomada de tempo não há sessão
function start() {
  particles.clear();
  ensureAudio();
  lit = 0;
  lastPosition = null;
  bestSector = [];
  reset();
  countdown = 0;
  accumulator = 0;
  state = 'lights';
  show('drive');
  $('tower').hidden = !session;
}

function newSession(withPlayer) {
  const info = currentSession(weekend);
  const drivers = participants(weekend);
  return createSession(track, profile, {
    ...info, drivers,
    compounds: { [weekend.playerId]: $('compound').value },
    twoCompounds: info.id === 'GP' && info.laps >= 5, difficulty: weekend.difficulty, weather: weekend.weather, seed: weekend.seed + weekend.index * 101,
    playerId: withPlayer && drivers.some(d => d.id === weekend.playerId) ? weekend.playerId : null,
  });
}

function enterTrack() {
  session = newSession(true);
  if (session.playerId === null) return;
  const me = session.entries.find(e => e.player);
  start();
  Object.assign(car, { x: me.x, z: me.z, heading: me.heading, index: me.index, s: me.s, overtakeReady: false });
  timer.best = null;
  car.raceLaps = session.race ? session.laps : 10;
  if (!session.race) state = 'drive';   // treino e classificação não têm luzes
  camPos.set(car.x - Math.sin(car.heading) * 6.5, 2.3, car.z - Math.cos(car.heading) * 6.5);
  updateTower();
}

function endSession() {
  const me = session.entries.find(e => e.player);
  if (me && !session.race) { me.best = timer.best; me.done = true; }
  // abandonar a corrida no meio não vale: só chega aqui depois da bandeirada
  fastForward(session, track);
  finishSession(weekend, session);
  save();
  session = null;
  openHub();
}

const gapText = (list, i, info) => {
  const r = list[i];
  if (info.kind === 'race') {
    if (i === 0) return formatTime(r.time);
    const behind = list[0].laps - r.laps;
    return behind > 0 ? `+${behind} volta(s)` : `+${(r.time - list[0].time).toFixed(3)}`;
  }
  if (r.best === null) return 'sem tempo';
  return i === 0 ? formatTime(r.best) : `+${(r.best - list[0].best).toFixed(3)}`;
};

const teamColor = d => '#' + TEAMS[d.team].c1.toString(16).padStart(6, '0');
const table = rows => `<table>${rows.map(([me, color, cells]) =>
  `<tr class="${me ? 'me' : ''}"><td style="border-left:4px solid ${color}">${cells.join('</td><td>')}</td></tr>`).join('')}</table>`;

function openHub() {
  state = 'hub';
  session = null;
  hideBots();
  const list = sessionList(weekend), info = currentSession(weekend);
  team = TEAMS[weekend.drivers[weekend.playerId].team];
  setTeam(team);
  const weather = WEATHERS[weekend.weather] ?? WEATHERS.dry;
  $('compound').value = weather.tyre ?? 'medium';
  applyWeather(weekend.weather ?? 'dry');
  reset();
  show('hub');
  $('hubtitle').textContent = info ? info.name : 'Fim de semana encerrado';
  $('steps').innerHTML = list.map((x, i) => `<span class="${i < weekend.index ? 'done' : i === weekend.index ? 'on' : ''}">${x.id}</span>`).join('');
  const inIt = info && participants(weekend).some(d => d.id === weekend.playerId);
  $('drive').hidden = !inIt;
  $('simulate').hidden = !info;
  $('quit').textContent = info ? 'Abandonar fim de semana' : 'Novo fim de semana';
  let text = '';
  if (info?.kind === 'race') {
    const pos = participants(weekend).findIndex(d => d.id === weekend.playerId) + 1;
    text = `${info.laps} voltas · você larga em ${pos}º · ${weather.name}`;
    if (info.id === 'GP' && info.laps >= 5 && !weather.water) text += ' · obrigatório usar 2 compostos (senão +30 s)';
  } else if (info) {
    text = `${Math.floor(info.duration / 60)} min ${info.duration % 60 || ''}${info.duration % 60 ? ' s' : ''} · F encerra a sessão`;
    if (info.kind === 'quali' && info.part < 3) text += ` · passam os ${ADVANCE[info.part]} primeiros`;
    if (!inIt) text = 'Você foi eliminado desta classificação. Simule para continuar.';
  }
  $('hubinfo').textContent = text;

  let html = '';
  const prev = list[weekend.index - 1];
  if (prev) {
    const res = weekend.results[prev.id];
    html += `<h3>Resultado: ${prev.name}</h3>` + table(res.map((r, i) => {
      const d = weekend.drivers[r.id];
      const out = prev.kind === 'quali' && prev.part < 3 && i >= ADVANCE[prev.part] ? 'eliminado' : '';
      const pts = (prev.points?.[i] ? `${prev.points[i]} pts` : out) + (r.penalty ? ` · +${r.penalty}s punição` : '');
      return [r.id === weekend.playerId, teamColor(d), [`${i + 1}º`, d.name, TEAMS[d.team].name, gapText(res, i, prev), pts]];
    }));
  }
  if (Object.keys(weekend.points).length) {
    const teams = TEAMS.map((t, i) => ({ t, i, p: weekend.drivers.filter(d => d.team === i).reduce((a, d) => a + (weekend.points[d.id] ?? 0), 0) }))
      .filter(x => x.p).sort((a, b) => b.p - a.p);
    html += '<h3 style="margin-top:10px">Pontos das equipes</h3>' + table(teams.map(x =>
      [x.i === weekend.drivers[weekend.playerId].team, '#' + x.t.c1.toString(16).padStart(6, '0'), [x.t.name, `${x.p} pts`]]));
  }
  $('results').innerHTML = html;
}

$('start').onclick = () => {
  ensureAudio();
  if ($('format').value === 'trial') { session = null; hideBots(); applyWeather($('weather').value); start(); return; }
  weekend = createWeekend({
    sprint: $('format').value === 'sprint', laps: Number($('laps').value),
    difficulty: $('difficulty').value, team: TEAMS.indexOf(team), weather: $('weather').value,
  });
  save();
  openHub();
};
$('resume').onclick = () => { ensureAudio(); openHub(); };
$('drive').onclick = enterTrack;
$('simulate').onclick = () => {
  // simulando, o seu carro anda como um bot
  session = newSession(false);
  endSession();
};
$('back').onclick = toMenu;
$('quit').onclick = () => {
  if (currentSession(weekend) && $('quit').textContent !== 'Clique de novo para confirmar') {
    $('quit').textContent = 'Clique de novo para confirmar';
    return;
  }
  weekend = null;
  save();
  toMenu();
};

function updateBots(dt) {
  if (!session) return;
  for (const e of session.entries) {
    if (e.player) continue;
    let m = botMeshes.get(e.id);
    if (!m) {
      m = buildCar(TEAMS[e.driver.team]);
      botMeshes.set(e.id, m);   // fora da cena: quem desenha é o carBatch
    }
    m.visible = (session.race || !e.done) && Math.hypot(e.x - car.x, e.z - car.z) < 700;
    if (m.visible) { updateCarMesh(m, e, dt); setCompound(m, e.tyre.compound); setDetail(m, $('mesh').value !== 'simple' && m.position.distanceToSquared(camera.position) < 30 ** 2); }
  }
}

// a pintura molha, seca, suja e risca; as gotas escorrem com a velocidade
function updatePaint(dt) {
  if (!mesh || dt <= 0) return;
  const driving = state === 'drive' || state === 'lights';
  stepCondition(paintState, finish, { water, v: driving ? car.v : 0, offTrack: driving && car.offTrack, hit: paintHit }, dt);
  stepCondition(botPaint, DEFAULT_FINISH, { water, v: 60 }, dt);
  paintHit = false;
  const look = paintLook(finish, paintState);
  const done = new Set();
  mesh.traverse(o => {
    const m = o.material;
    if (m?.userData.finish && !done.has(m)) { done.add(m); applyPaint(m, look); }
  });
  for (const m of carBatch.paints()) applyPaint(m, paintLook(m.userData.finish, botPaint));
  rivalMesh?.traverse(m => { if (m.material?.userData.finish) applyPaint(m.material, paintLook(m.material.userData.finish, botPaint)); });
  runDrops(driving ? car.v : 0, dt);
}

// spray, fumaça, poeira, faíscas e labaredas saem do seu carro e dos adversários próximos
function emitParticles(dt) {
  if ((state !== 'drive' && state !== 'lights') || dt <= 0) return;
  const step = Math.min(dt, 0.05), wet = Math.max(water, water ? 0 : particles.wetness($('reflections').value));
  particles.emit('player', {
    x: car.x, y: car.y, z: car.z, heading: car.heading, v: car.v, gear: car.gear, offTrack: car.offTrack, sliding: car.sliding,
    kerb: car.kerb > 0.3,
  }, wet, step);
  for (const e of session?.entries ?? []) {
    if (e.player || !botMeshes.get(e.id)?.visible || Math.hypot(e.x - car.x, e.z - car.z) > 160) continue;
    particles.emit(e.id, { x: e.x, y: e.y, z: e.z, heading: e.heading, v: e.v, gear: e.gear ?? 1 }, wet, step);
  }
  particles.update(step);
}

const code = d => (d.name === 'Você' ? 'VOCÊ' : d.name.split(' ').pop().slice(0, 3).toUpperCase());
function updateTower() {
  if (race) return onlineTower();
  if (!session) return;
  const me = session.entries.find(e => e.player);
  if (me && !session.race) me.best = timer.best;
  const list = standings(session), lead = list[0];
  lastPosition = list.findIndex(e => e.player) + 1 || null;
  const left = Math.max(0, session.duration - session.clock);
  const head = session.race
    ? `${session.id} · VOLTA ${Math.max(1, Math.min(session.laps, Math.floor(lead.dist / track.length) + 1))}/${session.laps}`
    : `${session.id} · ${left > 0 ? `${Math.floor(left / 60)}:${String(Math.floor(left % 60)).padStart(2, '0')}` : 'BANDEIRA'}`;
  const rows = list.map((e, i) => {
    let gap = '';
    if (session.race) gap = i ? `+${Math.max(0, (lead.dist - e.dist) / Math.max(e.v, 40)).toFixed(1)}` : 'LÍDER';
    else if (e.best !== null) gap = i ? `+${(e.best - lead.best).toFixed(3)}` : formatTime(e.best);
    const tyre = COMPOUNDS[e.player ? car.tyre.compound : e.tyre.compound];
    return {
      me: !!e.player, code: code(e.driver), color: teamColor(e.driver), gap, pit: !!(e.pit || (e.player && car.inPit)),
      tyre: tyre.letter, tyreColor: '#' + tyre.color.toString(16).padStart(6, '0'),
    };
  });
  hud.tower(head, rows);
}

ERS_MODES.forEach((m, i) => {
  const s = document.createElement('span');
  s.textContent = `${i + 1} ${m.name}`;
  $('modes').appendChild(s);
});
for (const t of TEAMS) {
  const b = document.createElement('button');
  b.dataset.id = t.id;
  b.textContent = t.name;
  b.style.setProperty('--c', '#' + t.c1.toString(16).padStart(6, '0'));
  b.onclick = () => {
    setTeam(t); reset(); hello();
    ensureAudio();   // ouve o motor e a vinheta da equipe escolhida
    sound.setTeam(t.id);
    sound.extraVolume(muted ? 0 : 1);
    sound.rev(t.id);
    setTimeout(() => sound.sfx.play('team', t.id), 900);
  };
  $('teams').appendChild(b);
}
setTeam(team);
document.title = `Fórmula 2026 — ${track.name}`;
$('track').value = TRACK_ID;
$('trackName').textContent = track.name;
$('track').onchange = () => {
  localStorage.setItem('f1_2026_track', $('track').value);
  location.reload();
};
$('weather').value = localStorage.getItem('f1_2026_weather') || 'dry';
$('weather').onchange = () => {
  localStorage.setItem('f1_2026_weather', $('weather').value);
  $('compound').value = WEATHERS[$('weather').value].tyre ?? 'medium';
  applyWeather($('weather').value);
  reset();
};
$('weather').onchange();
$('resume').hidden = !weekend;

const keys = new Set();
addEventListener('keydown', e => {
  if (e.code.startsWith('Arrow') || e.code === 'Space') e.preventDefault();
  keys.add(e.code);
  if (e.repeat || (state !== 'lights' && state !== 'drive')) return;
  if (e.code === 'KeyE') aeroOn = !aeroOn;
  const digit = ['1', '2', '3', '4'].findIndex(d => e.code === 'Digit' + d || e.code === 'Numpad' + d);
  if (digit >= 0) car.mode = ersMode = digit;
  if (e.code === 'KeyQ') overtakeAsked = true;
  if (e.code === 'KeyP') pitRequest = !pitRequest;
  if (e.code === 'KeyV') car.limiter = !car.limiter;
  if (e.code === 'KeyX' && !e.repeat) changeGear(1);
  if (e.code === 'KeyZ' && !e.repeat) changeGear(-1);
  if (e.code === 'KeyB') {
    $('gearbox').value = car.manual ? 'auto' : 'manual';
    $('gearbox').onchange();
    hud.say(car.manual ? 'CÂMBIO MANUAL · X SOBE · Z DESCE' : 'CÂMBIO AUTOMÁTICO', 'good', 2.5);
  }
  if (e.code === 'KeyG') {
    const list = ['off', 'corners', 'full'];
    $('guide').value = list[(list.indexOf($('guide').value) + 1) % 3];
    $('guide').onchange();
    hud.say(`GUIA: ${$('guide').selectedOptions[0].text.toUpperCase()}`, 'good', 2);
  }
  if (e.code === 'KeyT') {
    const names = Object.keys(COMPOUNDS);
    nextCompound = names[(names.indexOf(nextCompound) + 1) % names.length];
  }
  if (e.code === 'KeyM') muted = !muted;
  if (e.code === 'KeyH') thermalPanel.toggle();
  if (e.code === 'KeyC') camMode = (camMode + 1) % 4;
  if (e.code === 'KeyR' && !session && !race) start();
  if (e.code === 'KeyF' && session && !session.race) endSession();
  if (e.code === 'Escape') (session ? openHub() : toMenu());
});
addEventListener('keyup', e => keys.delete(e.code));
addEventListener('blur', () => keys.clear());

let padHeld = false;
let buzz = 0;
function readPadMode() {
  // controle vibra na zebra
  if (car.rumble > 0.1 && performance.now() > buzz) {
    buzz = performance.now() + 90;
    navigator.getGamepads?.()[0]?.vibrationActuator?.playEffect('dual-rumble', { duration: 100, strongMagnitude: car.rumble, weakMagnitude: car.rumble });
  }
  const b = navigator.getGamepads?.()[0]?.buttons;
  const dir = (b?.[5]?.pressed ? 1 : 0) - (b?.[4]?.pressed ? 1 : 0);
  if (dir && !padHeld) car.mode = ersMode = Math.max(0, Math.min(ERS_MODES.length - 1, car.mode + dir));
  padHeld = !!dir;
}

function changeGear(dir) {
  if (!car.manual) return;
  if (!shift(car, dir)) { if (dir < 0 && car.gear > 1) hud.say('ROTAÇÃO ALTA DEMAIS PARA REDUZIR', 'warn', 1.2); return; }
  sound?.blip({ freq: dir > 0 ? 900 : 1500, noisy: true, volume: 0.25, length: 0.09 });
}
$('gearbox').value = localStorage.getItem('f1_2026_gearbox') || 'auto';
$('gearbox').onchange = () => {
  localStorage.setItem('f1_2026_gearbox', $('gearbox').value);
  car.manual = $('gearbox').value === 'manual';
};

let padLimiter = false, padUp = false, padDown = false;
function readInput() {
  const k = (...c) => c.some(x => keys.has(x));
  const input = {
    throttle: k('KeyW', 'ArrowUp') ? 1 : 0,
    brake: k('KeyS', 'ArrowDown') ? 1 : 0,
    steer: (k('KeyD', 'ArrowRight') ? 1 : 0) - (k('KeyA', 'ArrowLeft') ? 1 : 0),
    boost: k('ShiftLeft', 'ShiftRight', 'Space'),
  };
  const pad = navigator.getGamepads?.()[0];
  if (pad) {
    const x = pad.axes[0];
    if (Math.abs(x) > 0.08) input.steer = x;
    input.throttle = Math.max(input.throttle, pad.buttons[7]?.value || 0);
    input.brake = Math.max(input.brake, pad.buttons[6]?.value || 0);
    input.boost ||= !!pad.buttons[0]?.pressed;
    const x2 = !!pad.buttons[2]?.pressed;
    if (x2 && !padLimiter) car.limiter = !car.limiter;
    padLimiter = x2;
    const up = !!pad.buttons[5]?.pressed, down = !!pad.buttons[4]?.pressed;
    if (up && !padUp) changeGear(1);
    if (down && !padDown) changeGear(-1);
    padUp = up;
    padDown = down;
  }
  // teclado: menos volante em alta velocidade para o carro ficar controlável
  if (!pad || Math.abs(pad.axes[0]) <= 0.08) input.steer *= 1 / (1 + Math.max(0, car.v - 15) / 45);
  // frear fecha a asa; no modo automático ela abre sozinha nas retas
  if (input.brake > 0) aeroOn = false;
  input.aero = $('autoaero').checked ? input.throttle > 0.5 : aeroOn;
  input.overtake = overtakeAsked || !!pad?.buttons[3]?.pressed;
  overtakeAsked = false;
  if (rules.flag === 'yellow') input.overtake = false;   // sem ultrapassagem na amarela
  return input;
}

// câmeras (tecla C): atrás, piloto (primeira pessoa), santo antônio e helicóptero
const CHASE = 0, COCKPIT = 1, TCAM = 2;
const camPos = new THREE.Vector3(), look = new THREE.Vector3(), wanted = new THREE.Vector3();
const eye = new THREE.Vector3(), gaze = new THREE.Vector3();
let yaw = 0, pitch = 0, drag = null;

// olhar em volta: J esquerda, L direita, K para trás, arrastar o mouse ou o analógico direito
renderer.domElement.addEventListener('pointerdown', e => { drag = { x: e.clientX, y: e.clientY, yaw: 0, pitch: 0 }; });
addEventListener('pointermove', e => {
  if (!drag) return;
  drag.yaw = THREE.MathUtils.clamp((drag.x - e.clientX) * 0.008, -Math.PI, Math.PI);
  drag.pitch = THREE.MathUtils.clamp((drag.y - e.clientY) * 0.004, -0.5, 0.6);
});
for (const name of ['pointerup', 'pointercancel', 'blur']) addEventListener(name, () => { drag = null; });

function aim(dt) {
  const axes = navigator.getGamepads?.()[0]?.axes ?? [];
  const stick = v => (Math.abs(v ?? 0) > 0.15 ? v : 0);
  let toYaw = drag?.yaw ?? -stick(axes[2]) * 2.2, toPitch = drag?.pitch ?? -stick(axes[3]) * 0.5;
  if (keys.has('KeyJ')) toYaw = 1.7;
  if (keys.has('KeyL')) toYaw = -1.7;
  if (keys.has('KeyK') || (keys.has('KeyJ') && keys.has('KeyL'))) toYaw = Math.PI;
  const k = 1 - Math.exp(-dt * 11);
  yaw += (toYaw - yaw) * k;
  pitch += (toPitch - pitch) * k;
}

const inCockpit = () => camMode === COCKPIT && (state === 'drive' || state === 'lights');

function updateCamera(dt) {
  const fx = Math.sin(car.heading), fz = Math.cos(car.heading);
  const cockpit = inCockpit();
  for (const part of mesh.userData.head) part.visible = !cockpit;
  mesh.userData.viewHalo.visible = cockpit;
  mirrors.show(cockpit);
  $('hud').classList.toggle('cockpit', cockpit);
  camera.up.set(0, 1, 0);
  camera.near = cockpit ? 0.08 : 0.3;
  if (state === 'menu' || state === 'hub') {
    const a = performance.now() / 5000;
    camera.position.set(car.x + Math.cos(a) * 7, car.y + 2.6, car.z + Math.sin(a) * 7);
    camera.lookAt(car.x, car.y + 0.5, car.z);
    camera.updateProjectionMatrix();
    camPos.copy(camera.position);
    return;
  }
  aim(dt);
  const vx = Math.sin(car.heading + yaw), vz = Math.cos(car.heading + yaw);   // para onde se olha
  if (cockpit) {
    // olhando para trás o piloto se levanta, para ver por cima da tomada de ar
    const back = THREE.MathUtils.clamp((Math.abs(yaw) - 1.9) / 1, 0, 1);
    mesh.updateMatrixWorld(true);
    camera.position.copy(mesh.localToWorld(eye.set(0, 0.86 + 0.52 * back, 0.03 - 0.73 * back)));
    gaze.set(Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch) - 0.09 - 0.1 * back, Math.cos(yaw) * Math.cos(pitch))
      .applyQuaternion(mesh.quaternion);
    camera.up.set(0, 1, 0).applyQuaternion(mesh.quaternion);
    look.copy(camera.position).add(gaze);
  } else if (camMode === CHASE) {
    wanted.set(car.x - vx * 6.5, car.y + 2.3 - car.pitch * 6.5 * Math.cos(yaw), car.z - vz * 6.5);
    camPos.lerp(wanted, 1 - Math.exp(-dt * 12));
    // mantém a distância fixa mesmo em alta velocidade
    const dx = camPos.x - car.x, dz = camPos.z - car.z, d = Math.hypot(dx, dz) || 1;
    camPos.x = car.x + dx / d * 6.5; camPos.z = car.z + dz / d * 6.5;
    camPos.y = wanted.y;   // sem atraso na altura: nas ladeiras a câmera não afunda no carro
    camera.position.copy(camPos);
    look.set(car.x + vx * 6, car.y + 0.6 + car.pitch * 6 * Math.cos(yaw) + pitch * 8, car.z + vz * 6);
  } else if (camMode === TCAM) {   // acima do santo antônio
    camera.position.set(car.x - fx * 0.55, car.y + 1.32, car.z - fz * 0.55);
    look.set(camera.position.x + vx * 20, car.y + 0.5 + car.pitch * 20 * Math.cos(yaw) + pitch * 20, camera.position.z + vz * 20);
  } else {                         // helicóptero
    camera.position.set(car.x - vx * 20, car.y + 45, car.z - vz * 20);
    look.set(car.x + vx * 10, car.y, car.z + vz * 10);
  }
  // tremor da zebra também na câmera
  if (state === 'drive' && car.rumble > 0) {
    const k = cockpit ? 0.4 : 1;
    camera.position.x += (Math.random() - 0.5) * 0.05 * car.rumble * k;
    camera.position.y += (Math.random() - 0.5) * 0.07 * car.rumble * k;
  }
  camera.lookAt(look);
  camera.fov = (cockpit ? 70 : 62) + Math.min(car.v / 100, 1) * (cockpit ? 10 : 18);
  camera.updateProjectionMatrix();
}

const map = $('map').getContext('2d');
const xs = track.samples.map(p => p.x), zs = track.samples.map(p => p.z);
const box = [Math.min(...xs), Math.max(...xs), Math.min(...zs), Math.max(...zs)];
const scale = 180 / Math.max(box[1] - box[0], box[3] - box[2]);
// espelhado nos dois eixos para "direita na tela" bater com a visão do piloto
const toMap = p => [190 - (p.x - box[0]) * scale, 190 - (p.z - box[2]) * scale];
function drawMap() {
  map.clearRect(0, 0, 200, 200);
  map.lineWidth = 4;
  for (let i = 0; i < track.samples.length; i++) {
    const p = track.samples[i];
    map.strokeStyle = p.zone ? '#3fd0ff' : '#fff';
    map.beginPath();
    map.moveTo(...toMap(p));
    map.lineTo(...toMap(track.samples[(i + 1) % track.samples.length]));
    map.stroke();
  }
  for (const e of session?.entries ?? []) {
    if (e.player || (!session.race && e.done)) continue;
    map.fillStyle = teamColor(e.driver);
    map.beginPath();
    map.arc(...toMap(e), 3.5, 0, 7);
    map.fill();
  }
  if (race?.rival.seen) {
    map.fillStyle = '#' + TEAMS[race.team].c1.toString(16).padStart(6, '0');
    map.beginPath();
    map.arc(...toMap(race.rival), 4.5, 0, 7);
    map.fill();
  }
  map.fillStyle = '#' + team.c1.toString(16).padStart(6, '0');
  map.beginPath();
  map.arc(...toMap(car), 6, 0, 7);
  map.fill();
}

function updateHud() {
  thermalPanel.update(mesh.userData.thermal, car.tyre.compound);
  const lost = broken(car.damage);
  $('damage').textContent = lost.length ? `QUEBRADO: ${lost.join(', ')}` : '';
  hud.update({ car, timer, input: state === 'drive' ? lastInput : null, thermal: mesh.userData.thermal, session, lost });
  const zone = track.samples[car.index].zone;
  $('aero').textContent = car.aeroX ? 'MODO X (reta)' : zone ? 'MODO X disponível' : 'MODO Z (curva)';
  $('aero').className = car.aeroX ? 'x' : zone ? 'avail' : '';
  $('boost').className = car.boosting ? 'on' : '';
  $('harvest').className = car.harvesting ? 'on' : '';
  [...$('modes').children].forEach((m, i) => m.classList.toggle('on', i === car.mode));
  $('overtake').textContent = car.overtake > 0 ? `ULTRAPASSAGEM ${car.overtake.toFixed(1)}s` : car.overtakeReady ? 'Q ULTRAPASSAGEM'
    : !session ? 'ULTRAPASSAGEM usada' : session.race ? 'ULTRAPASSAGEM: chegue a 1 s' : 'ULTRAPASSAGEM só na corrida';
  $('overtake').className = car.overtake > 0 ? 'on' : car.overtakeReady ? 'avail' : '';
  const c = COMPOUNDS[car.tyre.compound], wear = Math.round((1 - car.tyre.wear) * 100), temp = Math.round(car.tyre.temp);
  $('tyre').textContent = `${c.name} · ${wear}% · ${temp}°C`;
  $('tyre').style.borderColor = '#' + c.color.toString(16).padStart(6, '0');
  $('tyre').className = wear < 30 ? 'worn' : temp < 80 ? 'cold' : '';
  const next = COMPOUNDS[nextCompound].name;
  const visit = car.visit, ahead = visit.toBox;
  $('pit').textContent = visit.phase === 'service' ? `TROCANDO PNEUS ${Math.max(0, visit.timer).toFixed(1)}s`
    : visit.inLane ? `LIMITE 80 · V limitador ${car.limiter ? 'LIGADO' : 'desligado'} · ${visit.served ? 'saia dos boxes' : ahead > 2 ? `box em ${Math.round(ahead)} m` : ahead < -4 ? 'passou do box: segure S' : 'PARE AQUI'}`
    : pitRequest ? `VÁ PARA OS BOXES · pneu ${next} (T troca)` : `P guia dos boxes · T próximo pneu: ${next}`;
  $('pit').className = visit.inLane || visit.phase === 'service' ? 'on' : pitRequest ? 'avail' : '';
  if (car.limiter && !visit.inLane) $('pit').textContent += ' · LIMITADOR LIGADO (V)';
  const corner = [...track.corners].reverse().find(([at]) => car.s >= at - 40);
  $('corner').textContent = `${corner ? corner[1] : 'Reta dos Boxes'} · ${WEATHERS[$('weather').value] && water ? (water < 1 ? 'Garoa' : 'Chuva forte') : 'Seco'} · Pista ${Math.round(surface.grip(car.s, car.lateral) * 100)}%`;
  drawMap();
}

const STEP = 1 / 120;

// o jogador dentro dos boxes: piloto automático com limitador
// pit stop manual: você freia, entra, para no seu box e sai dirigindo
function pitVisit(dt) {
  const visit = car.visit;
  const rel = relative(car.s, track.length);
  const event = stepVisit(visit, { rel, lateral: car.lateral, v: car.v, box: playerBox(), damaged: isDamaged(car.damage) }, dt);
  car.inPit = visit.inLane;
  if (visit.inLane) {
    timer.valid = false;   // volta de boxes não vale como melhor volta
    pitRequest = false;
  }
  if (event === 'arrive') { hud.say('PARADO NO BOX · TROCANDO', 'warn', visit.timer); sound?.sfx.play('pitStop', visit.timer); }
  if (event === 'speeding') {
    announce(speeding(rules, !!(session?.race || race)));
  }
  if (event !== 'done') return;
  car.damage = createDamage();
  car.damageFx = null;
  car.thermal = null;
  car.tyre = createTyre(nextCompound);
  stops++;
  hud.say('VAI! PODE SAIR', 'good', 3);
  const me = session?.entries.find(e => e.player);
  if (me) { me.used.push(nextCompound); me.stops = stops; }
  nextCompound = car.water ? car.tyre.compound : car.tyre.compound === 'hard' ? 'medium' : 'hard';
}

// passou um pouco do box: segurando o freio parado, os mecânicos empurram o carro para trás
function pushBack(input, dt) {
  const v = car.visit;
  if (!v.inLane || v.served || v.phase === 'service' || car.v > 0.3 || input.brake < 0.5 || v.toBox > -3 || v.toBox < -25) return;
  car.x -= Math.sin(car.heading) * 2.5 * dt;
  car.z -= Math.cos(car.heading) * 2.5 * dt;
}

function drive(raw, dt) {
  let input = pressPedals(car, raw, dt);
  // no box o carro fica nos cavaletes até a equipe terminar
  if (car.visit.phase === 'service') {
    car.v = 0;
    input = { ...input, throttle: 0, brake: 1, steer: 0, boost: false, overtake: false };
  }
  car.surfaceGrip = surface.grip(car.s, car.lateral);
  stepCar(car, input, track, dt);
  pushBack(input, dt);
  // o seu carro marca bem mais forte quando freia ou desliza
  if (!car.offTrack) surface.mark(car.s, car.lateral, 0.07 + 0.25 * input.brake + (car.sliding ? 0.45 : 0), car.v * dt);
  pitVisit(dt);
}
// direção de prova: avisos, punições e bandeiras
function announce(e) {
  if (e.penalty) {
    const me = session?.race ? session.entries.find(x => x.player) : race;
    if (me) me.penalty += e.penalty;
  }
  hud.say(e.text, e.kind, e.seconds);
}
function control(dt, verdict) {
  const L = track.length;
  const rival = race && !race.gone && race.rival.seen ? race.rival : null;
  const others = session ? session.entries.filter(e => !e.player).map(e => ({ id: e.id, s: e.s, v: e.v, dist: e.dist, pit: !!e.pit, done: e.done }))
    : rival ? [{ id: 'rival', s: rival.s, v: rival.v, dist: progress(rival.lap, rival.s, L), pit: rival.pit }] : [];
  const me = session?.entries.find(e => e.player);
  const finishing = session ? (session.race ? session.winnerLaps !== null : session.clock >= session.duration)
    : !!race && race.rivalTime !== null && race.time === null;
  for (const e of stepRules(rules, {
    race: !!(session?.race || race), length: L, lap: timer.lap, car, others, dist: me ? me.dist : progress(timer.lap, car.s, L), finishing, wet: water > 0, verdict,
  }, dt)) announce(e);
}
function showFlag(racing) {
  const flag = racing ? rules.flag : null;
  $('flag').hidden = !flag;
  if (flag) {
    $('flagcloth').className = flag;
    $('flagname').textContent = FLAGS[flag].name;
  }
  const count = rules.warnings ? `AVISOS ${Math.min(rules.warnings, LIMIT)}/${LIMIT}` : '';
  $('strikes').textContent = [count, rules.penalty ? `PUNIÇÃO +${rules.penalty} s` : ''].filter(Boolean).join(' · ');
  $('strikes').hidden = !$('strikes').textContent;
  flagPanels.update(flag, car.s);
}

function simulate(input, seconds) {
  accumulator += seconds;
  while (accumulator >= STEP && state === 'drive') {
    accumulator -= STEP;
    drive(input, STEP);
    wear(input, STEP);
    const best = timer.best;
    // saiu da pista: só pune se ganhar tempo até o ponto final do trecho
    const seen = limits.step(car, STEP, car.inPit);
    if (seen?.left) hud.say('SAIU DA PISTA · COMPARANDO ATÉ O PONTO FINAL', 'warn', 2);
    const verdict = seen?.verdict ? seen : null;
    stepTimer(timer, car, track, STEP, verdict);
    control(STEP, verdict);
    if (race) onlineStep(STEP);
    if (!session) {
      if (timer.best !== best) localStorage.setItem(BEST_KEY, timer.best);
      continue;
    }
    if (!session.race) car.overtakeReady = false;
    session.surface = surface;
    stepSession(session, track, STEP, car);
    const me = session.entries.find(e => e.player);
    if (session.race) {
      if (me.done) endSession();
    } else if (session.clock >= session.duration && (me.done || me.lapStart === null || me.lapStart > session.duration)) {
      endSession();
    }
  }
}

// real: tempo de relógio, para a largada não arrastar quando há poucos quadros
function tick(dt, real = dt) {
  if (state === 'lights') {
    countdown += real;
    const n = Math.min(5, Math.floor(countdown / 0.8) + 1);
    $('lights').hidden = false;
    if (n > lit) sound?.blip({ freq: 660, type: 'square', volume: 0.12, length: 0.18 });
    lit = n;
    [...$('lights').children].forEach((l, i) => l.classList.toggle('on', i < n));
    if (countdown > 5) {
      state = 'drive'; $('lights').hidden = true;
      sound?.blip({ freq: 1320, type: 'square', volume: 0.15, length: 0.5 });
    }
  } else {
    $('lights').hidden = true;
  }
  if (state === 'drive') { readPadMode(); simulate(lastInput = readInput(), dt); }
  updateSound(dt);
  updateCarMesh(mesh, car, dt);
  setCompound(mesh, car.tyre.compound);
  setDetail(mesh, $('mesh').value !== 'simple');
  updateBots(dt);
  updateRival(dt);
  updateCamera(dt);
  // dentro do carro os de trás aparecem nos retrovisores, então ninguém é descartado
  carBatch.sync(botMeshes.values(), camera, inCockpit() || Math.abs(yaw) > 0.3);
  clouds.update(dt);
  reflections.follow(car);
  rubber.update(dt);
  const racing = state === 'drive' || state === 'lights', nearPit = relative(car.s, track.length) > PIT.entry - 250 && relative(car.s, track.length) < PIT.exit;
  guides.line.visible = false;
  guides.update({
    car, mode: racing ? $('guide').value : 'off', pit: racing && (pitRequest || (car.visit.inLane && $('guide').value !== 'off')),
    grip: gripFactor(car.tyre, water) * (car.damageFx?.grip ?? 1), box: playerBox(), showBox: racing && nearPit,
  });
  debris.update(dt);
  showFlag(racing);
  effects.volume.floor = car.y;
  rain.update(dt, camera.position, Math.sin(car.heading) * car.v, Math.cos(car.heading) * car.v);
  emitParticles(dt);
  updatePaint(dt);
  trackside.update(renderer, mesh, dt, camera.position,
    `${team.name.toUpperCase()}  ·  VOLTA ${Math.max(1, timer.lap)}  ·  ${Math.round(Math.abs(car.v) * 3.6)} KM/H`, [reflections.mirror]);
  shadows.update(camera, sunOffset);
  if (state === 'lights' || state === 'drive') {
    updateHud();
    towerClock += dt;
    if (towerClock > 0.25) { towerClock = 0; updateTower(); }
  }
  // motion blur só com o carro na pista; os carros mais próximos entram na máscara
  const moving = state === 'drive' ? [mesh, ...[rivalMesh, ...botMeshes.values()].filter(m => m?.visible)
    .sort((a, b) => a.position.distanceToSquared(camera.position) - b.position.distanceToSquared(camera.position))] : [];
  if (inCockpit()) mirrors.render(mesh, [reflections.mirror]);
  effects.render(dt, moving);
}

let previous = performance.now();
renderer.setAnimationLoop(() => {
  const now = performance.now();
  const elapsed = (now - previous) / 1000;
  tick(Math.min(elapsed, 0.1), Math.min(elapsed, 1));
  previous = now;
});

/* ---------- online: 2 jogadores ---------- */
let rivalMesh = null, rivalTeam = 0, netBusy = false;
const netSay = text => { $('netstate').textContent = text; };
const net = createLink(globalThis.Peer, {
  onStatus: text => { netSay(text); netButtons(); },
  onOpen: () => { netSay(net.role === 'host' ? 'Adversário conectado! Aperte LARGAR CORRIDA.' : 'Conectado! Escolha sua equipe e espere a largada.'); hello(); sendSetup(); netButtons(); },
  onClose: () => {
    if (race) { hud.say('O ADVERSÁRIO SAIU', 'warn', 4); race.gone = true; race.rival.seen = false; }
    netButtons();
  },
  onData: onMessage,
});

function netButtons() {
  const inRoom = !!net.role, guest = net.role === 'guest';
  $('nethost').hidden = $('netjoin').hidden = inRoom;
  $('netcode').disabled = inRoom;
  if (inRoom) $('netcode').value = net.code;
  $('netleave').hidden = !inRoom;
  $('netgo').hidden = !(net.role === 'host' && net.connected);
  $('start').hidden = inRoom;
  $('resume').hidden = inRoom || !weekend;
  $('track').disabled = inRoom;
  for (const id of ['weather', 'laps', 'format']) $(id).disabled = guest;
}

const hello = () => net.send({ t: 'hello', team: TEAMS.indexOf(team) });
const sendSetup = () => { if (net.role === 'host') net.send({ t: 'setup', track: TRACK_ID, weather: $('weather').value, laps: Number($('laps').value) }); };
$('laps').addEventListener('change', sendSetup);
$('weather').addEventListener('change', sendSetup);

function onMessage(m) {
  if (m.t === 'hello') {
    const i = TEAMS[m.team] ? m.team : 0;
    if (rivalMesh && i !== rivalTeam) { scene.remove(rivalMesh); rivalMesh = null; }
    rivalTeam = i;
    if (race) race.team = i;
  } else if (m.t === 'setup' && net.role === 'guest') {
    if (m.track !== TRACK_ID && [...$('track').options].some(o => o.value === m.track)) {
      // outra pista: recarrega nela e volta para a sala
      sessionStorage.setItem('f1_net_join', net.code);
      localStorage.setItem('f1_2026_track', m.track);
      netSay('Carregando a pista do dono da sala...');
      net.leave();
      setTimeout(() => location.reload(), 300);
      return;
    }
    if ([...$('laps').options].some(o => Number(o.value) === m.laps)) $('laps').value = String(m.laps);
    if (WEATHERS[m.weather] && m.weather !== $('weather').value) {
      if (race) toMenu();
      $('weather').value = m.weather;
      $('weather').onchange();
    }
  } else if (m.t === 'ping') net.send({ t: 'pong', at: m.at });
  else if (m.t === 'pong') {
    // o dono larga meia ida-e-volta depois, para os dois verem as luzes juntos
    const delay = Math.min(1000, Math.max(0, (performance.now() - m.at) / 2));
    setTimeout(() => { netBusy = false; if (net.connected) startRace(); }, delay);
  } else if (m.t === 'go' && net.role === 'guest') startRace();
  else if (m.t === 's' && race) receive(race.rival, m, COMPOUNDS);
  else if (m.t === 'fin' && race && Number.isFinite(m.time)) { race.rivalTime = m.time; result(); }
  else if (m.t === 'quit' && race) { hud.say('O ADVERSÁRIO SAIU DA CORRIDA', 'warn', 4); race.gone = true; race.rival.seen = false; }
}

function startRace() {
  endRace();
  session = null;
  hideBots();
  race = { laps: Number($('laps').value), team: rivalTeam, rival: createRival(), clock: 0, send: 0, penalty: 0, time: null, rivalTime: null, gone: false, touch: {} };
  start();
  // grid: o dono da sala larga na frente, à esquerda; o convidado logo atrás, à direita
  const slot = net.role === 'host' ? 0 : 1;
  const spot = createCar(track, -9 - slot * 8), p = track.samples[spot.index], lat = slot ? 2.8 : -2.8;
  Object.assign(car, { x: p.x + p.nx * lat, z: p.z + p.nz * lat, y: p.y, heading: p.heading, course: p.heading, index: spot.index, s: spot.s, lateral: lat });
  car.raceLaps = race.laps;
  timer.best = null;
  camPos.set(car.x - Math.sin(car.heading) * 6.5, car.y + 2.3, car.z - Math.cos(car.heading) * 6.5);
  $('tower').hidden = false;
  onlineTower();
}

function endRace() {
  race = null;
  if (rivalMesh) rivalMesh.visible = false;
}

function onlineStep(dt) {
  race.clock += dt;
  bump(car, race.rival, track, race.touch, dt);
  if (race.time === null && timer.lap > race.laps) {
    race.time = race.clock + race.penalty;
    net.send({ t: 'fin', time: race.time });
    result();
  }
}

function result() {
  const mine = race.time, theirs = race.rivalTime;
  let text;
  if (mine !== null && theirs !== null) text = `${mine <= theirs ? 'VOCÊ VENCEU!' : 'O RIVAL VENCEU'}  ${formatTime(mine)} x ${formatTime(theirs)}`;
  else if (mine !== null) text = race.gone ? `VOCÊ CHEGOU  ${formatTime(mine)}` : `VOCÊ CHEGOU  ${formatTime(mine)} · esperando o rival`;
  else text = 'O RIVAL JÁ CHEGOU';
  hud.say(text, mine !== null && (theirs === null || mine <= theirs) ? 'good' : 'warn', 8);
  netSay(`${text} · Esc volta ao menu`);
}

// manda onde está e desenha o carro do outro
function updateRival(dt) {
  if (!race) { if (rivalMesh) rivalMesh.visible = false; return; }
  race.send += dt;
  if (race.send >= SEND_EVERY) { race.send = 0; net.send(snapshot(car, timer.lap)); }
  const r = race.rival;
  if (race.gone) { if (rivalMesh) rivalMesh.visible = false; return; }
  stepRival(r, track, dt);
  if (!r.seen) return;
  if (!rivalMesh) { rivalMesh = buildCar(TEAMS[race.team]); scene.add(rivalMesh); }
  rivalMesh.visible = true;
  r.tyre = { compound: r.compound, temp: 90 };
  updateCarMesh(rivalMesh, r, dt);
  setCompound(rivalMesh, r.compound);
  setDetail(rivalMesh, $('mesh').value !== 'simple' && rivalMesh.position.distanceToSquared(camera.position) < 40 ** 2);
}

function onlineTower() {
  const L = track.length, mine = progress(timer.lap, car.s, L), theirs = progress(race.rival.lap, race.rival.s, L);
  const done = race.time !== null && race.rivalTime !== null;
  const first = done ? race.time <= race.rivalTime : race.time !== null || (race.rivalTime === null && (mine >= theirs || !race.rival.seen));
  const gap = Math.abs(mine - theirs) / Math.max(car.v, 40);
  const row = (me, lead) => {
    const tyre = COMPOUNDS[me ? car.tyre.compound : race.rival.compound], c = TEAMS[me ? TEAMS.indexOf(team) : race.team].c1;
    return {
      me, code: me ? 'VOCÊ' : race.gone ? 'SAIU' : 'RIVAL', color: '#' + c.toString(16).padStart(6, '0'), pit: me ? !!car.inPit : race.rival.pit,
      gap: lead ? 'LÍDER' : `+${done ? Math.abs(race.time - race.rivalTime).toFixed(3) : gap.toFixed(1)}`,
      tyre: tyre.letter, tyreColor: '#' + tyre.color.toString(16).padStart(6, '0'),
    };
  };
  const lap = Math.max(1, Math.min(race.laps, Math.max(timer.lap, race.rival.lap)));
  lastPosition = first ? 1 : 2;
  hud.tower(`ONLINE · VOLTA ${lap}/${race.laps}`, first ? [row(true, true), row(false, false)] : [row(false, true), row(true, false)]);
}

$('nethost').onclick = () => {
  if (!globalThis.Peer) return netSay('O jogo online não carregou.');
  net.host();
  netButtons();
};
$('netjoin').onclick = () => {
  const code = cleanCode($('netcode').value);
  if (!globalThis.Peer) return netSay('O jogo online não carregou.');
  if (code.length !== 5) return netSay('Digite o código de 5 letras da sala.');
  net.join(code);
  netButtons();
};
$('netleave').onclick = () => { net.leave(); netSay('Você saiu da sala.'); netButtons(); };
$('netgo').onclick = () => {
  if (netBusy) return;
  netBusy = true;
  setTimeout(() => { netBusy = false; }, 3000);
  ensureAudio();
  sendSetup();
  net.send({ t: 'go' });
  net.send({ t: 'ping', at: performance.now() });
};
// entrando de novo depois de carregar a pista do dono da sala
const pending = sessionStorage.getItem('f1_net_join');
if (pending) {
  sessionStorage.removeItem('f1_net_join');
  $('netcode').value = pending;
  $('netjoin').onclick();
}
// no campo do código as teclas são texto, não comandos
$('netcode').addEventListener('keydown', e => { e.stopPropagation(); if (e.key === 'Enter') $('netjoin').onclick(); });

// clique e largada dos botões do menu
addEventListener('click', e => {
  const button = e.target.closest?.('button');
  if (!button || button.closest('#teams')) return;
  ensureAudio();
  sound.extraVolume(muted ? 0 : 1);
  sound.sfx.play(['start', 'drive', 'netgo', 'resume'].includes(button.id) ? 'start' : 'click');
});

// escolha do acabamento
for (const [id, f] of Object.entries(FINISHES)) {
  const o = document.createElement('option');
  o.value = id;
  o.textContent = f.name;
  $('paint').appendChild(o);
}
$('paint').value = finish;
$('paintabout').textContent = finishOf(finish).about;
$('paint').onchange = () => {
  finish = $('paint').value;
  localStorage.setItem('f1_2026_paint', finish);
  $('paintabout').textContent = finishOf(finish).about;
  setTeam(team);
  reset();
};

// ganchos para teste
window.F1 = { scene, camera, terrain, get session() { return session; }, get effects() { return effects; }, get weekend() { return weekend; }, get car() { return car; }, get timer() { return timer; }, get state() { return state; }, get race() { return race; }, get rival() { return rivalMesh; }, net, track, createAudio, tick, simulate, start, renderer };
