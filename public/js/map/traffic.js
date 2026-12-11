/* =========================================================
   UBIMAP — Capa de tránsito
   · Sentido de las vías: flechas sobre las calles de un solo sentido
     (teselas vectoriales de OpenFreeMap / OpenStreetMap).
   · Semáforos, rompemuelles, PARE, ceda el paso, cruces peatonales,
     paraderos, cámaras, mini rotondas y límites de velocidad
     (OpenStreetMap vía Overpass, por zonas de ~1 km que se guardan).
   · Señales detectadas en fotos de calle (Mapillary, si hay token).
   ========================================================= */
const TRF = {
  on: JSON.parse(localStorage.getItem('ubm-trf') || 'null') || { oneway: true, signal: true, bump: true, stop: true },
  pts: new Map(), lines: new Map(), cells: new Set(), pending: new Set(), loading: false, err: false, timer: null,
};
const TRF_CELL = 0.01; // ~1.1 km
const TRF_MINZ = 14.5;
const TRF_SERVERS = ['https://maps.mail.ru/osm/tools/overpass/api/interpreter', 'https://overpass-api.de/api/interpreter', 'https://overpass.kumi.systems/api/interpreter'];

const TRF_ITEMS = [
  { id: 'oneway', name: 'Sentido de las vías', desc: 'Morada → = un solo sentido · Verde ↔ = doble sentido. Clic en una calle para ver su sentido' },
  { id: 'signal', name: 'Semáforos', desc: 'Intersecciones y cruces con semáforo' },
  { id: 'bump', name: 'Rompemuelles / gibas', desc: 'Reductores de velocidad, resaltos y mesetas' },
  { id: 'stop', name: 'PARE y Ceda el paso', desc: 'Señales de prioridad en cruces' },
  { id: 'crossing', name: 'Cruces peatonales', desc: 'Pasos de cebra y cruces marcados' },
  { id: 'bus', name: 'Paraderos', desc: 'Paradas de buses y combis' },
  { id: 'camera', name: 'Cámaras de velocidad', desc: 'Fotopapeletas y radares fijos' },
  { id: 'roundabout', name: 'Rotondas / óvalos', desc: 'Mini rotondas y óvalos' },
  { id: 'speed', name: 'Límite de velocidad', desc: 'Velocidad máxima registrada en la vía' },
  { id: 'mly', name: 'Señales vistas en fotos', desc: 'Detectadas por Mapillary en imágenes de calle', needs: 'mly' },
];
const TRF_OSM = ['signal', 'bump', 'stop', 'crossing', 'bus', 'camera', 'roundabout', 'speed'];
const BUMP_ES = { bump: 'Rompemuelle', hump: 'Giba', table: 'Meseta / resalto', cushion: 'Cojín reductor', rumble_strip: 'Bandas sonoras', dip: 'Badén', chicane: 'Chicana', choker: 'Estrechamiento', yes: 'Reductor de velocidad' };

/* ---------------- Íconos dibujados en canvas ---------------- */
function trfCanvas(w, h, draw) {
  const r = 2, c = document.createElement('canvas');
  c.width = w * r; c.height = h * r;
  const g = c.getContext('2d'); g.scale(r, r); draw(g, w, h);
  return c;
}
function trfRR(g, x, y, w, h, rad) { g.beginPath(); g.roundRect(x, y, w, h, rad); }
const TRF_ICONS = {
  arrow: [26, 14, (g) => {
    g.beginPath(); g.moveTo(2, 4.5); g.lineTo(15, 4.5); g.lineTo(15, 1); g.lineTo(24, 7); g.lineTo(15, 13); g.lineTo(15, 9.5); g.lineTo(2, 9.5); g.closePath();
    g.fillStyle = '#4338ca'; g.fill(); g.lineWidth = 1.6; g.strokeStyle = '#fff'; g.stroke();
  }],
  arrow2: [30, 14, (g) => {
    g.beginPath(); g.moveTo(1, 7); g.lineTo(8.5, 1); g.lineTo(8.5, 4.5); g.lineTo(21.5, 4.5); g.lineTo(21.5, 1); g.lineTo(29, 7); g.lineTo(21.5, 13); g.lineTo(21.5, 9.5); g.lineTo(8.5, 9.5); g.lineTo(8.5, 13); g.closePath();
    g.fillStyle = '#16a34a'; g.fill(); g.lineWidth = 1.6; g.strokeStyle = '#fff'; g.stroke();
  }],
  signal: [16, 30, (g) => {
    trfRR(g, 1.5, 1.5, 13, 27, 4); g.fillStyle = '#111827'; g.fill(); g.lineWidth = 1.5; g.strokeStyle = '#fff'; g.stroke();
    [['#ef4444', 7.5], ['#facc15', 15], ['#22c55e', 22.5]].forEach(([c, y]) => { g.beginPath(); g.arc(8, y, 3.2, 0, 7); g.fillStyle = c; g.fill(); });
  }],
  bump: [26, 26, (g) => {
    g.beginPath(); g.moveTo(13, 1.5); g.lineTo(24.5, 13); g.lineTo(13, 24.5); g.lineTo(1.5, 13); g.closePath();
    g.fillStyle = '#facc15'; g.fill(); g.lineWidth = 1.8; g.strokeStyle = '#111827'; g.stroke();
    g.beginPath(); g.moveTo(6.5, 16); g.lineTo(9, 16); g.quadraticCurveTo(13, 7.5, 17, 16); g.lineTo(19.5, 16); g.lineWidth = 2.2; g.stroke();
  }],
  stop: [26, 26, (g) => {
    g.beginPath(); for (let i = 0; i < 8; i++) { const a = Math.PI / 8 + i * Math.PI / 4; g.lineTo(13 + 11.8 * Math.cos(a), 13 + 11.8 * Math.sin(a)); } g.closePath();
    g.fillStyle = '#dc2626'; g.fill(); g.lineWidth = 1.6; g.strokeStyle = '#fff'; g.stroke();
    g.fillStyle = '#fff'; g.font = 'bold 7.5px system-ui, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('PARE', 13, 13.5);
  }],
  yield: [26, 24, (g) => {
    g.beginPath(); g.moveTo(1.5, 2); g.lineTo(24.5, 2); g.lineTo(13, 22.5); g.closePath();
    g.fillStyle = '#fff'; g.fill(); g.lineWidth = 3; g.strokeStyle = '#dc2626'; g.stroke();
  }],
  crossing: [20, 20, (g) => {
    trfRR(g, 1, 1, 18, 18, 4); g.fillStyle = '#1d4ed8'; g.fill(); g.lineWidth = 1.2; g.strokeStyle = '#fff'; g.stroke();
    g.fillStyle = '#fff'; for (let i = 0; i < 4; i++) g.fillRect(4.5 + i * 3, 5, 1.8, 10);
  }],
  bus: [24, 24, (g) => {
    trfRR(g, 1.5, 1.5, 21, 21, 5); g.fillStyle = '#0f766e'; g.fill(); g.lineWidth = 1.5; g.strokeStyle = '#fff'; g.stroke();
    g.fillStyle = '#fff'; trfRR(g, 6, 5.5, 12, 11, 2.5); g.fill();
    g.fillStyle = '#0f766e'; g.fillRect(7.5, 7.5, 9, 4);
    g.fillStyle = '#fff'; g.beginPath(); g.arc(8.5, 18, 1.6, 0, 7); g.arc(15.5, 18, 1.6, 0, 7); g.fill();
  }],
  camera: [24, 24, (g) => {
    g.beginPath(); g.arc(12, 12, 10.5, 0, 7); g.fillStyle = '#7c3aed'; g.fill(); g.lineWidth = 1.5; g.strokeStyle = '#fff'; g.stroke();
    g.fillStyle = '#fff'; trfRR(g, 5.5, 8, 13, 9, 2); g.fill(); g.fillRect(9, 6.3, 5, 2.5);
    g.beginPath(); g.arc(12, 12.5, 2.6, 0, 7); g.fillStyle = '#7c3aed'; g.fill();
  }],
  roundabout: [24, 24, (g) => {
    g.beginPath(); g.arc(12, 12, 10.5, 0, 7); g.fillStyle = '#2563eb'; g.fill(); g.lineWidth = 1.5; g.strokeStyle = '#fff'; g.stroke();
    g.strokeStyle = '#fff'; g.lineWidth = 2; g.beginPath(); g.arc(12, 12, 5, -2.6, 2.2); g.stroke();
    g.fillStyle = '#fff'; g.beginPath(); g.moveTo(9.5, 18.5); g.lineTo(5.5, 15.5); g.lineTo(10.5, 14); g.fill();
  }],
  speed: [26, 26, (g) => {
    g.beginPath(); g.arc(13, 13, 11.3, 0, 7); g.fillStyle = '#fff'; g.fill(); g.lineWidth = 3; g.strokeStyle = '#dc2626'; g.stroke();
  }],
};
function trfIcons(map) {
  for (const [k, [w, h, draw]] of Object.entries(TRF_ICONS)) {
    if (map.hasImage(`trf-${k}`)) continue;
    const c = trfCanvas(w, h, draw);
    map.addImage(`trf-${k}`, c.getContext('2d').getImageData(0, 0, c.width, c.height), { pixelRatio: 2 });
  }
}
const trfIconURL = (k) => { const [w, h, d] = TRF_ICONS[k]; return trfCanvas(w, h, d).toDataURL(); };

/* ---------------- Capas ---------------- */
const TRF_DIR = ['ubm-trf-dirhit', 'ubm-trf-oneway-line', 'ubm-trf-twoway', 'ubm-trf-oneway'];
const TRF_ROADS = ['motorway', 'trunk', 'primary', 'secondary', 'tertiary', 'minor', 'service', 'busway', 'raceway'];
/* Sentido de TODAS las vías: flecha morada = un solo sentido; flecha verde doble = doble sentido */
function trfAddDir(map, before = trfBefore(map)) {
  if (map.getLayer('ubm-trf-oneway')) return;
  trfIcons(map); svEnsureTiles(map);
  const isOw = ['any', ['==', ['get', 'oneway'], 1], ['==', ['get', 'oneway'], -1]];
  const road = ['in', ['get', 'class'], ['literal', TRF_ROADS]];
  const L = { type: 'symbol', source: 'ubm-sv-omt', 'source-layer': 'transportation', minzoom: 14 };
  const size = ['interpolate', ['linear'], ['zoom'], 14, .6, 17, 1, 19, 1.25];
  map.addLayer({ id: 'ubm-trf-dirhit', type: 'line', source: 'ubm-sv-omt', 'source-layer': 'transportation', minzoom: 14, filter: road, paint: { 'line-opacity': 0, 'line-width': 16 } }, before);
  map.addLayer({ id: 'ubm-trf-oneway-line', type: 'line', source: 'ubm-sv-omt', 'source-layer': 'transportation', minzoom: 14, filter: ['all', road, isOw],
    layout: { 'line-cap': 'round' }, paint: { 'line-color': '#6366f1', 'line-opacity': .28, 'line-width': ['interpolate', ['linear'], ['zoom'], 14, 3, 18, 10] } }, before);
  map.addLayer({ ...L, id: 'ubm-trf-twoway', filter: ['all', road, ['!', isOw]],
    layout: { 'symbol-placement': 'line', 'symbol-spacing': ['interpolate', ['linear'], ['zoom'], 14, 90, 18, 150], 'icon-image': 'trf-arrow2',
      'icon-rotation-alignment': 'map', 'icon-allow-overlap': true, 'icon-ignore-placement': true, 'icon-size': size } }, before);
  map.addLayer({ ...L, id: 'ubm-trf-oneway', filter: ['all', road, isOw],
    layout: { 'symbol-placement': 'line', 'symbol-spacing': ['interpolate', ['linear'], ['zoom'], 14, 70, 18, 110], 'icon-image': 'trf-arrow',
      'icon-rotate': ['case', ['==', ['get', 'oneway'], -1], 180, 0], 'icon-rotation-alignment': 'map', 'icon-allow-overlap': true, 'icon-ignore-placement': true, 'icon-size': size } }, before);
}
function trfRemoveDir(map) { for (const l of TRF_DIR) if (map.getLayer(l)) map.removeLayer(l); }
/* Al trazar rutas o repartos el sentido se muestra solo, aunque la capa esté apagada */
function trfShowDir(on) {
  const map = S.map; if (!map || !S.styleReady) return;
  TRF.dirForced = on;
  const keep = TRF.active && TRF.on.oneway;
  if (on) { trfAddDir(map); if (!keep && map.getZoom() < 14) toast('Acércate para ver el sentido de cada calle mientras trazas', 'info'); }
  else if (!keep) trfRemoveDir(map);
}
const TRF_LAYERS = [...TRF_DIR, 'ubm-trf-speed', 'ubm-trf-pts', 'ubm-trf-mly', 'ubm-trf-mly-lbl'];
function trfBefore(map) { return map.getLayer('ubm-sv-street') ? 'ubm-sv-street' : map.getStyle().layers.find((l) => l.id.startsWith('ubm-') && !l.id.startsWith('ubm-ov') && !l.id.startsWith('ubm-roads') && !l.id.startsWith('ubm-sv-omt'))?.id; }
function trfAddLayers(map) {
  if (!map.getStyle()) return;
  trfIcons(map);
  if (!map.getSource('ubm-trf')) map.addSource('ubm-trf', { type: 'geojson', data: trfFC('pts') });
  if (!map.getSource('ubm-trf-l')) map.addSource('ubm-trf-l', { type: 'geojson', data: trfFC('lines') });
  const before = trfBefore(map);
  if (TRF.on.oneway) trfAddDir(map, before);
  if (!map.getLayer('ubm-trf-speed')) map.addLayer({ id: 'ubm-trf-speed', type: 'symbol', source: 'ubm-trf-l', minzoom: 15, filter: ['==', ['get', 'kind'], 'speed'],
    layout: { visibility: TRF.on.speed ? 'visible' : 'none', 'symbol-placement': 'line', 'symbol-spacing': 320, 'icon-image': 'trf-speed', 'icon-rotation-alignment': 'viewport',
      'text-field': ['get', 'v'], 'text-font': ['Noto Sans Bold'], 'text-size': 10, 'text-rotation-alignment': 'viewport', 'icon-size': ['interpolate', ['linear'], ['zoom'], 15, .8, 18, 1] },
    paint: { 'text-color': '#111827' } }, before);
  if (!map.getLayer('ubm-trf-pts')) map.addLayer({ id: 'ubm-trf-pts', type: 'symbol', source: 'ubm-trf', minzoom: 14,
    filter: trfPtsFilter(),
    layout: { 'icon-image': ['concat', 'trf-', ['get', 'icon']], 'icon-allow-overlap': ['step', ['zoom'], false, 17, true],
      'icon-size': ['interpolate', ['linear'], ['zoom'], 14, .6, 16, .85, 18, 1.05],
      'symbol-sort-key': ['match', ['get', 'kind'], 'signal', 1, 'stop', 2, 'bump', 3, 'camera', 4, 'roundabout', 5, 'bus', 6, 9] } }, before);
  trfMlyLayers(map, before);
}
function trfPtsFilter() {
  const kinds = TRF_OSM.filter((k) => k !== 'speed' && TRF.on[k]);
  return ['all', ['in', ['get', 'kind'], ['literal', kinds.length ? kinds : ['-']]], ['any', ['!=', ['get', 'kind'], 'crossing'], ['>=', ['zoom'], 16]]];
}
function trfMlyLayers(map, before) {
  const T = S.cfg?.mapillaryToken;
  if (!TRF.on.mly || !T || map.getLayer('ubm-trf-mly')) return;
  const q = `?access_token=${encodeURIComponent(T)}`;
  if (!map.getSource('ubm-trf-mlys')) map.addSource('ubm-trf-mlys', { type: 'vector', tiles: [`https://tiles.mapillary.com/maps/vtp/mly_map_feature_traffic_sign/2/{z}/{x}/{y}${q}`], minzoom: 14, maxzoom: 14 });
  const val = ['get', 'value'];
  map.addLayer({ id: 'ubm-trf-mly', type: 'circle', source: 'ubm-trf-mlys', 'source-layer': 'traffic_sign', minzoom: 15,
    paint: { 'circle-radius': ['interpolate', ['linear'], ['zoom'], 15, 3.5, 18, 7], 'circle-stroke-color': '#fff', 'circle-stroke-width': 1.5,
      'circle-color': ['case', ['in', 'regulatory--', val], '#dc2626', ['in', 'warning--', val], '#f59e0b', ['in', 'information--', val], '#2563eb', ['in', 'complementary--', val], '#64748b', '#0f172a'] } }, before);
  map.addLayer({ id: 'ubm-trf-mly-lbl', type: 'symbol', source: 'ubm-trf-mlys', 'source-layer': 'traffic_sign', minzoom: 17.5,
    layout: { 'text-field': trfMlyExpr(), 'text-font': ['Noto Sans Regular'], 'text-size': 10, 'text-offset': [0, 1.2], 'text-anchor': 'top', 'text-optional': true },
    paint: { 'text-color': '#7f1d1d', 'text-halo-color': '#fff', 'text-halo-width': 1.4 } }, before);
}
function trfRemoveLayers(map) {
  for (const l of TRF_LAYERS) if (map.getLayer(l)) map.removeLayer(l);
  if (map.getSource('ubm-trf-mlys')) map.removeSource('ubm-trf-mlys');
}
/* Señales de Mapillary: nombre legible en español */
const MLY_SIGNS = [
  [/maximum-speed-limit-(\d+)/, (m) => `Máx. ${m[1]} km/h`], [/minimum-speed-limit-(\d+)/, (m) => `Mín. ${m[1]} km/h`],
  [/regulatory--stop/, 'PARE'], [/regulatory--yield/, 'Ceda el paso'], [/no-entry/, 'Prohibido el paso'], [/one-way-(left|right|straight)/, 'Sentido único'],
  [/no-parking|no-stopping/, 'No estacionar'], [/no-left-turn/, 'No voltear a la izquierda'], [/no-right-turn/, 'No voltear a la derecha'], [/no-u-turn/, 'No dar vuelta en U'],
  [/no-overtaking/, 'No adelantar'], [/keep-right/, 'Conserve su derecha'], [/turn-left|go-straight-or-turn|turn-right/, 'Giro obligatorio'], [/roundabout/, 'Rotonda'],
  [/pedestrians-crossing|crosswalk/, 'Cruce peatonal'], [/school-zone|children/, 'Zona escolar'], [/road-bump|uneven-road|speed-bump/, 'Rompemuelle'],
  [/traffic-signals/, 'Semáforo adelante'], [/curve/, 'Curva'], [/junction|intersection/, 'Intersección'], [/parking/, 'Estacionamiento'],
  [/bus-stop/, 'Paradero'], [/hospital/, 'Hospital'], [/pedestrian/, 'Peatones'], [/bicycle/, 'Ciclovía / bicicletas'], [/railroad|level-crossing/, 'Cruce de tren'],
];
function trfMlyName(v = '') {
  for (const [re, t] of MLY_SIGNS) { const m = v.match(re); if (m) return typeof t === 'function' ? t(m) : t; }
  return v.startsWith('regulatory') ? 'Señal reglamentaria' : v.startsWith('warning') ? 'Señal preventiva' : v.startsWith('information') ? 'Señal informativa' : 'Señal de tránsito';
}
function trfMlyExpr() {
  const v = ['get', 'value'];
  const pairs = [['regulatory--stop', 'PARE'], ['regulatory--yield', 'Ceda el paso'], ['no-entry', 'Prohibido el paso'], ['one-way', 'Sentido único'],
    ['no-parking', 'No estacionar'], ['no-stopping', 'No estacionar'], ['no-left-turn', 'No voltear izq.'], ['no-right-turn', 'No voltear der.'], ['no-u-turn', 'No vuelta en U'],
    ['pedestrians-crossing', 'Cruce peatonal'], ['road-bump', 'Rompemuelle'], ['uneven-road', 'Rompemuelle'], ['school-zone', 'Zona escolar'], ['children', 'Zona escolar'],
    ['traffic-signals', 'Semáforo adelante'], ['roundabout', 'Rotonda'], ['bus-stop', 'Paradero']];
  const e = ['case', ['in', 'maximum-speed-limit-', v],
    ['concat', 'Máx. ', ['slice', v, ['+', ['index-of', 'limit-', v], 6], ['index-of', '--', v, ['+', ['index-of', 'limit-', v], 6]]]]];
  for (const [k, t] of pairs) e.push(['in', k, v], t);
  e.push('');
  return e;
}

/* ---------------- Datos de OpenStreetMap (Overpass) ---------------- */
function trfFC(which) { return { type: 'FeatureCollection', features: [...TRF[which].values()] }; }
const trfCellKey = (x, y) => `${x}:${y}`;
function trfMissingCells(map) {
  const b = map.getBounds(), out = [];
  const x0 = Math.floor(b.getWest() / TRF_CELL), x1 = Math.floor(b.getEast() / TRF_CELL), y0 = Math.floor(b.getSouth() / TRF_CELL), y1 = Math.floor(b.getNorth() / TRF_CELL);
  for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) { const k = trfCellKey(x, y); if (!TRF.cells.has(k) && !TRF.pending.has(k)) out.push([x, y, k]); }
  return out;
}
function trfKind(t) {
  if (t.traffic_calming && t.traffic_calming !== 'no' && t.traffic_calming !== 'island') return 'bump';
  switch (t.highway) {
    case 'traffic_signals': return 'signal';
    case 'stop': return 'stop';
    case 'give_way': return 'stop';
    case 'crossing': return t.crossing === 'no' ? null : 'crossing';
    case 'bus_stop': return 'bus';
    case 'speed_camera': return 'camera';
    case 'mini_roundabout': case 'turning_circle': return t.highway === 'mini_roundabout' ? 'roundabout' : null;
  }
  if (t.junction === 'roundabout' || t.junction === 'circular') return 'roundabout';
  return null;
}
async function trfOverpass(bb) {
  const box = `(${bb.join(',')})`;
  const q = `[out:json][timeout:25];(
node["highway"~"^(traffic_signals|stop|give_way|crossing|bus_stop|speed_camera|mini_roundabout)$"]${box};
node["traffic_calming"]${box};way["traffic_calming"]${box};
way["junction"~"^(roundabout|circular)$"]${box};
${TRF.on.speed ? `way["highway"]["maxspeed"]${box};` : ''}
);out tags geom;`;
  const body = `data=${encodeURIComponent(q)}`;
  const ask = (u) => fetch(u, { method: 'POST', body, headers: { 'Content-Type': 'application/x-www-form-urlencoded' } }).then(async (r) => {
    if (!r.ok) throw new Error(r.status);
    const j = await r.json();
    if (!Array.isArray(j.elements)) throw new Error('sin datos');
    return j;
  });
  return Promise.any(TRF_SERVERS.map(ask));
}
function trfIngest(j) {
  for (const e of j.elements) {
    const t = e.tags || {};
    if (e.type === 'way' && t.maxspeed && !t.junction && !t.traffic_calming) {
      const v = parseInt(t.maxspeed, 10);
      if (!v || !e.geometry) continue;
      TRF.lines.set(e.id, { type: 'Feature', properties: { kind: 'speed', v: String(v), name: t.name || '' }, geometry: { type: 'LineString', coordinates: e.geometry.map((p) => [p.lon, p.lat]) } });
      continue;
    }
    const kind = trfKind(t);
    if (!kind) continue;
    let c;
    if (e.type === 'node') c = [e.lon, e.lat];
    else if (e.geometry?.length) {
      if (kind === 'roundabout') { // centro del óvalo
        const xs = e.geometry.map((p) => p.lon), ys = e.geometry.map((p) => p.lat);
        c = [(Math.min(...xs) + Math.max(...xs)) / 2, (Math.min(...ys) + Math.max(...ys)) / 2];
      } else { const p = e.geometry[Math.floor(e.geometry.length / 2)]; c = [p.lon, p.lat]; }
    } else continue;
    const icon = kind === 'stop' && t.highway === 'give_way' ? 'yield' : kind;
    TRF.pts.set(`${e.type[0]}${e.id}`, { type: 'Feature', properties: { kind, icon, id: e.id, type: e.type,
      sub: t.traffic_calming || t.crossing || t.highway || t.junction || '', name: t.name || '', ref: t.ref || '', dir: t.direction || '', lit: t.lit || '', sig: t['crossing:signals'] || '' },
      geometry: { type: 'Point', coordinates: c } });
  }
}
function trfNeedsOsm() { return TRF_OSM.some((k) => TRF.on[k]); }
async function trfLoad() {
  const map = S.map;
  if (!trfNeedsOsm() || !map || map.getZoom() < TRF_MINZ) { trfStatus(); return; }
  const miss = trfMissingCells(map);
  if (!miss.length) { trfStatus(); return; }
  const take = miss.slice(0, 9); // como máximo ~3×3 km por consulta
  take.forEach(([, , k]) => TRF.pending.add(k));
  const xs = take.map((c) => c[0]), ys = take.map((c) => c[1]);
  const bb = [Math.min(...ys) * TRF_CELL, Math.min(...xs) * TRF_CELL, (Math.max(...ys) + 1) * TRF_CELL, (Math.max(...xs) + 1) * TRF_CELL].map((v) => +v.toFixed(5));
  TRF.loading = true; TRF.err = false; trfStatus();
  try {
    trfIngest(await trfOverpass(bb));
    take.forEach(([, , k]) => TRF.cells.add(k));
    map.getSource('ubm-trf')?.setData(trfFC('pts'));
    map.getSource('ubm-trf-l')?.setData(trfFC('lines'));
  } catch {
    TRF.err = true;
    if ((TRF.retries = (TRF.retries || 0) + 1) <= 2) { take.forEach(([, , k]) => TRF.pending.delete(k)); TRF.loading = false; setTimeout(() => { TRF.err = false; trfLoad(); }, 3000); return; }
  }
  if (!TRF.err) TRF.retries = 0;
  take.forEach(([, , k]) => TRF.pending.delete(k));
  TRF.loading = false; trfStatus();
  if (!TRF.err && miss.length > take.length) trfLoad();
}
function trfSchedule() { clearTimeout(TRF.timer); TRF.timer = setTimeout(trfLoad, 450); }

/* ---------------- Panel ---------------- */
function trfAnyOn() { return TRF_ITEMS.some((i) => TRF.on[i.id]); }
function trfSave() { localStorage.setItem('ubm-trf', JSON.stringify(TRF.on)); $('#btnTraffic')?.classList.toggle('on', TRF.active && trfAnyOn()); }
function trfStatus() {
  const el = $('#trfStatus'); if (!el) return;
  const z = S.map.getZoom();
  const n = [...TRF.pts.values()].filter((f) => TRF.on[f.properties.kind]).length;
  el.className = 'trf-status';
  if (!TRF.active) el.innerHTML = '';
  else if (z < TRF_MINZ) { el.classList.add('warn'); el.innerHTML = '<i data-lucide="zoom-in"></i> Acércate (zoom 15+) para ver semáforos, rompemuelles y señales.'; }
  else if (TRF.loading) el.innerHTML = '<span class="spinner"></span> Cargando señales de tránsito de esta zona…';
  else if (TRF.err) { el.classList.add('warn'); el.innerHTML = '<i data-lucide="wifi-off"></i> El servidor de OpenStreetMap no respondió. <button class="btn btn-sm" id="trfRetry">Reintentar</button>'; }
  else el.innerHTML = `<i data-lucide="check"></i> ${n} elementos de tránsito cargados en la zona`;
  icons(el);
  const r = $('#trfRetry'); if (r) r.onclick = () => { TRF.err = false; TRF.retries = 0; trfLoad(); };
}
function trfRender() {
  const el = $('#trfPanel'); if (!el) return;
  const T = S.cfg?.mapillaryToken;
  el.querySelector('.env-body').innerHTML = `
    <label class="env-row trf-master"><i data-lucide="traffic-cone"></i><div><b>Mostrar capa de tránsito</b><span>Activa o apaga todo de una vez</span></div>
      <input type="checkbox" class="switch" id="trfMaster" ${TRF.active ? 'checked' : ''}></label>
    <div id="trfStatus"></div>
    <div class="env-grp">Qué mostrar</div>
    ${TRF_ITEMS.map((i) => {
      const locked = i.needs === 'mly' && !T;
      const ic = i.id === 'mly' ? '<span class="trf-dots"><i style="background:#dc2626"></i><i style="background:#f59e0b"></i><i style="background:#2563eb"></i></span>' : `<img src="${trfIconURL(i.id === 'oneway' ? 'arrow2' : i.id)}" alt="">`;
      return `<label class="trf-it ${TRF.on[i.id] ? 'on' : ''} ${locked ? 'locked' : ''}">${ic}<div><b>${i.name}${locked ? ' 🔒' : ''}</b><span>${locked ? 'Requiere el token de Mapillary' : i.desc}</span></div>
        <input type="checkbox" data-trf="${i.id}" ${TRF.on[i.id] && !locked ? 'checked' : ''} ${locked || !TRF.active ? 'disabled' : ''}></label>`;
    }).join('')}
    <p class="env-foot">Datos de OpenStreetMap (colaborativos): en algunas calles pueden faltar señales. Clic en un ícono para ver el detalle. Las flechas indican el sentido permitido.</p>`;
  icons(el);
  $('#trfMaster').onchange = (e) => trfSetActive(e.target.checked);
  el.querySelectorAll('[data-trf]').forEach((c) => c.onchange = () => trfSet(c.dataset.trf, c.checked));
  trfStatus();
}
function trfPanel() {
  const el = envPop('trfPanel', '<div class="env-head"><i data-lucide="traffic-cone"></i><b>Tránsito y señalización</b><button class="v3-ic" data-x><i data-lucide="x"></i></button></div><div class="env-body"></div>');
  if (!el) return;
  el.querySelector('[data-x]').onclick = () => el.remove();
  if (!TRF.active) trfSetActive(true);
  trfRender();
}
function trfSetActive(on) {
  TRF.active = on; localStorage.setItem('ubm-trf-act', on ? '1' : '0');
  if (on) { trfAddLayers(S.map); trfLoad(); if (S.map.getZoom() < TRF_MINZ) toast('Acércate a nivel de calle para ver el detalle de tránsito', 'info'); }
  else { trfRemoveLayers(S.map); if (TRF.dirForced) trfAddDir(S.map); }
  trfSave(); trfRender();
}
function trfSet(id, on) {
  TRF.on[id] = on; trfSave();
  const map = S.map;
  if (id === 'oneway' || id === 'mly') { trfRemoveLayers(map); trfAddLayers(map); if (TRF.dirForced) trfAddDir(map); }
  else if (id === 'speed') map.getLayer('ubm-trf-speed') && map.setLayoutProperty('ubm-trf-speed', 'visibility', on ? 'visible' : 'none');
  else map.getLayer('ubm-trf-pts') && map.setFilter('ubm-trf-pts', trfPtsFilter());
  if (id === 'speed' && on) TRF.cells.clear(); // las zonas ya cargadas no traían límites de velocidad
  if (on && TRF_OSM.includes(id)) trfLoad();
  const lbl = document.querySelector(`[data-trf="${id}"]`)?.closest('.trf-it'); lbl?.classList.toggle('on', on);
  trfStatus();
}

/* ---------------- Detalle al hacer clic ---------------- */
function trfPopupHTML(p) {
  const L = { signal: 'Semáforo', stop: p.icon === 'yield' ? 'Ceda el paso' : 'PARE', crossing: 'Cruce peatonal', bus: 'Paradero', camera: 'Cámara de velocidad', roundabout: 'Rotonda / óvalo' };
  let title = p.kind === 'bump' ? (BUMP_ES[p.sub] || 'Reductor de velocidad') : L[p.kind];
  const rows = [];
  if (p.kind === 'crossing') rows.push(p.sub === 'traffic_signals' || p.sig === 'yes' ? 'Con semáforo' : p.sub === 'zebra' || p.sub === 'marked' || p.sub === 'uncontrolled' ? 'Paso de cebra (sin semáforo)' : p.sub === 'unmarked' ? 'Sin señalizar' : 'Cruce marcado');
  if (p.kind === 'signal' && p.sub === 'traffic_signals' && p.dir) rows.push(`Controla el sentido: ${p.dir === 'forward' ? 'de ida' : p.dir === 'backward' ? 'de vuelta' : p.dir}`);
  if (p.name) rows.push(p.name);
  if (p.ref) rows.push(`Código: ${esc(p.ref)}`);
  return `<div class="trf-pop"><b>${title}</b>${rows.map((r) => `<span>${esc(r)}</span>`).join('')}<a href="https://www.openstreetmap.org/${p.type}/${p.id}" target="_blank" rel="noopener">Ver en OpenStreetMap</a></div>`;
}
function trfClick(e) {
  const map = S.map;
  const layers = ['ubm-trf-pts', 'ubm-trf-mly', 'ubm-trf-speed'].filter((l) => map.getLayer(l));
  if (!layers.length) return trfRoadClick(e);
  const f = map.queryRenderedFeatures([[e.point.x - 6, e.point.y - 6], [e.point.x + 6, e.point.y + 6]], { layers })[0];
  if (!f) return trfRoadClick(e);
  let html;
  if (f.layer.id === 'ubm-trf-mly') html = `<div class="trf-pop"><b>${esc(trfMlyName(f.properties.value))}</b><span>Detectada en fotos de calle (Mapillary)</span>${f.properties.last_seen_at ? `<span>Vista por última vez: ${new Date(+f.properties.last_seen_at).toLocaleDateString('es-PE')}</span>` : ''}</div>`;
  else if (f.layer.id === 'ubm-trf-speed') html = `<div class="trf-pop"><b>Velocidad máxima: ${esc(f.properties.v)} km/h</b>${f.properties.name ? `<span>${esc(f.properties.name)}</span>` : ''}</div>`;
  else html = trfPopupHTML(f.properties);
  new maplibregl.Popup({ offset: 12, maxWidth: '240px' }).setLngLat(f.geometry.type === 'Point' ? f.geometry.coordinates : e.lngLat).setHTML(html).addTo(map);
  return true;
}

function trfRoadClick(e) {
  const map = S.map;
  if (!map.getLayer('ubm-trf-dirhit')) return false;
  const box = [[e.point.x - 5, e.point.y - 5], [e.point.x + 5, e.point.y + 5]];
  const r = map.queryRenderedFeatures(box, { layers: ['ubm-trf-dirhit'] })[0];
  if (!r) return false;
  const nm = map.getLayer('ubm-sv-omt-roads') ? map.queryRenderedFeatures([[e.point.x - 10, e.point.y - 10], [e.point.x + 10, e.point.y + 10]], { layers: ['ubm-sv-omt-roads'] }).find((f) => f.properties.name)?.properties : null;
  const ow = r.properties.oneway === 1 || r.properties.oneway === -1;
  const CL = { motorway: 'Vía expresa', trunk: 'Vía expresa / troncal', primary: 'Avenida principal', secondary: 'Avenida secundaria', tertiary: 'Avenida / calle colectora', minor: 'Calle', service: 'Vía de servicio / acceso', busway: 'Vía exclusiva de buses' };
  let dir = '';
  if (ow && r.geometry.type === 'LineString') {
    const c = r.geometry.coordinates, a = r.properties.oneway === -1 ? c[c.length - 1] : c[0], b = r.properties.oneway === -1 ? c[0] : c[c.length - 1];
    const brg = (turf.bearing(a, b) + 360) % 360;
    dir = ` · circula hacia el ${['norte', 'noreste', 'este', 'sureste', 'sur', 'suroeste', 'oeste', 'noroeste'][Math.round(brg / 45) % 8]}`;
  }
  new maplibregl.Popup({ offset: 8, maxWidth: '250px' }).setLngLat(e.lngLat).setHTML(`<div class="trf-pop"><b>${esc(nm?.name || CL[r.properties.class] || 'Vía')}</b>
    <span class="trf-dir ${ow ? 'ow' : 'tw'}">${ow ? '→ Un solo sentido' : '↔ Doble sentido'}${dir}</span>
    <span>${esc(CL[r.properties.class] || '')}${r.properties.ramp ? ' · rampa / enlace' : ''}${r.properties.brunnel === 'bridge' ? ' · puente' : r.properties.brunnel === 'tunnel' ? ' · túnel' : ''}</span>
    ${ow ? '' : '<span class="subtle">Sin restricción de sentido registrada en OpenStreetMap</span>'}</div>`).addTo(map);
  return true;
}

/* Se llama al cargar cada estilo (cambiar el mapa base borra las capas) */
function trfApply(map) { if (TRF.active) trfAddLayers(map); if (TRF.dirForced) trfAddDir(map); }
function trfInit(map) {
  TRF.active = localStorage.getItem('ubm-trf-act') === '1';
  $('#btnTraffic').onclick = trfPanel;
  trfSave();
  map.on('moveend', () => { if (TRF.active) { trfSchedule(); trfStatus(); } rdRefresh(); });
  map.on('sourcedata', (e) => { if (e.sourceId === 'ubm-sv-omt' && e.isSourceLoaded) rdRefresh(); });
  map.on('mouseenter', 'ubm-trf-pts', () => { map.getCanvas().style.cursor = 'pointer'; });
  map.on('mouseleave', 'ubm-trf-pts', () => { map.getCanvas().style.cursor = ''; });
}

/* =========================================================
   Flechas de las rutas según el sentido de las calles
   · calle de doble sentido  → flechas dobles  < >
   · calle de un solo sentido → flecha simple  >
   · la ruta va contra el sentido de la calle → flecha roja (contramano)
   El usuario puede forzar "Solo ida" o "Ida y vuelta" en la ficha de la ruta.
   ========================================================= */
const RD = { timer: null };
const RD_CELL = 0.0006; // ~65 m
function rdMeters(a, b) {
  const k = Math.cos(a[1] * Math.PI / 180);
  return Math.hypot((b[0] - a[0]) * 111320 * k, (b[1] - a[1]) * 110540);
}
function rdBearing(a, b) { const k = Math.cos(a[1] * Math.PI / 180); return Math.atan2((b[0] - a[0]) * k, b[1] - a[1]) * 180 / Math.PI; }
/* Índice de los tramos de calle de las teselas cargadas */
function rdIndex(map) {
  if (!map.getSource('ubm-sv-omt')) return null;
  const grid = new Map();
  let n = 0;
  for (const f of map.querySourceFeatures('ubm-sv-omt', { sourceLayer: 'transportation' })) {
    if (!TRF_ROADS.includes(f.properties.class)) continue;
    const ow = f.properties.oneway === 1 ? 1 : f.properties.oneway === -1 ? -1 : 0;
    const lines = f.geometry.type === 'LineString' ? [f.geometry.coordinates] : f.geometry.type === 'MultiLineString' ? f.geometry.coordinates : [];
    for (const c of lines) for (let i = 0; i < c.length - 1; i++) {
      const seg = { a: c[i], b: c[i + 1], ow };
      const x0 = Math.floor(Math.min(seg.a[0], seg.b[0]) / RD_CELL), x1 = Math.floor(Math.max(seg.a[0], seg.b[0]) / RD_CELL);
      const y0 = Math.floor(Math.min(seg.a[1], seg.b[1]) / RD_CELL), y1 = Math.floor(Math.max(seg.a[1], seg.b[1]) / RD_CELL);
      if ((x1 - x0) * (y1 - y0) > 400) continue;
      for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) { const k = `${x}:${y}`; (grid.get(k) || grid.set(k, []).get(k)).push(seg); }
      n++;
    }
  }
  return n ? grid : null;
}
/* Distancia de un punto a un tramo (m) */
function rdDist(p, s) {
  const k = Math.cos(p[1] * Math.PI / 180), X = (q) => [(q[0] - p[0]) * 111320 * k, (q[1] - p[1]) * 110540];
  const A = X(s.a), B = X(s.b), dx = B[0] - A[0], dy = B[1] - A[1], L = dx * dx + dy * dy;
  const t = L ? Math.max(0, Math.min(1, -(A[0] * dx + A[1] * dy) / L)) : 0;
  return Math.hypot(A[0] + t * dx, A[1] + t * dy);
}
/* Estado de un tramo de ruta: 'two' | 'one' | 'wrong' | null (sin calle cerca) */
function rdState(grid, p, brg) {
  const cx = Math.floor(p[0] / RD_CELL), cy = Math.floor(p[1] / RD_CELL);
  let best = null, bd = 14;
  for (let x = cx - 1; x <= cx + 1; x++) for (let y = cy - 1; y <= cy + 1; y++) for (const s of grid.get(`${x}:${y}`) || []) {
    let diff = Math.abs(((rdBearing(s.a, s.b) - brg) % 360 + 540) % 360 - 180); // 0 = mismo rumbo, 180 = opuesto
    if (diff > 40 && diff < 140) continue; // calle transversal
    const d = rdDist(p, s);
    if (d < bd) { bd = d; best = { s, same: diff <= 40 }; }
  }
  if (!best) return null;
  if (!best.s.ow) return 'two';
  return (best.same ? 1 : -1) === best.s.ow ? 'one' : 'wrong';
}
UBM.routeDir = (map, shapes) => {
  const out = [];
  const routes = (shapes?.features || []).filter((f) => f.properties.kind === 'route' && /LineString/.test(f.geometry.type));
  if (!routes.length) return { type: 'FeatureCollection', features: out };
  const needAuto = routes.some((f) => !f.properties.sentido || f.properties.sentido === 'Según las calles');
  if (needAuto && map.getStyle()) svEnsureTiles(map);
  const grid = needAuto ? rdIndex(map) : null;
  for (const f of routes) {
    const sent = f.properties.sentido || 'Según las calles';
    const base = { id: f.properties.id, color: f.properties.color };
    const lines = f.geometry.type === 'LineString' ? [f.geometry.coordinates] : f.geometry.coordinates;
    for (const c of lines) {
      if (sent !== 'Según las calles' || !grid) { out.push({ type: 'Feature', properties: { ...base, st: sent === 'Ida y vuelta' ? 'two' : 'one' }, geometry: { type: 'LineString', coordinates: c } }); continue; }
      // Recorre la ruta en pasos de ~12 m, calcula el estado de cada paso y agrupa los iguales
      const steps = [];
      for (let i = 0; i < c.length - 1; i++) {
        const a = c[i], b = c[i + 1], L = rdMeters(a, b), brg = rdBearing(a, b), n = Math.max(1, Math.ceil(L / 12));
        for (let j = 0; j < n; j++) {
          const p0 = [a[0] + (b[0] - a[0]) * j / n, a[1] + (b[1] - a[1]) * j / n], p1 = [a[0] + (b[0] - a[0]) * (j + 1) / n, a[1] + (b[1] - a[1]) * (j + 1) / n];
          steps.push({ p0, p1, st: rdState(grid, [(p0[0] + p1[0]) / 2, (p0[1] + p1[1]) / 2], brg) });
        }
      }
      // Huecos cortos (cruces, esquinas) toman el estado vecino; los largos quedan "sin calle"
      for (let i = 0; i < steps.length;) {
        if (steps[i].st) { i++; continue; }
        let j = i; while (j < steps.length && !steps[j].st) j++;
        const fill = j - i <= 3 ? (steps[i - 1]?.st || steps[j]?.st || 'unk') : 'unk';
        for (let k = i; k < j; k++) steps[k].st = fill;
        i = j;
      }
      let cur = null, piece = null;
      const push = () => { if (piece && piece.length > 1) out.push({ type: 'Feature', properties: { ...base, st: cur }, geometry: { type: 'LineString', coordinates: piece } }); };
      for (const s of steps) {
        if (s.st !== cur) { push(); cur = s.st; piece = [s.p0]; }
        piece.push(s.p1);
      }
      push();
    }
  }
  if (UBM.routeJunctions) out.push(...UBM.routeJunctions(shapes));
  return { type: 'FeatureCollection', features: out };
};
/* Resumen para la ficha de la ruta */
function rdSummary(id) {
  const src = S.map?.getSource('ubm-rdir'); if (!src) return null;
  const feats = (src._data?.features || src.serialize?.().data?.features || []).filter((f) => f.properties.id === id && f.geometry.type === 'LineString');
  const m = { one: 0, two: 0, wrong: 0, unk: 0 };
  for (const f of feats) { const c = f.geometry.coordinates; for (let i = 0; i < c.length - 1; i++) m[f.properties.st] += rdMeters(c[i], c[i + 1]); }
  return m.one + m.two + m.wrong + m.unk ? m : null;
}
function rdRefresh() {
  clearTimeout(RD.timer);
  RD.timer = setTimeout(() => {
    const map = S.map; if (!map?.getSource('ubm-rdir')) return;
    map.getSource('ubm-rdir').setData(UBM.routeDir(map, map.getSource('ubm')._data));
    if (S.sel) document.dispatchEvent(new CustomEvent('ubm-rdir'));
  }, 350);
}
function rdSumFill(id) {
  const el = $('#rdSum'); if (!el) return;
  const f = S.features.find((x) => x.id === id);
  const sent = f?.properties?.sentido || 'Según las calles';
  const m = rdSummary(id);
  if (!m) { el.innerHTML = ''; return; }
  const tot = m.one + m.two + m.wrong + m.unk, pc = (v) => `${(v / tot * 100).toFixed(1)}%`;
  el.innerHTML = `<div class="rd-h"><b>Sentido del recorrido</b><span>${esc(sent)}</span></div>
    <div class="rd-bar">${m.two ? `<i class="two" style="width:${pc(m.two)}"></i>` : ''}${m.one ? `<i class="one" style="width:${pc(m.one)}"></i>` : ''}${m.wrong ? `<i class="wrong" style="width:${pc(m.wrong)}"></i>` : ''}${m.unk ? `<i class="unk" style="width:${pc(m.unk)}"></i>` : ''}</div>
    <div class="rd-leg">
      ${m.two ? `<span><i class="two"></i>↔ Doble sentido (flecha verde) · ${fmtDist(m.two)}</span>` : ''}
      ${m.one ? `<span><i class="one"></i>→ Un solo sentido (flecha blanca) · ${fmtDist(m.one)}</span>` : ''}
      ${m.wrong ? `<span class="w"><i class="wrong"></i>⚠ En contramano (flecha roja) · ${fmtDist(m.wrong)}</span>` : ''}
      ${m.unk ? `<span><i class="unk"></i>Sin calle detectada / fuera de la vista · ${fmtDist(m.unk)}</span>` : ''}
    </div>
    ${m.wrong ? '<p class="rd-warn">Parte de la ruta va contra el sentido de la calle (flechas rojas). Revisa el trazo o usa “Ruta auto”, que respeta los sentidos.</p>' : ''}
    ${sent === 'Según las calles' ? '<p class="rd-note">Calculado con las calles visibles en el mapa (OpenStreetMap).</p>' : ''}`;
}
document.addEventListener('ubm-rdir', () => S.sel && rdSumFill(S.sel));
