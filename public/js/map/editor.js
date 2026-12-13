/* =========================================================
   UBIMAP — Editor de mapa del proyecto
   ========================================================= */
const PID = Number(location.pathname.split('/')[2]);
const S = {
  me: null, project: null, features: [], map: null, draw: null,
  tool: 'select', sel: null, editing: null, hiddenKinds: new Set(),
  basemap: localStorage.getItem('ubm-basemap') || 'calles',
  is3d: false, roads: false, lastCat: JSON.parse(localStorage.getItem('ubm-lastcat') || '{}'),
  temp: null, lastStudy: null, styleReady: false,
};
const $ = (s, r = document) => r.querySelector(s);
/* Elemento que viene de un proyecto vinculado (se guarda en su proyecto de origen) */
const isLinked = (f) => f && f.project_id != null && Number(f.project_id) !== Number(PID);
const svgIcon = (Name, size = 16) => {
  const n = lucide.icons[Name] || lucide.icons.MapPin;
  const el = lucide.createElement(n); el.setAttribute('width', size); el.setAttribute('height', size);
  return el.outerHTML;
};
const KIND_SVG = { poi: 'MapPin', route: 'Route', zone: 'Hexagon', radius: 'CircleDot', note: 'StickyNote' };
const PALETTE = ['#dc2626', '#ea580c', '#eab308', '#16a34a', '#0d9488', '#0ea5e9', '#1f5eff', '#7c3aed', '#db2777', '#64748b', '#0f172a'];

/* Campos de tarifa de envío (zonas y radios): se muestran en proyectos de "Costos de envío"
   o cuando la zona ya tiene una tarifa */
const SHIP_FIELDS = [
  { k: 'costo_envio', l: 'Costo de envío (S/)', type: 'number', ship: true },
  { k: 'tiempo_entrega', l: 'Tiempo de entrega', ship: true },
  { k: 'pedido_minimo', l: 'Pedido mínimo (S/)', type: 'number', ship: true },
];
const shipOn = (props = {}, cat) => cat === 'envio' || props.costo_envio != null || (typeof shpZones === 'function' && shpZones().length > 0);
const FIELDS = {
  poi: [
    { k: 'direccion', l: 'Dirección' },
    { k: 'rubro', l: 'Rubro / giro' },
    { k: 'contacto', l: 'Contacto / teléfono' },
    { k: 'estado', l: 'Estado de visita', opts: ['Pendiente', 'Visitado', 'Interesado', 'No interesado', 'Cliente'] },
    { k: 'potencial', l: 'Potencial', opts: ['Alto', 'Medio', 'Bajo'] },
  ],
  zone: [
    { k: 'nivel', l: 'Nivel / prioridad', opts: ['Alto', 'Medio', 'Bajo'] },
    { k: 'horario', l: 'Horario crítico' },
    { k: 'fuente', l: 'Fuente de la información' },
    ...SHIP_FIELDS,
  ],
  route: [
    { k: 'modo', l: 'Modo', opts: ['Vehicular', 'Peatonal', 'Bicicleta', 'Moto'] },
    { k: 'sentido', l: 'Sentido de las flechas', def: 'Según las calles (automático)', opts: ['Solo ida', 'Ida y vuelta'] },
    { k: 'frecuencia', l: 'Frecuencia / horario' },
  ],
  radius: [{ k: 'radio_m', l: 'Radio (metros)', type: 'number' }, ...SHIP_FIELDS],
  note: [],
};
const RESERVED = new Set(['paradas', 'retorno', 'length_m', 'area_m2', 'perimeter_m', 'duration_s', 'center', 'estudio', 'osm', 'profile', ...Object.values(FIELDS).flat().map((f) => f.k)]);

/* ---------------- Inicio ---------------- */
async function init() {
  icons();
  try {
    [S.me, S.project, S.features, , S.cfg] = await Promise.all([API.get('/auth/me'), API.get(`/projects/${PID}`), API.get(`/projects/${PID}/features?linked=1`), loadCustomCats(), API.get('/config').catch(() => ({}))]);
    await UBM.gInit(S.cfg);
    if (UBM.BASEMAPS[S.basemap]?.needsKey && !UBM.G.roadmap || !UBM.BASEMAPS[S.basemap]) S.basemap = 'calles';
  } catch (e) {
    document.body.innerHTML = `<div class="empty" style="margin:auto"><h3>No se pudo abrir el proyecto</h3><p>${esc(e.message)}</p><a class="btn" href="/">Volver</a></div>`;
    return;
  }
  renderHeader();
  buildMap();
  bindUI();
  renderList();
  renderAnalysis();
  renderProject();
}

function renderHeader() {
  const p = S.project;
  document.title = `UBIMAP · ${p.name}`;
  $('#pName').textContent = p.name;
  $('#pCode').textContent = p.code || '';
  $('#pLoc').textContent = p.location_name || '';
  const st = { activo: ['Activo', 'green'], en_revision: ['En revisión', 'amber'], cerrado: ['Cerrado', 'gray'] }[p.status] || ['Activo', 'green'];
  $('#pStatus').className = `badge ${st[1]}`; $('#pStatus').textContent = st[0];
  const av = $('#meAvatar');
  av.textContent = S.me.name.split(/\s+/).map((w) => w[0]).slice(0, 2).join('').toUpperCase();
  av.title = `${S.me.name} (${S.me.role})`;
}

/* ---------------- Mapa ---------------- */
function buildMap() {
  const p = S.project;
  const map = S.map = new maplibregl.Map({
    container: 'map', style: UBM.resolveStyle(S.basemap),
    center: [p.center_lng, p.center_lat], zoom: p.zoom || 15, maxPitch: 85,
    preserveDrawingBuffer: true, attributionControl: { compact: true },
  });
  UBM.bindImages(map);
  map.addControl(new maplibregl.NavigationControl({ visualizePitch: true }), 'top-right');
  map.addControl(new maplibregl.GeolocateControl({ positionOptions: { enableHighAccuracy: true } }), 'top-right');
  map.addControl(new maplibregl.FullscreenControl({ container: document.querySelector('.map-wrap') }), 'top-right');
  svInit(map);
  map.addControl(new maplibregl.ScaleControl({ unit: 'metric', maxWidth: 140 }), 'bottom-right');

  // Configurar Draw para MapLibre
  const C = MapboxDraw.constants.classes;
  C.CANVAS = 'maplibregl-canvas'; C.CONTROL_BASE = 'maplibregl-ctrl'; C.CONTROL_PREFIX = 'maplibregl-ctrl-';
  C.CONTROL_GROUP = 'maplibregl-ctrl-group'; C.ATTRIBUTION = 'maplibregl-ctrl-attrib';
  S.draw = new MapboxDraw({ displayControlsDefault: false, controls: {}, styles: drawStyles(), userProperties: true,
    modes: typeof rsLineMode === 'function' ? { ...MapboxDraw.modes, draw_line_string: rsLineMode() } : MapboxDraw.modes });

  map.on('style.load', onStyleLoad);
  map.on('mousemove', (e) => { $('#coords').textContent = `${e.lngLat.lat.toFixed(6)}, ${e.lngLat.lng.toFixed(6)}  ·  z${map.getZoom().toFixed(1)}`; });

  const clickable = ['ubm-points', 'ubm-line', 'ubm-line-dash', 'ubm-area-fill', 'ubm-area-3d'];
  map.on('click', (e) => {
    if (S.tool !== 'select' || S.editing || S.svPick) return;
    if (map.getLayer('ubm-sv-biz') && map.queryRenderedFeatures(e.point, { layers: ['ubm-sv-biz'] }).length) return;
    const layers = clickable.filter((l) => map.getLayer(l) && map.getLayoutProperty(l, 'visibility') !== 'none');
    const hit = map.queryRenderedFeatures(e.point, { layers });
    if (hit.length) {
      // Prioridad: puntos > líneas > áreas
      hit.sort((a, b) => clickable.indexOf(a.layer.id) - clickable.indexOf(b.layer.id));
      select(hit[0].properties.id);
    } else if (trfClick(e)) select(null);
    else select(null);
  });
  for (const l of clickable) {
    map.on('mouseenter', l, () => { if (S.tool === 'select') map.getCanvas().style.cursor = 'pointer'; });
    map.on('mouseleave', l, () => { if (S.tool === 'select') map.getCanvas().style.cursor = ''; });
  }
  map.on('draw.create', (e) => onDrawCreate(e.features[0]));
  renderBasemaps();
  v3Init();
  envInit(map);
  trfInit(map);
}

function onStyleLoad() {
  const map = S.map;
  UBM.addOverlays(map, { is3d: S.is3d, roads: S.roads, heat: S.heat, v3: V3.cfg, data: currentData() });
  // Capa temporal para radio / ruta automática
  map.addSource('ubm-temp', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
  map.addLayer({ id: 'ubm-temp-fill', type: 'fill', source: 'ubm-temp', filter: ['==', ['geometry-type'], 'Polygon'], paint: { 'fill-color': '#1f5eff', 'fill-opacity': .15 } });
  map.addLayer({ id: 'ubm-temp-line', type: 'line', source: 'ubm-temp', filter: ['!=', ['geometry-type'], 'Point'], paint: { 'line-color': ['coalesce', ['get', 'color'], '#1f5eff'], 'line-width': 4.5, 'line-dasharray': [2, 1.2] } });
  map.addLayer({ id: 'ubm-temp-pt', type: 'circle', source: 'ubm-temp', filter: ['all', ['==', ['geometry-type'], 'Point'], ['!', ['has', 'hide']]], paint: { 'circle-radius': 7, 'circle-color': '#1f5eff', 'circle-stroke-color': '#fff', 'circle-stroke-width': 2.5 } });
  map.addLayer({ id: 'ubm-temp-lbl', type: 'symbol', source: 'ubm-temp', filter: ['has', 'label'], layout: { 'text-field': ['get', 'label'], 'text-font': ['Noto Sans Bold'], 'text-size': 13, 'text-offset': [0, -1.4] }, paint: { 'text-color': '#0b1424', 'text-halo-color': '#fff', 'text-halo-width': 2 } });
  if (!map.hasControl || !map.hasControl(S.draw)) map.addControl(S.draw);
  UBM.set3D(map, S.is3d, V3.cfg);
  svAddLayers(map);
  envApply(map);
  trfApply(map);
  if (typeof ffApply === 'function') ffApply(map);
  rsAddLayers(map);
  if (SV.open) { svEnsureTiles(map); svRoadsHint(map, false); }
  if (S.sel) map.setFeatureState({ source: 'ubm', id: S.sel }, { sel: true });
  S.styleReady = true;
}

/* Filtro desde la leyenda: S.lgSel = Set de "tipo:categoría". En cada tipo con algo
   seleccionado se ocultan sus demás categorías; los otros tipos no se tocan. */
function lgPass(f) {
  if (!S.lgSel?.size) return true;
  const kinds = new Set([...S.lgSel].map((k) => k.split(':')[0]));
  return !kinds.has(f.kind) || S.lgSel.has(`${f.kind}:${f.category}`);
}
function currentData() {
  const hidden = new Set(S.hiddenKinds);
  if (S.lgSel?.size) for (const f of S.features) if (!lgPass(f)) hidden.add(`${f.kind}:${f.category}`);
  let list = S.editing ? S.features.filter((f) => f.id !== S.editing.id) : S.features;
  if (S.hideLinked) list = list.filter((f) => !isLinked(f));
  // Proyectos de envíos: el precio va junto al nombre de cada punto
  const zonesOn = typeof shpActive === 'function' && shpActive() && shpZones().length > 0;
  list = list.map((f) => {
    if (f.kind !== 'poi' || f.properties?.es_tienda || f.geometry?.type !== 'Point') return f;
    const er = f.properties?.envio_ruta;
    if (er?.precio != null) return { ...f, name: `${f.name} · ${UBM.money(er.precio)}` }; // costo por ruta calculado
    if (!zonesOn) return f;
    const z = shpFind(f.geometry.coordinates);
    return { ...f, name: `${f.name} · ${z ? UBM.money(UBM.shipCost(z)) : 'sin cobertura'}` };
  });
  return UBM.toGeoJSON(list, { hidden });
}
function refreshMap() {
  if (S.map.getSource('ubm')) UBM.setData(S.map, currentData());
}
function setTemp(features) {
  S.map.getSource('ubm-temp')?.setData({ type: 'FeatureCollection', features });
}

function drawStyles() {
  const blue = '#1f5eff', orange = '#f97316';
  return [
    { id: 'gl-draw-polygon-fill', type: 'fill', filter: ['all', ['==', '$type', 'Polygon']], paint: { 'fill-color': ['case', ['==', ['get', 'active'], 'true'], orange, blue], 'fill-opacity': .18 } },
    { id: 'gl-draw-lines', type: 'line', filter: ['any', ['==', '$type', 'LineString'], ['==', '$type', 'Polygon']], layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': ['case', ['==', ['get', 'active'], 'true'], orange, blue], 'line-width': 3, 'line-dasharray': [0.2, 2] } },
    { id: 'gl-draw-point-outer', type: 'circle', filter: ['all', ['==', '$type', 'Point'], ['==', 'meta', 'feature']], paint: { 'circle-radius': ['case', ['==', ['get', 'active'], 'true'], 9, 7], 'circle-color': '#fff' } },
    { id: 'gl-draw-point-inner', type: 'circle', filter: ['all', ['==', '$type', 'Point'], ['==', 'meta', 'feature']], paint: { 'circle-radius': ['case', ['==', ['get', 'active'], 'true'], 6, 5], 'circle-color': ['case', ['==', ['get', 'active'], 'true'], orange, blue] } },
    { id: 'gl-draw-vertex-outer', type: 'circle', filter: ['all', ['==', '$type', 'Point'], ['==', 'meta', 'vertex'], ['!=', 'mode', 'simple_select']], paint: { 'circle-radius': ['case', ['==', ['get', 'active'], 'true'], 8, 6], 'circle-color': '#fff' } },
    { id: 'gl-draw-vertex-inner', type: 'circle', filter: ['all', ['==', '$type', 'Point'], ['==', 'meta', 'vertex'], ['!=', 'mode', 'simple_select']], paint: { 'circle-radius': ['case', ['==', ['get', 'active'], 'true'], 5, 3.5], 'circle-color': orange } },
    { id: 'gl-draw-midpoint', type: 'circle', filter: ['all', ['==', 'meta', 'midpoint']], paint: { 'circle-radius': 4, 'circle-color': orange, 'circle-stroke-color': '#fff', 'circle-stroke-width': 1.5 } },
  ];
}

/* ---------------- Mapas base, 3D, vías ---------------- */
function renderBasemaps() {
  const box = $('#basemaps');
  box.innerHTML = Object.entries(UBM.BASEMAPS).map(([k, b]) =>
    `<button data-b="${k}" class="${k === S.basemap ? 'on' : ''} ${b.needsKey && !UBM.G.roadmap ? 'locked' : ''}" title="${b.needsKey && !UBM.G.roadmap ? 'Requiere configurar la clave de Google Maps' : b.name}"><span class="th" style="background-image:url('${b.thumb}')">${b.needsKey && !UBM.G.roadmap ? '<i class="lk">🔒</i>' : ''}</span>${b.name}</button>`).join('');
  box.querySelectorAll('button').forEach((b) => b.onclick = () => {
    if (b.classList.contains('locked')) return toast('El mapa de Google necesita una clave de Google Maps (GOOGLE_MAPS_KEY) con “Map Tiles API” activada. Pídela al administrador.', 'info', 6000);
    setBasemap(b.dataset.b);
  });
}
function setBasemap(key) {
  if (key === S.basemap) return;
  setTool('select');
  S.basemap = key; localStorage.setItem('ubm-basemap', key);
  S.styleReady = false;
  try { S.map.removeControl(S.draw); } catch (e) { /* no estaba */ }
  S.map.setStyle(UBM.resolveStyle(key), { diff: false });
  renderBasemaps();
}
function toggle3D() {
  S.is3d = !S.is3d;
  $('#btn3d').classList.toggle('on', S.is3d);
  UBM.set3D(S.map, S.is3d, V3.cfg);
  $('#v3')?.classList.toggle('hidden', !S.is3d);
  if (S.is3d) {
    v3Mode2D(false);
    S.map.easeTo({ pitch: 62, bearing: S.map.getBearing() || -30, zoom: Math.max(S.map.getZoom(), 15.5), duration: 1000 });
  } else {
    // Al volver a 2D se conserva la rotación; solo se quita la inclinación
    v3StopOrbit();
    S.map.easeTo({ pitch: 0, duration: 700 });
    S.map.once('moveend', () => { if (!S.is3d) v3Mode2D(true); });
  }
}
function toggleRoads() {
  S.roads = !S.roads;
  $('#btnRoads').classList.toggle('on', S.roads);
  UBM.setRoads(S.map, S.roads);
  const lg = $('#roadLegend');
  lg.classList.toggle('hidden', !S.roads);
  lg.innerHTML = `<h4>Clasificación vial</h4>${UBM.ROAD_CLASSES.map((r) => `<div><i style="background:${r.color}"></i>${r.name}</div>`).join('')}`;
  if (S.roads && S.map.getZoom() < 13) toast('Acércate (zoom 13+) para ver la clasificación de vías con detalle', 'info');
}

/* ---------------- Herramientas ---------------- */
const TOOL_HINT = {
  poi: ['map-pin-plus', 'Haz clic en el mapa para marcar un punto (negocio, casa, servicio…).'],
  route: ['spline', 'Haz clic para trazar la ruta. Cerca de otra ruta se une sola (círculo naranja). <kbd>S</kbd> corta el tramo y empiezas otro separado; <kbd>U</kbd> lo vuelve a unir. Doble clic o <kbd>Enter</kbd> para terminar.'],
  zone: ['pentagon', 'Dibuja el contorno de la zona. Clic en el primer vértice o doble clic para cerrar.'],
  radius: ['circle-dot', 'Clic en el centro y luego clic para fijar el radio.'],
  note: ['sticky-note', 'Haz clic donde quieras dejar una nota de campo.'],
  measure_line: ['ruler', 'Clic para medir distancias. Doble clic para terminar.'],
  measure_area: ['square-dashed', 'Dibuja el polígono a medir. Doble clic para cerrar.'],
  analyze: ['scan-search', 'Dibuja el área a estudiar (vías, negocios y edificaciones).'],
  reach: ['timer', 'Haz clic en el punto de partida (almacén, tienda, cliente…) para calcular hasta dónde se llega en X minutos.'],
};
const DRAW_MODE = { poi: 'draw_point', note: 'draw_point', route: 'draw_line_string', measure_line: 'draw_line_string', zone: 'draw_polygon', measure_area: 'draw_polygon', analyze: 'draw_polygon' };

function setTool(tool) {
  if (!S.styleReady && tool !== 'select') return toast('Espera a que cargue el mapa', 'info');
  if (S.editing && tool !== 'select') cancelEditShape();
  S.tool = tool;
  document.querySelectorAll('#tools button').forEach((b) => b.classList.toggle('on', b.dataset.tool === tool));
  S.temp = null; setTemp([]); if (typeof PRT !== 'undefined') PRT.parts = [];
  if (S.styleReady) { try { S.draw.deleteAll(); } catch (e) { /* */ } }
  const canvas = S.map.getCanvas();
  canvas.style.cursor = tool === 'select' ? '' : 'crosshair';
  if (DRAW_MODE[tool]) S.draw.changeMode(DRAW_MODE[tool]);
  else if (S.styleReady) { try { S.draw.changeMode('simple_select'); } catch (e) { /* */ } }
  if (tool === 'radius') { S.temp = { center: null }; }
  if (tool === 'route_auto') { S.temp = { pts: [], route: null, profile: S.temp?.profile || 'car' }; }
  if (tool === 'delivery') { DLV.start(); }
  if (tool !== 'select') select(null);
  trfShowDir(['route', 'route_auto', 'delivery'].includes(tool));
  renderHint();
}

const prtN = () => (typeof PRT !== 'undefined' ? PRT.parts.length : 0);
function renderHint(html) {
  const h = $('#hint');
  if (html) { h.innerHTML = html; h.classList.remove('hidden'); icons(h); return; }
  if (S.tool === 'select' && !S.editing) { h.classList.add('hidden'); return; }
  if (S.tool === 'route_auto') return renderAutoHint();
  if (S.tool === 'delivery') return DLV.hint();
  const [ic, txt] = TOOL_HINT[S.tool] || ['info', ''];
  h.innerHTML = `<i data-lucide="${ic}"></i><span>${txt}</span><kbd>Esc</kbd>${S.tool === 'route' ? `<button class="btn btn-sm btn-primary" id="hintPart" title="Corta aquí la línea: el siguiente clic empieza otro tramo separado de la misma ruta (tecla S)"><i data-lucide="scissors"></i> Nuevo tramo separado${prtN() ? ` · ${prtN()} listo${prtN() === 1 ? '' : 's'}` : ''}</button>${prtN() ? '<button class="btn btn-sm" id="hintPartJoin" title="Junta el tramo que estás dibujando con el anterior (tecla U)"><i data-lucide="link"></i> Unir con el anterior</button>' : ''}${prtN() ? '<button class="btn btn-sm" id="hintPartSave"><i data-lucide="check"></i> Guardar ruta</button>' : ''}` : ''}${S.tool === 'route' ? '<button class="btn btn-sm btn-primary" id="hintTrace" title="Delinea como rutas todas las calles dentro de una zona"><i data-lucide="wand-sparkles"></i> Trazar pistas de una zona</button>' : ''}<button class="btn btn-sm" id="hintCancel">Cancelar</button>`;
  h.classList.remove('hidden'); icons(h);
  if ($('#hintPart')) $('#hintPart').onclick = () => prtCutDrawing();
  if ($('#hintPartSave')) $('#hintPartSave').onclick = () => prtFinishDrawing();
  if ($('#hintPartJoin')) $('#hintPartJoin').onclick = () => prtJoinDrawing();
  if ($('#hintTrace')) $('#hintTrace').onclick = () => { setTool('select'); roadTraceDialog(); };
  $('#hintCancel').onclick = () => setTool('select');
}

/* Radio de influencia */
function radiusClick(e) {
  if (S.tool !== 'radius') return;
  const pt = [e.lngLat.lng, e.lngLat.lat];
  if (!S.temp.center) { S.temp.center = pt; return; }
  const r = turf.distance(S.temp.center, pt, { units: 'meters' });
  if (r < 5) return;
  const center = S.temp.center;
  setTool('select');
  const geom = turf.circle(center, r, { units: 'meters', steps: 96 }).geometry;
  createDialog('radius', geom, { center, radio_m: Math.round(r) });
}
function radiusMove(e) {
  if (S.tool !== 'radius' || !S.temp?.center) return;
  const c = S.temp.center, pt = [e.lngLat.lng, e.lngLat.lat];
  const r = turf.distance(c, pt, { units: 'meters' });
  if (r < 1) return;
  const circle = turf.circle(c, r, { units: 'meters', steps: 72 });
  setTemp([circle, turf.point(c), turf.lineString([c, pt]), turf.point(pt, { label: fmtDist(r) })]);
}

/* Ruta automática por vías (OSRM sobre OpenStreetMap) */
const PROFILES = { car: ['Vehicular', 'routed-car'], foot: ['A pie', 'routed-foot'], bike: ['Bicicleta', 'routed-bike'] };
function renderAutoHint() {
  const t = S.temp, h = $('#hint');
  const info = t.route ? `<b>${fmtDist(t.route.distance)}</b> · ${Math.round(t.route.duration / 60)} min` : `${t.pts.length} punto(s)`;
  h.innerHTML = `<i data-lucide="navigation"></i><span>Clic para agregar paradas. ${info}</span>
    <select id="prof">${Object.entries(PROFILES).map(([k, [l]]) => `<option value="${k}" ${t.profile === k ? 'selected' : ''}>${l}</option>`).join('')}</select>
    <button class="btn btn-sm" id="autoUndo" ${t.pts.length ? '' : 'disabled'}>Deshacer</button>
    <button class="btn btn-sm btn-primary" id="autoSave" ${t.route ? '' : 'disabled'}>Guardar ruta</button>
    <button class="btn btn-sm" id="hintCancel">Cancelar</button>`;
  h.classList.remove('hidden'); icons(h);
  $('#hintCancel').onclick = () => setTool('select');
  $('#prof').onchange = (e) => { t.profile = e.target.value; calcAutoRoute(); };
  $('#autoUndo').onclick = () => { t.pts.pop(); calcAutoRoute(); };
  $('#autoSave').onclick = () => {
    const r = t.route; const profile = t.profile;
    setTool('select');
    createDialog('route', r.geometry, { length_m: Math.round(r.distance), duration_s: Math.round(r.duration), profile, modo: { car: 'Vehicular', foot: 'Peatonal', bike: 'Bicicleta' }[profile] });
  };
}
async function calcAutoRoute() {
  const t = S.temp;
  t.route = null;
  const pts = t.pts.map((p, i) => turf.point(p, { label: String(i + 1) }));
  setTemp(pts);
  renderAutoHint();
  if (t.pts.length < 2) return;
  const coords = t.pts.map((p) => p.map((n) => n.toFixed(6)).join(',')).join(';');
  try {
    const r = await fetch(`https://routing.openstreetmap.de/${PROFILES[t.profile][1]}/route/v1/driving/${coords}?overview=full&geometries=geojson`);
    const j = await r.json();
    if (S.tool !== 'route_auto' || S.temp !== t) return;
    if (j.code !== 'Ok' || !j.routes?.length) throw new Error('No se encontró una ruta entre los puntos');
    t.route = j.routes[0];
    setTemp([turf.feature(t.route.geometry), ...pts]);
    renderAutoHint();
  } catch (e) { toast(e.message || 'Servicio de rutas no disponible', 'error'); }
}

/* Al terminar un dibujo con Draw */
function onDrawCreate(f) {
  const tool = S.tool, geom = f.geometry;
  if (S.editing) return;
  if (tool === 'route_part') return prtAdd(geom);
  if (tool === 'route' && prtDrawCreate(f)) return;
  if (tool === 'measure_line' || tool === 'measure_area') {
    const isLine = tool === 'measure_line';
    const m = isLine ? fmtDist(turf.length(geom, { units: 'meters' })) : `${fmtArea(turf.area(geom))} · perímetro ${fmtDist(turf.length(turf.polygonToLine(geom), { units: 'meters' }))}`;
    renderHint(`<i data-lucide="${isLine ? 'ruler' : 'square-dashed'}"></i><span>${isLine ? 'Distancia' : 'Área'}: <b>${m}</b></span>
      <button class="btn btn-sm" id="mNew">Nueva medición</button>
      <button class="btn btn-sm btn-primary" id="mSave">Guardar como ${isLine ? 'ruta' : 'zona'}</button>
      <button class="btn btn-sm" id="hintCancel">Cerrar</button>`);
    $('#mNew').onclick = () => setTool(tool);
    $('#mSave').onclick = () => { setTool('select'); createDialog(isLine ? 'route' : 'zone', geom); };
    $('#hintCancel').onclick = () => setTool('select');
    return;
  }
  if (tool === 'analyze') {
    setTool('select');
    S.draw.add({ type: 'Feature', id: 'study', properties: {}, geometry: geom });
    runStudy(geom, null, () => { try { S.draw.delete('study'); } catch (e) { /* */ } });
    return;
  }
  const kind = { poi: 'poi', note: 'note', route: 'route', zone: 'zone' }[tool];
  if (!kind) return;
  createDialog(kind, geom, {}, () => {
    try { S.draw.deleteAll(); } catch (e) { /* */ }
    if (kind === 'poi' && S.tool === 'poi') S.draw.changeMode('draw_point');
    else setTool('select');
  });
}

/* ---------------- Crear elemento ---------------- */
function catOptions(kind, current) {
  return UBM.CATS[kind].map((c) => `
    <div class="cat-opt ${c.id === current ? 'on' : ''}" data-c="${c.id}" data-color="${c.color}">
      <span class="sw" style="background:${c.color}">${svgIcon(c.icon || KIND_SVG[kind], 14)}</span>${esc(c.name)}
    </div>`).join('') + `
    <div class="cat-opt cat-add" data-add="1" title="Crear una categoría nueva">
      <span class="sw">${svgIcon('Plus', 14)}</span>Nueva categoría
    </div>`;
}
function fieldInputs(kind, props = {}, cat) {
  return FIELDS[kind].filter((f) => !f.ship || shipOn(props, cat)).map((f) => `
    <div class="field"><label>${f.l}</label>${f.opts
      ? `<select class="input" data-f="${f.k}"><option value="">${f.def || '—'}</option>${f.opts.map((o) => `<option ${props[f.k] === o ? 'selected' : ''}>${o}</option>`).join('')}</select>`
      : `<input class="input" data-f="${f.k}" type="${f.type || 'text'}" value="${esc(props[f.k] ?? '')}">`}</div>`).join('');
}
function readFields(root, kind) {
  const out = {};
  for (const f of FIELDS[kind]) {
    const el = root.querySelector(`[data-f="${f.k}"]`);
    if (!el) continue;
    const v = el.value.trim();
    if (v !== '') out[f.k] = f.type === 'number' ? Number(v) : v;
  }
  return out;
}

const shortName = (kind, cat) => UBM.cat(kind, cat).name.split(' (')[0].split(' / ')[0];
/* Siguiente número libre del nombre automático ("Ruta de recorrido 3"): sigue al mayor existente,
   así al eliminar elementos la numeración se reinicia (si no queda ninguno, vuelve a 1) */
function nextNum(base) {
  const re = new RegExp(`^${base.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')} (\\d+)$`, 'i');
  return S.features.reduce((mx, f) => { const m = re.exec(f.name || ''); return m ? Math.max(mx, +m[1]) : mx; }, 0) + 1;
}
const autoName = (kind, cat) => { const b = shortName(kind, cat); return `${b} ${nextNum(b)}`; };
const KIND_TITLE = { poi: 'Nuevo punto', route: 'Nueva ruta', zone: 'Nueva zona', radius: 'Nuevo radio de influencia', note: 'Nueva nota de campo' };

function createDialog(kind, geometry, props = {}, after, opts = {}) {
  const cats = UBM.CATS[kind];
  let cat = opts.cat || (S.lastCat[kind] && cats.some((c) => c.id === S.lastCat[kind]) ? S.lastCat[kind] : cats[0].id);
  if (opts.name && !props.name) props = { ...props, name: opts.name };
  const metrics = UBM.metrics({ geometry });
  const mtxt = metrics.length ? `Longitud: ${fmtDist(metrics.length)}` : metrics.area ? `Área: ${fmtArea(metrics.area)}` : '';
  let saved = false;
  const m = openModal({
    title: KIND_TITLE[kind], subtitle: mtxt, size: kind === 'poi' ? 'lg' : '',
    body: `
      <div class="field"><label>Categoría</label><div class="cat-grid" style="grid-template-columns:repeat(${kind === 'poi' ? 3 : 2},1fr)">${catOptions(kind, cat)}</div></div>
      <div class="field"><label>${kind === 'note' ? 'Título' : 'Nombre'}</label><input class="input" id="fName" maxlength="200" value="${esc(props.name || autoName(kind, cat))}"></div>
      ${kind === 'poi' ? `<div class="row">${fieldInputs(kind, props).replace(/<div class="field">/g, '<div class="field" style="flex:1 1 45%">')}</div>` : fieldInputs(kind, props, cat)}
      <div class="field"><label>${kind === 'note' ? 'Contenido de la nota' : 'Observaciones'}</label><textarea class="input" id="fDesc" placeholder="Detalles relevantes del levantamiento…"></textarea></div>`,
    foot: '<button class="btn" data-close>Cancelar</button><button class="btn btn-primary" id="fSave"><i data-lucide="check"></i> Guardar</button>',
    onClose: () => { if (!saved && after) after(); },
  });
  const root = m.el;
  if (kind === 'poi') { const rw = root.querySelector('.row'); rw.style.flexWrap = 'wrap'; rw.style.gap = '0 12px'; }
  const nameEl = root.querySelector('#fName');
  let nameTouched = !!props.name;
  nameEl.oninput = () => { nameTouched = true; };
  const pickCat = (id) => {
    cat = id;
    root.querySelectorAll('.cat-opt').forEach((x) => x.classList.toggle('on', x.dataset.c === id));
    if (!nameTouched) nameEl.value = autoName(kind, cat);
  };
  const bindGrid = () => root.querySelectorAll('.cat-opt').forEach((el) => el.onclick = () => {
    if (!el.dataset.add) return pickCat(el.dataset.c);
    categoryDialog(kind, (c) => {
      const grid = root.querySelector('.cat-grid');
      grid.innerHTML = catOptions(kind, c.id); bindGrid(); pickCat(c.id);
      grid.querySelector('.cat-opt.on')?.scrollIntoView({ block: 'nearest' });
    });
  });
  bindGrid();
  // Dirección automática para puntos
  if ((kind === 'poi' || kind === 'note') && geometry.type === 'Point' && !props.direccion) {
    reverseGeocode(...geometry.coordinates).then((r) => {
      const a = r?.address; if (!a) return;
      const dir = [a.road, a.house_number].filter(Boolean).join(' ') + (a.suburb || a.neighbourhood ? `, ${a.suburb || a.neighbourhood}` : '');
      const el = root.querySelector('[data-f="direccion"]');
      if (el && !el.value) el.value = dir;
    });
  }
  root.querySelector('#fSave').onclick = async () => {
    const extra = readFields(root, kind);
    let geom = geometry;
    if (kind === 'radius' && extra.radio_m && props.center && extra.radio_m !== props.radio_m) {
      geom = turf.circle(props.center, extra.radio_m, { units: 'meters', steps: 96 }).geometry;
    }
    let snap = null;
    if (kind === 'route') { snap = rsSnapGeometry(geom, null); geom = snap.geom; }
    const mm = UBM.metrics({ geometry: geom });
    const body = {
      kind, category: cat, name: nameEl.value.trim() || 'Sin nombre',
      description: root.querySelector('#fDesc').value.trim(),
      color: UBM.cat(kind, cat).color,
      geometry: geom,
      properties: { ...Object.fromEntries(Object.entries(props).filter(([k]) => k !== 'name')), ...extra, ...(mm.length ? { length_m: Math.round(mm.length) } : {}), ...(mm.area ? { area_m2: Math.round(mm.area), perimeter_m: Math.round(mm.perimeter) } : {}) },
    };
    try {
      saving(true);
      const f = await API.post(`/projects/${PID}/features`, body);
      saved = true;
      S.lastCat[kind] = cat; localStorage.setItem('ubm-lastcat', JSON.stringify(S.lastCat));
      S.features.push(f);
      refreshMap(); renderList(); renderAnalysis();
      m.close();
      toast(`${f.name} guardado`, 'success');
      if (snap?.links.length) { await rsApplyLinks(snap.links); rsToast(snap); }
      after && after();
      if (kind !== 'poi') select(f.id);
      if (kind === 'route') prtOffer(f);
    } catch (e) { toast(e.message, 'error'); } finally { saving(false); }
  };
}

function saving(on) { $('#saving').classList.toggle('on', on); }

/* ---------------- Selección y detalle ---------------- */
function select(id) {
  const map = S.map;
  if (S.sel && map.getSource('ubm')) map.setFeatureState({ source: 'ubm', id: S.sel }, { sel: false });
  S.sel = id;
  if (id && map.getSource('ubm')) map.setFeatureState({ source: 'ubm', id }, { sel: true });
  document.querySelectorAll('.el').forEach((e) => e.classList.toggle('sel', Number(e.dataset.id) === id));
  renderDetail();
}

function zoomTo(f) {
  if (f.geometry.type === 'Point') S.map.flyTo({ center: f.geometry.coordinates, zoom: Math.max(S.map.getZoom(), 17), duration: 800 });
  else S.map.fitBounds(turf.bbox(f.geometry), { padding: 80, maxZoom: 18, duration: 800 });
}

function renderDetail() {
  const box = $('#detail');
  const f = S.features.find((x) => x.id === S.sel);
  if (!f) { box.classList.add('hidden'); return; }
  const cat = UBM.cat(f.kind, f.category);
  const p = f.properties || {};
  const mm = UBM.metrics(f);
  const custom = Object.entries(p).filter(([k, v]) => !RESERVED.has(k) && typeof v !== 'object');
  const metricRows = [
    mm.length ? ['Longitud', fmtDist(mm.length)] : null,
    p.duration_s ? ['Tiempo estimado', `${Math.round(p.duration_s / 60)} min (${PROFILES[p.profile]?.[0] || ''})`] : null,
    mm.area ? ['Área', fmtArea(mm.area)] : null,
    mm.perimeter ? ['Perímetro', fmtDist(mm.perimeter)] : null,
    f.geometry.type === 'Point' ? ['Coordenadas', `${f.geometry.coordinates[1].toFixed(6)}, ${f.geometry.coordinates[0].toFixed(6)}`] : null,
    ['Registrado por', esc(f.created_by_name || '—')],
    ['Fecha', fmtDateTime(f.created_at)],
  ].filter(Boolean);

  box.innerHTML = `
    <div class="detail-head">
      <button class="btn btn-ghost btn-sm btn-icon" id="dBack" title="Volver"><i data-lucide="chevron-left"></i></button>
      <span class="sw" style="background:${f.color}">${svgIcon(cat.icon || KIND_SVG[f.kind], 17)}</span>
      <div class="t"><b>${esc(f.name)}</b><span>${esc(cat.name)}</span></div>
      <button class="btn btn-ghost btn-sm btn-icon" id="dZoom" title="Acercar"><i data-lucide="scan"></i></button>
    </div>
    <div class="detail-body">
      ${isLinked(f) ? `<div class="d-linked"><i data-lucide="link-2"></i><span>Vinculado desde <b>${esc(f.src_project_name || 'otro proyecto')}</b>${f.src_project_code ? ` (${esc(f.src_project_code)})` : ''}. Lo que cambies aquí se guarda también en ese proyecto.</span></div>` : ''}
      ${f.kind === 'poi' ? cstPoiHTML(f) + shpPoiHTML(f) : ''}
      <div class="field"><label>Nombre</label><input class="input" id="dName" value="${esc(f.name)}"></div>
      <div class="field"><label>Categoría</label><select class="input" id="dCat">${catSelectOptions(f.kind, f.category)}</select></div>
      <div class="field"><label>Color</label><div class="colors" id="dColors">${[...new Set([cat.color, ...PALETTE])].map((c) => `<button style="background:${c}" data-c="${c}" class="${c === f.color ? 'on' : ''}"></button>`).join('')}<input type="color" id="dColor" value="${f.color.slice(0, 7)}" style="width:24px;height:24px;border:0;padding:0;background:none;cursor:pointer"></div></div>
      ${fieldInputs(f.kind, p, f.category)}
      <div class="field"><label>${f.kind === 'note' ? 'Contenido' : 'Observaciones'}</label><textarea class="input" id="dDesc">${esc(f.description || '')}</textarea></div>
      <div class="field"><label style="display:flex;justify-content:space-between;align-items:center">Atributos adicionales <button class="btn btn-ghost btn-sm" id="addAttr"><i data-lucide="plus"></i> Agregar</button></label>
        <div class="attrs" id="attrs">${custom.map(([k, v]) => attrRow(k, v)).join('')}</div></div>
      <dl class="kv" style="margin-top:8px;background:var(--surface-2);border:1px solid var(--border);border-radius:10px;padding:10px 12px">${metricRows.map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join('')}</dl>
      ${f.kind === 'route' ? '<div class="rd-sum" id="rdSum"></div>' : ''}
      ${f.kind === 'route' ? routeSheetHTML(f) : ''}
      ${f.kind === 'poi' ? nearbyHTML(f) : ''}
      ${['zone', 'radius', 'route'].includes(f.kind) ? `<div class="btn-col" style="margin-top:14px">
        ${f.kind !== 'route' ? '<button class="btn btn-sm btn-primary" id="dTrace" title="Delinea como rutas todas las calles dentro de la zona"><i data-lucide="spline"></i> Trazar pistas de la zona (rutas)</button>' : ''}
        ${f.kind !== 'route' && zoneRoutes(f).length ? `<button class="btn btn-sm btn-danger" id="dDelRoutes" title="Elimina todas las rutas de esta zona (las trazadas automáticamente y las dibujadas dentro de ella)"><i data-lucide="trash-2"></i> Eliminar rutas de la zona (${zoneRoutes(f).length})</button>` : ''}
        ${f.kind !== 'route' ? '<button class="btn btn-sm" id="dSector"><i data-lucide="grid-3x3"></i> Sectorizar zona (dividir en sectores)</button>' : ''}
        ${f.kind === 'route' ? `<button class="btn btn-sm" id="dPart" title="Dibuja otro tramo de esta misma ruta, aunque esté separado (con huecos)"><i data-lucide="spline"></i> Agregar tramo separado${f.geometry.type === 'MultiLineString' ? ` (${f.geometry.coordinates.length} tramos)` : ''}</button>` : ''}
        ${f.kind === 'route' && f.geometry.type === 'MultiLineString' ? '<button class="btn btn-sm" id="dPartJoin" title="Une todos los tramos en una sola línea continua"><i data-lucide="link"></i> Unir tramos</button>' : ''}
        ${f.kind === 'route' && f.geometry.type === 'MultiLineString' ? '<button class="btn btn-sm" id="dPartRm" title="Quita uno de los tramos de la ruta"><i data-lucide="eraser"></i> Quitar un tramo</button>' : ''}
        ${f.kind === 'route' ? '<button class="btn btn-sm btn-primary" id="dSplit" title="Corta la ruta en un punto: quedan 2 tramos unidos, cada uno con su tipo de pista"><i data-lucide="scissors"></i> Dividir ruta en tramos</button>' : ''}
        ${f.kind === 'route' ? '<button class="btn btn-sm" id="dJoin" title="Pega los extremos y vértices a las rutas cercanas y crea nodos de unión en los cruces"><i data-lucide="git-merge"></i> Unir con rutas cercanas</button>' : ''}
        ${f.kind === 'route' ? '<button class="btn btn-sm" id="dCorr"><i data-lucide="move-horizontal"></i> Crear corredor de la ruta</button>' : ''}
        ${f.kind !== 'route' ? `<button class="btn btn-sm" id="dInside"><i data-lucide="map-pin"></i> ${S.features.filter((x) => x.kind === 'poi' && turf.booleanPointInPolygon(x.geometry.coordinates, f.geometry)).length} puntos dentro de la zona</button>` : ''}
      </div>` : ''}
      ${(f.kind === 'zone' || f.kind === 'radius') ? `
      <div style="margin-top:16px;border-top:1px solid var(--border);padding-top:14px">
        <h4 style="font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:.07em;color:var(--text-3);margin-bottom:10px;display:flex;justify-content:space-between;align-items:center">Estudio de zona
          <button class="btn btn-sm" id="dStudy"><i data-lucide="scan-search"></i> ${p.estudio ? 'Actualizar' : 'Analizar'}</button></h4>
          ${S.lastStudy?.featureId === f.id ? '<button class="btn btn-sm btn-block" id="dImport" style="margin-bottom:12px"><i data-lucide="download"></i> Agregar negocios encontrados como puntos</button>' : ''}
          ${p.estudio ? UBMA.render(p.estudio) : '<p class="subtle" style="font-size:12.5px;margin:0">Analiza vías, avenidas, estado de pistas, negocios y edificaciones dentro de esta zona.</p>'}
        </div>` : ''}
    </div>
    <div class="detail-foot">
      <button class="btn btn-primary" id="dSave" style="flex:1"><i data-lucide="save"></i> Guardar</button>
      ${f.kind !== 'radius' ? '<button class="btn btn-icon" id="dShape" title="Editar forma / mover"><i data-lucide="pen-tool"></i></button>' : ''}
      <button class="btn btn-icon btn-danger" id="dDel" title="Eliminar"><i data-lucide="trash-2"></i></button>
    </div>`;
  box.classList.remove('hidden');
  icons(box);
  if (f.kind === 'route') {
    rdSumFill(f.id);
    const bj = $('#dJoin');
    if (bj) bj.onclick = async () => {
      const res = rsSnapGeometry(f.geometry, f.id);
      if (!res.links.length && !res.n) return toast('No hay otra ruta lo bastante cerca para unir. Acerca el mapa al punto de unión (la distancia de unión depende del zoom).', 'info', 5000);
      bj.disabled = true;
      const g = res.geom;
      await updateFeature(f, { geometry: g, properties: { ...f.properties, length_m: Math.round(UBM.metrics({ geometry: g }).length) } }, true);
      await rsApplyLinks(res.links); rsToast(res);
    };
    const se = box.querySelector('[data-f="sentido"]');
    if (se) se.onchange = () => { // vista previa inmediata de las flechas (se conserva al Guardar)
      f.properties = { ...(f.properties || {}), sentido: se.value };
      if (!se.value) delete f.properties.sentido;
      UBM.setData(S.map, currentData()); setTimeout(() => rdSumFill(f.id), 50);
    };
  }
  let color = f.color;
  $('#dBack').onclick = () => select(null);
  $('#dZoom').onclick = () => zoomTo(f);
  box.querySelectorAll('#dColors button').forEach((b) => b.onclick = () => {
    color = b.dataset.c; box.querySelectorAll('#dColors button').forEach((x) => x.classList.toggle('on', x === b));
  });
  $('#dColor').oninput = (e) => { color = e.target.value; box.querySelectorAll('#dColors button').forEach((x) => x.classList.remove('on')); };
  if ($('#dCat')) bindCatSelect($('#dCat'), f.kind, (id) => {
    const nc = UBM.cat(f.kind, id).color; color = nc;
    box.querySelectorAll('#dColors button').forEach((x) => x.classList.toggle('on', x.dataset.c === nc));
  });
  $('#addAttr').onclick = () => { $('#attrs').insertAdjacentHTML('beforeend', attrRow('', '')); bindAttrs(); };
  bindAttrs();
  $('#dSave').onclick = async () => {
    const props = { ...p };
    for (const fl of FIELDS[f.kind]) delete props[fl.k];
    for (const [k] of custom) delete props[k];
    Object.assign(props, readFields(box, f.kind));
    box.querySelectorAll('.attr').forEach((a) => {
      const k = a.querySelector('[data-k]').value.trim(), v = a.querySelector('[data-v]').value.trim();
      if (k && !RESERVED.has(k)) props[k] = v;
    });
    let geometry = f.geometry;
    if (f.kind === 'radius' && props.radio_m && props.center) {
      geometry = turf.circle(props.center, Number(props.radio_m), { units: 'meters', steps: 96 }).geometry;
      const mm2 = UBM.metrics({ geometry }); props.area_m2 = Math.round(mm2.area); props.perimeter_m = Math.round(mm2.perimeter);
    }
    await updateFeature(f, { name: $('#dName').value.trim(), category: $('#dCat')?.value || f.category, color, description: $('#dDesc').value.trim(), properties: props, geometry });
  };
  if ($('#dShape')) $('#dShape').onclick = () => startEditShape(f);
  $('#dDel').onclick = () => deleteFeature(f);
  if ($('#dStudy')) $('#dStudy').onclick = () => runStudy(f.geometry, f);
  if (f.kind === 'route') bindRouteSheet(f);
  if (f.kind === 'poi') bindNearby();
  if ($('#dSector')) $('#dSector').onclick = () => sectorizeDialog(f);
  if ($('#dTrace')) $('#dTrace').onclick = () => roadTraceDialog(f);
  if ($('#dSplit')) $('#dSplit').onclick = () => splStart(f);
  document.querySelectorAll('[data-shipcfg]').forEach((b) => b.onclick = () => shipPanel());
  document.querySelectorAll('[data-cstcalc]').forEach((b) => b.onclick = () => cstCalcFor(b.dataset.cstcalc));
  if ($('#dPart')) $('#dPart').onclick = () => prtStart(f);
  if ($('#dPartRm')) $('#dPartRm').onclick = () => prtRemoveStart(f);
  if ($('#dPartJoin')) $('#dPartJoin').onclick = () => prtUnify(f);
  if ($('#dDelRoutes')) $('#dDelRoutes').onclick = () => deleteZoneRoutes(f);
  if ($('#dCorr')) $('#dCorr').onclick = () => corridorDialog(f);
  if ($('#dInside')) $('#dInside').onclick = () => {
    const ids = new Set(S.features.filter((x) => x.kind === 'poi' && turf.booleanPointInPolygon(x.geometry.coordinates, f.geometry)).map((x) => x.id));
    S.listFilter = { ids, label: `Puntos dentro de "${f.name}"` };
    openTab('elements'); renderList();
  };
  if ($('#dImport')) $('#dImport').onclick = () => {
    const existing = new Set(S.features.map((x) => x.properties?.osm).filter(Boolean));
    const items = S.lastStudy.result.pois.items.filter((i) => !existing.has(i.osm));
    if (!items.length) return toast('No hay establecimientos nuevos para agregar', 'info');
    importStudyPois(items);
  };
}
function attrRow(k, v) {
  return `<div class="attr"><input class="input" data-k placeholder="Atributo" value="${esc(k)}" style="flex:0 0 40%"><input class="input" data-v placeholder="Valor" value="${esc(v)}"><button class="btn btn-ghost btn-sm btn-icon" data-rm title="Quitar"><i data-lucide="x"></i></button></div>`;
}
function bindAttrs() {
  icons($('#attrs'));
  $('#attrs').querySelectorAll('[data-rm]').forEach((b) => b.onclick = () => b.closest('.attr').remove());
}

async function updateFeature(f, patch, quiet) {
  try {
    saving(true);
    const upd = await API.put(`/projects/${PID}/features/${f.id}`, patch);
    Object.assign(f, upd);
    refreshMap(); renderList(); renderAnalysis();
    if (S.sel === f.id) renderDetail();
    if (!quiet) toast('Cambios guardados', 'success');
    return true;
  } catch (e) { toast(e.message, 'error'); return false; } finally { saving(false); }
}

/* Rutas de una zona: las trazadas para ella y las que no pertenecen a otra zona pero pasan por ella */
function zoneRoutes(z) {
  if (!/Polygon/.test(z.geometry?.type)) return [];
  const zg = turf.feature(z.geometry);
  return S.features.filter((r) => r.kind === 'route' && (r.properties?.zona_id === z.id
    || (!r.properties?.zona_id && (() => { try { return turf.booleanIntersects(turf.feature(r.geometry), zg); } catch (e) { return false; } })())));
}
async function deleteZoneRoutes(z) {
  const list = zoneRoutes(z);
  if (!list.length) return toast('Esta zona no tiene rutas', 'info');
  const auto = list.filter((r) => r.properties?.zona_id === z.id).length;
  const km = list.reduce((a, r) => a + (UBM.metrics(r).length || 0), 0);
  if (!(await confirmDialog('Eliminar rutas de la zona',
    `Se eliminarán ${list.length} rutas de "${z.name}" (${fmtDist(km)}): ${auto} trazadas automáticamente y ${list.length - auto} dibujadas dentro de la zona. Esta acción no se puede deshacer.`,
    `Eliminar ${list.length} rutas`))) return;
  try {
    saving(true);
    const ids = list.map((r) => r.id);
    const r = await API.post(`/projects/${PID}/features/bulk-delete`, { ids });
    const del = new Set(ids);
    S.features = S.features.filter((x) => !del.has(x.id));
    refreshMap(); renderList(); renderAnalysis(); renderDetail();
    toast(`${r.deleted} rutas eliminadas de "${z.name}"`, 'success');
  } catch (e) { toast(e.message, 'error'); } finally { saving(false); }
}

/* ---------- Selección múltiple en la lista (eliminar varios a la vez) ---------- */
function pickToggle(on = !S.pick) {
  S.pick = on ? new Set() : null; S.pickLast = null;
  if (on) select(null);
  $('#elPickBtn').classList.toggle('on', !!S.pick);
  renderList();
  if (on) toast('Toca los elementos para marcarlos. Mayús + clic marca un rango. Usa el buscador para encontrar, por ejemplo, "Sector".', 'info', 4500);
}
function pickRow(id, shift, vis) {
  const f = S.features.find((x) => x.id === id);
  if (!f || isLinked(f)) return;
  const ids = vis.filter((x) => !isLinked(x)).map((x) => x.id);
  if (shift && S.pickLast != null && ids.includes(S.pickLast)) {
    const [a, b] = [ids.indexOf(S.pickLast), ids.indexOf(id)].sort((x, y) => x - y);
    const on = !S.pick.has(id);
    ids.slice(a, b + 1).forEach((x) => (on ? S.pick.add(x) : S.pick.delete(x)));
  } else S.pick.has(id) ? S.pick.delete(id) : S.pick.add(id);
  S.pickLast = id;
  renderList();
}
function pickBind(list, vis, groups) {
  const bar = $('#elPickBar');
  if (!S.pick) { bar.classList.add('hidden'); return; }
  // limpia ids que ya no existen
  const alive = new Set(S.features.map((f) => f.id));
  [...S.pick].forEach((id) => { if (!alive.has(id)) S.pick.delete(id); });
  list.querySelectorAll('[data-gpick]').forEach((b) => b.onclick = (e) => {
    e.stopPropagation();
    const own = (groups[b.dataset.gpick] || []).filter((f) => !isLinked(f));
    const all = own.every((f) => S.pick.has(f.id));
    own.forEach((f) => (all ? S.pick.delete(f.id) : S.pick.add(f.id)));
    renderList();
  });
  const own = vis.filter((f) => !isLinked(f));
  const allVis = own.length && own.every((f) => S.pick.has(f.id));
  const n = S.pick.size;
  const area = [...S.pick].map((id) => S.features.find((f) => f.id === id)).reduce((a, f) => a + (UBM.metrics(f).area || 0), 0);
  bar.classList.remove('hidden');
  bar.innerHTML = `<div class="pb-info"><b>${n}</b> seleccionado${n === 1 ? '' : 's'}${area ? ` <span>${fmtArea(area)}</span>` : ''}</div>
    <button class="btn btn-sm" id="pbAll">${allVis ? 'Quitar todos' : `Todos (${own.length})`}</button>
    <button class="btn btn-sm" id="pbCancel">Cancelar</button>
    <button class="btn btn-sm btn-danger" id="pbDel" ${n ? '' : 'disabled'}>${svgIcon('Trash2', 14)} Eliminar${n ? ` ${n}` : ''}</button>`;
  $('#pbAll').onclick = () => { own.forEach((f) => (allVis ? S.pick.delete(f.id) : S.pick.add(f.id))); renderList(); };
  $('#pbCancel').onclick = () => pickToggle(false);
  $('#pbDel').onclick = pickDelete;
}
async function pickDelete() {
  const list = [...S.pick].map((id) => S.features.find((f) => f.id === id)).filter((f) => f && !isLinked(f));
  if (!list.length) return;
  const names = list.slice(0, 6).map((f) => f.name).join(', ') + (list.length > 6 ? ` y ${list.length - 6} más` : '');
  if (!(await confirmDialog('Eliminar elementos', `Se eliminarán ${list.length} elemento${list.length === 1 ? '' : 's'} del mapa: ${names}. Esta acción no se puede deshacer.`, `Eliminar ${list.length}`))) return;
  try {
    saving(true);
    const ids = list.map((f) => f.id);
    const r = await API.post(`/projects/${PID}/features/bulk-delete`, { ids });
    const del = new Set(ids);
    S.features = S.features.filter((x) => !del.has(x.id));
    S.pick = new Set();
    refreshMap(); renderList(); renderAnalysis(); renderDetail();
    toast(`${r.deleted} elemento${r.deleted === 1 ? '' : 's'} eliminado${r.deleted === 1 ? '' : 's'}`, 'success');
  } catch (e) { toast(e.message, 'error'); } finally { saving(false); }
}

async function deleteFeature(f) {
  if (!(await confirmDialog('Eliminar elemento', `¿Eliminar "${f.name}" del mapa? Esta acción no se puede deshacer.`))) return;
  try {
    await API.del(`/projects/${PID}/features/${f.id}`);
    S.features = S.features.filter((x) => x.id !== f.id);
    select(null); refreshMap(); renderList(); renderAnalysis();
    toast('Elemento eliminado', 'success');
  } catch (e) { toast(e.message, 'error'); }
}

/* Editar geometría */
function startEditShape(f) {
  setTool('select');
  S.editing = f;
  refreshMap();
  S.draw.add({ type: 'Feature', id: 'edit', properties: {}, geometry: f.geometry });
  if (f.geometry.type === 'Point') S.draw.changeMode('simple_select', { featureIds: ['edit'] });
  else S.draw.changeMode('direct_select', { featureId: 'edit' });
  renderHint(`<i data-lucide="pen-tool"></i><span>${f.geometry.type === 'Point' ? 'Arrastra el punto a su nueva ubicación.' : 'Arrastra los vértices; clic en los puntos medios para agregar más.'}</span>
    <button class="btn btn-sm" id="eCancel">Cancelar</button><button class="btn btn-sm btn-primary" id="eSave">Guardar forma</button>`);
  $('#eCancel').onclick = cancelEditShape;
  $('#eSave').onclick = async () => {
    let g = S.draw.get('edit')?.geometry;
    if (!g) return cancelEditShape();
    const snap = f.kind === 'route' ? rsSnapGeometry(g, f.id) : null;
    if (snap) g = snap.geom;
    const mm = UBM.metrics({ geometry: g });
    const props = { ...f.properties };
    if (mm.length) props.length_m = Math.round(mm.length);
    if (mm.area) { props.area_m2 = Math.round(mm.area); props.perimeter_m = Math.round(mm.perimeter); }
    S.editing = null;
    try { S.draw.deleteAll(); } catch (e) { /* */ }
    renderHint();
    await updateFeature(f, { geometry: g, properties: props });
    if (snap?.links.length) { await rsApplyLinks(snap.links); rsToast(snap); }
  };
}
function cancelEditShape() {
  S.editing = null;
  try { S.draw.deleteAll(); S.draw.changeMode('simple_select'); } catch (e) { /* */ }
  refreshMap(); renderHint();
}

/* ---------------- Estudio de zona ---------------- */
async function runStudy(geom, feature, done) {
  if (!feature) openTab('analysis');
  const prog = (t) => { const target = $('#studyResult'); if (target) target.innerHTML = `<div style="display:flex;gap:10px;align-items:center;padding:8px 0"><span class="spinner"></span><span class="muted">${t}</span></div>`; };
  if (feature) { const b = $('#dStudy'); if (b) { b.disabled = true; b.innerHTML = '<span class="spinner" style="width:14px;height:14px"></span> Analizando…'; } }
  prog('Preparando estudio…');
  try {
    const r = await UBMA.study(geom, prog);
    S.lastStudy = { result: r, featureId: feature?.id || null, geom };
    if (feature) {
      await updateFeature(feature, { properties: { ...feature.properties, estudio: UBMA.compact(r) } }, true);
      toast('Estudio de zona actualizado', 'success');
    }
    renderStudyResult();
  } catch (e) {
    toast(e.message, 'error');
    if ($('#studyResult')) $('#studyResult').innerHTML = '';
    if (feature) renderDetail();
  } finally { done && done(); }
}

function renderStudyResult() {
  const box = $('#studyResult');
  if (!box) return;
  const st = S.lastStudy;
  if (!st) { box.innerHTML = ''; return; }
  const f = st.featureId && S.features.find((x) => x.id === st.featureId);
  const existing = new Set(S.features.map((x) => x.properties?.osm).filter(Boolean));
  const importable = st.result.pois.items.filter((i) => !existing.has(i.osm));
  box.innerHTML = `
    <div class="note-box" style="background:var(--primary-50);border-color:#c7d6ff;color:var(--primary-600);margin-bottom:12px"><i data-lucide="scan-search"></i><span>${f ? `Resultado para <b>${esc(f.name)}</b>` : 'Resultado del área dibujada'}</span></div>
    ${UBMA.render(st.result)}
    <div class="btn-col" style="margin-top:12px">
      ${importable.length ? `<button class="btn btn-sm" id="stImport"><i data-lucide="download"></i> Agregar ${importable.length} negocios/servicios como puntos</button>` : ''}
      ${!f ? '<button class="btn btn-sm" id="stSaveZone"><i data-lucide="hexagon"></i> Guardar área como zona de estudio</button>' : ''}
    </div>`;
  icons(box);
  if ($('#stImport')) $('#stImport').onclick = () => importStudyPois(importable);
  if ($('#stSaveZone')) $('#stSaveZone').onclick = () => {
    const g = S.lastStudy.geom;
    if (g) createDialog('zone', g, { estudio: UBMA.compact(st.result) });
  };
}

async function importStudyPois(items) {
  const groups = UBMA.POI_GROUPS.filter((g) => items.some((i) => i.group === g.id));
  const m = openModal({
    title: 'Agregar establecimientos al mapa', subtitle: 'Selecciona los tipos que deseas incorporar como puntos del proyecto.',
    body: groups.map((g) => `<label style="display:flex;gap:10px;align-items:center;padding:6px 0;cursor:pointer"><input type="checkbox" data-g="${g.id}" ${g.id !== 'otros' && g.id !== 'culto' ? 'checked' : ''}><i class="dot" style="color:${g.color}"></i>${g.name}<span class="subtle" style="margin-left:auto">${items.filter((i) => i.group === g.id).length}</span></label>`).join(''),
    foot: '<button class="btn" data-close>Cancelar</button><button class="btn btn-primary" id="ok"><i data-lucide="download"></i> Agregar</button>',
  });
  m.el.querySelector('#ok').onclick = async () => {
    const on = new Set([...m.el.querySelectorAll('[data-g]:checked')].map((c) => c.dataset.g));
    const list = items.filter((i) => on.has(i.group)).map((i) => ({
      kind: 'poi', category: i.cat, name: i.name, color: UBM.cat('poi', i.cat).color,
      geometry: { type: 'Point', coordinates: [i.lng, i.lat] },
      properties: { osm: i.osm, rubro: i.rubro, direccion: i.direccion || undefined, contacto: i.contacto || undefined, horario: i.horario || undefined, fuente: 'OpenStreetMap', estado: 'Pendiente' },
    }));
    if (!list.length) return m.close();
    try {
      saving(true);
      const created = await API.post(`/projects/${PID}/features`, list);
      S.features.push(...created);
      refreshMap(); renderList(); renderAnalysis(); renderStudyResult();
      m.close(); toast(`${created.length} puntos agregados`, 'success');
    } catch (e) { toast(e.message, 'error'); } finally { saving(false); }
  };
}

/* ---------------- Panel: elementos ---------------- */
/* Filtro avanzado de la lista */
const LF_DEF = () => ({ kinds: [], cat: '', estado: '', vis: 'all', zone: '', sort: 'def' });
S.lf = LF_DEF(); S.lfOpen = false; S.collapsed = new Set();
function lfActive() { const f = S.lf; return f.kinds.length + !!f.cat + !!f.estado + (f.vis !== 'all') + !!f.zone + (f.sort !== 'def'); }
function lfInZone(f, zg) {
  try {
    const g = f.geometry;
    if (g.type === 'Point') return turf.booleanPointInPolygon(g.coordinates, zg);
    return turf.booleanIntersects(turf.feature(g), turf.feature(zg));
  } catch (e) { return false; }
}
function renderAdv() {
  const box = $('#elAdv'), F = S.lf;
  $('#elFBtn').classList.toggle('on', S.lfOpen || lfActive() > 0);
  const n = lfActive(), badge = $('#elFCount');
  badge.hidden = !n; badge.textContent = n;
  box.classList.toggle('hidden', !S.lfOpen);
  if (!S.lfOpen) return;
  const cats = [...new Set(S.features.map((f) => `${f.kind}:${f.category}`))]
    .map((k) => { const [kind, id] = k.split(':'); return { k, kind, label: UBM.cat(kind, id).name }; })
    .sort((a, b) => a.kind.localeCompare(b.kind) || a.label.localeCompare(b.label));
  const estados = [...new Set(S.features.map((f) => f.properties?.estado).filter(Boolean))].sort();
  const zones = S.features.filter((f) => (f.kind === 'zone' || f.kind === 'radius') && /Polygon/.test(f.geometry?.type));
  const opt = (v, l, cur) => `<option value="${esc(v)}" ${v === cur ? 'selected' : ''}>${esc(l)}</option>`;
  box.innerHTML = `
    <div class="full"><label>Tipo</label><div class="seg" id="lfKinds">${Object.keys(UBM.KIND_LABEL).map((k) => `<button data-k="${k}" class="${F.kinds.includes(k) ? 'on' : ''}">${svgIcon(KIND_SVG[k], 12)} ${UBM.KIND_LABEL[k]}</button>`).join('')}</div></div>
    <div class="full"><label>Categoría</label><select class="input" id="lfCat">${opt('', 'Todas las categorías', F.cat)}${Object.keys(UBM.KIND_LABEL).map((kind) => { const l = cats.filter((c) => c.kind === kind); return l.length ? `<optgroup label="${UBM.KIND_LABEL[kind]}">${l.map((c) => opt(c.k, c.label, F.cat)).join('')}</optgroup>` : ''; }).join('')}</select></div>
    <div class="full"><label>Dentro de la zona</label><select class="input" id="lfZone">${opt('', 'Cualquier lugar', F.zone)}${zones.map((z) => opt(String(z.id), z.name, F.zone)).join('')}</select></div>
    <div><label>Estado</label><select class="input" id="lfEst">${opt('', 'Todos', F.estado)}${estados.map((e) => opt(e, e, F.estado)).join('')}</select></div>
    <div><label>Visibilidad</label><select class="input" id="lfVis">${opt('all', 'Todos', F.vis)}${opt('on', 'Visibles', F.vis)}${opt('off', 'Ocultos', F.vis)}</select></div>
    <div class="full"><label>Ordenar por</label><select class="input" id="lfSort">${opt('def', 'Orden de creación', F.sort)}${opt('new', 'Más recientes primero', F.sort)}${opt('az', 'Nombre (A → Z)', F.sort)}${opt('za', 'Nombre (Z → A)', F.sort)}${opt('big', 'Longitud / área (mayor primero)', F.sort)}${opt('cat', 'Categoría', F.sort)}</select></div>
    <div class="adv-foot"><span id="lfRes"></span><button class="btn btn-ghost btn-sm" id="lfReset"><i data-lucide="rotate-ccw"></i> Limpiar</button></div>`;
  icons(box);
  box.querySelectorAll('#lfKinds button').forEach((b) => b.onclick = () => {
    const k = b.dataset.k; F.kinds = F.kinds.includes(k) ? F.kinds.filter((x) => x !== k) : [...F.kinds, k]; renderList();
  });
  const bind = (id, key) => { box.querySelector(id).onchange = (e) => { F[key] = e.target.value; renderList(); }; };
  bind('#lfCat', 'cat'); bind('#lfZone', 'zone'); bind('#lfEst', 'estado'); bind('#lfVis', 'vis'); bind('#lfSort', 'sort');
  box.querySelector('#lfReset').onclick = () => { S.lf = LF_DEF(); renderList(); };
}
function renderList() {
  const q = ($('#elFilter').value || '').trim().toLowerCase();
  const F = S.lf;
  renderAdv();
  const chips = $('#kindChips');
  chips.innerHTML = Object.keys(UBM.KIND_LABEL).map((k) => {
    const n = S.features.filter((f) => f.kind === k).length;
    return `<button class="chip ${S.hiddenKinds.has(k) ? 'off' : ''}" data-k="${k}" title="${UBM.KIND_LABEL[k]}: ${S.hiddenKinds.has(k) ? 'mostrar' : 'ocultar'} en el mapa">${svgIcon(KIND_SVG[k], 12)}<b>${n}</b></button>`;
  }).join('') + (S.features.some(isLinked) ? `<button class="chip chip-link ${S.hideLinked ? 'off' : ''}" id="chipLinked" title="Elementos de proyectos vinculados: ${S.hideLinked ? 'mostrar' : 'ocultar'} todos en el mapa">${svgIcon('Link2', 12)}<b>${S.features.filter(isLinked).length}</b></button>` : '');
  if ($('#chipLinked')) $('#chipLinked').onclick = () => { S.hideLinked = !S.hideLinked; refreshMap(); renderList(); lgRender(true); toast(S.hideLinked ? 'Elementos vinculados ocultos en el mapa' : 'Elementos vinculados visibles', 'info', 1800); };
  chips.querySelectorAll('.chip[data-k]').forEach((c) => c.onclick = () => {
    const k = c.dataset.k;
    S.hiddenKinds.has(k) ? S.hiddenKinds.delete(k) : S.hiddenKinds.add(k);
    refreshMap(); renderList();
  });
  const list = $('#elList');
  const shipList = typeof shpActive === 'function' && shpActive() && shpZones().length > 0;
  const LF = S.listFilter;
  const bar = $('#elBar');
  if (!S.features.length) {
    bar.classList.remove('on');
    list.innerHTML = `<div class="empty"><i data-lucide="map-pinned"></i><h4>Proyecto listo para mapear</h4><p class="subtle" style="font-size:13px">Usa las herramientas de la izquierda para marcar negocios, viviendas, rutas y zonas.</p>
      <div class="btn-col" style="width:100%;max-width:228px;margin:12px auto 0"><button class="btn btn-sm btn-primary" style="justify-content:center" data-t="poi"><i data-lucide="map-pin-plus"></i> Marcar un punto</button><button class="btn btn-sm" style="justify-content:center" data-t="zone"><i data-lucide="pentagon"></i> Dibujar una zona</button><button class="btn btn-sm" style="justify-content:center" data-t="analyze"><i data-lucide="scan-search"></i> Estudiar el área</button></div></div>`;
    icons(list);
    list.querySelectorAll('[data-t]').forEach((b) => b.onclick = () => setTool(b.dataset.t));
    return;
  }
  const zone = F.zone ? S.features.find((z) => z.id === Number(F.zone)) : null;
  if (F.zone && !zone) F.zone = '';
  const match = (f) => {
    if (!lgPass(f)) return false;
    if (LF && !(f.kind === 'poi' && LF.ids.has(f.id))) return false;
    if (F.kinds.length && !F.kinds.includes(f.kind)) return false;
    if (F.cat && `${f.kind}:${f.category}` !== F.cat) return false;
    if (F.estado && f.properties?.estado !== F.estado) return false;
    if (F.vis === 'on' && !f.visible) return false;
    if (F.vis === 'off' && f.visible) return false;
    if (zone && (f.id === zone.id || !lfInZone(f, zone.geometry))) return false;
    if (q && !`${f.name} ${UBM.cat(f.kind, f.category).name} ${f.description || ''} ${Object.values(f.properties || {}).filter((v) => typeof v !== 'object').join(' ')}`.toLowerCase().includes(q)) return false;
    return true;
  };
  const size = (f) => { const mm = UBM.metrics(f); return mm.length || mm.area || 0; };
  const sorters = {
    new: (a, b) => b.id - a.id,
    az: (a, b) => a.name.localeCompare(b.name, 'es', { numeric: true }),
    za: (a, b) => b.name.localeCompare(a.name, 'es', { numeric: true }),
    big: (a, b) => size(b) - size(a),
    cat: (a, b) => UBM.cat(a.kind, a.category).name.localeCompare(UBM.cat(b.kind, b.category).name) || a.name.localeCompare(b.name, 'es', { numeric: true }),
  };
  let total = 0;
  const pickVis = [], pickGroups = {};
  const html = Object.keys(UBM.KIND_LABEL).map((k) => {
    const items = S.features.filter((f) => f.kind === k && match(f));
    if (sorters[F.sort]) items.sort(sorters[F.sort]);
    if (!items.length) return '';
    total += items.length;
    pickGroups[k] = items;
    const closed = S.collapsed.has(k);
    const sum = k === 'route' ? fmtDist(items.reduce((a, f) => a + (UBM.metrics(f).length || 0), 0)) : k === 'zone' ? fmtArea(items.reduce((a, f) => a + (UBM.metrics(f).area || 0), 0)) : '';
    return `<div class="el-group ${closed ? 'closed' : ''}"><h5 data-g="${k}">${svgIcon('ChevronDown', 12)}<span>${UBM.KIND_LABEL[k]}</span>${sum ? `<span class="km">· ${sum}</span>` : ''}<span class="n">${items.length}</span>${S.pick ? (() => { const own = items.filter((f) => !isLinked(f)); const all = own.length && own.every((f) => S.pick.has(f.id)); return `<button class="g-pick ${all ? 'on' : ''}" data-gpick="${k}" title="${all ? 'Quitar' : 'Seleccionar'} todos los ${UBM.KIND_LABEL[k].toLowerCase()} de la lista">${svgIcon('Check', 11)} Todos</button>`; })() : ''}<button class="g-eye ${S.hiddenKinds.has(k) ? 'off' : ''}" data-geye="${k}" title="${S.hiddenKinds.has(k) ? 'Mostrar' : 'Ocultar'} todos los ${UBM.KIND_LABEL[k].toLowerCase()} en el mapa">${svgIcon(S.hiddenKinds.has(k) ? 'EyeOff' : 'Eye', 14)}</button></h5>${closed ? '' : items.map((f) => {
      const cat = UBM.cat(k, f.category), mm = UBM.metrics(f);
      const metric = Array.isArray(f.properties?.paradas) ? `${f.properties.paradas.length - 1} par.` : mm.length ? fmtDist(mm.length) : mm.area ? fmtArea(mm.area) : '';
      const shipTxt = k === 'poi' && f.properties?.envio_ruta?.precio != null && !f.properties?.es_tienda ? `Envío ${UBM.money(f.properties.envio_ruta.precio)} (${f.properties.envio_ruta.vehiculo || 'ruta'})` : k === 'poi' && shipList ? (f.properties?.es_tienda ? 'Tienda' : (() => { const z = shpFind(f.geometry.coordinates); return z ? `Envío ${UBM.money(UBM.shipCost(z))}` : 'Sin cobertura'; })()) : '';
      const sub = [shipTxt, cat.name, k === 'poi' ? (f.properties?.estado || f.properties?.direccion) : f.properties?.tipo_via].filter(Boolean).join(' · ');
      if (S.pick) pickVis.push(f);
      const pk = S.pick ? (isLinked(f) ? `<span class="pk dis" title="Elemento vinculado: se elimina desde su proyecto">${svgIcon('Link2', 12)}</span>` : `<span class="pk ${S.pick.has(f.id) ? 'on' : ''}">${svgIcon('Check', 12)}</span>`) : '';
      return `<div class="el ${f.id === S.sel ? 'sel' : ''} ${f.visible ? '' : 'hidden-el'} ${S.pick?.has(f.id) ? 'picked' : ''}" data-id="${f.id}">${pk}
        <span class="sw" style="background:${f.color}">${svgIcon(cat.icon || KIND_SVG[k], 13)}</span>
        <div class="tx"><b>${esc(f.name)}</b><span>${isLinked(f) ? `<i class="el-link" title="Vinculado desde el proyecto ${esc(f.src_project_name || '')}">${svgIcon('Link2', 11)} ${esc(f.src_project_name || 'otro proyecto')}</i> · ` : ''}${esc(sub)}</span></div>
        ${metric ? `<span class="mt">${esc(metric)}</span>` : ''}
        ${S.pick ? '' : `<button class="btn btn-ghost btn-sm btn-icon eye ${f.visible ? '' : 'off'}" data-eye="${f.id}" title="${f.visible ? 'Ocultar' : 'Mostrar'}">${svgIcon(f.visible ? 'Eye' : 'EyeOff', 14)}</button>`}
      </div>`;
    }).join('')}</div>`;
  }).join('');
  const filtering = LF || lfActive() || q || S.lgSel?.size;
  bar.classList.toggle('on', !!filtering);
  bar.innerHTML = filtering ? `${svgIcon('Filter', 12)}<span>${S.lgSel?.size ? 'Leyenda · ' : ''}${LF ? esc(LF.label) + ' · ' : ''}${total} de ${S.features.length} elementos</span><button id="lfClear">Quitar filtros</button>` : '';
  if (filtering) $('#lfClear').onclick = () => { S.listFilter = null; S.lf = LF_DEF(); $('#elFilter').value = ''; if (S.lgSel?.size) { S.lgSel.clear(); refreshMap(); lgRender(true); } renderList(); };
  if ($('#lfRes')) $('#lfRes').textContent = `${total} resultado${total === 1 ? '' : 's'}`;
  list.innerHTML = html || '<div class="empty">Sin resultados para el filtro.</div>';
  icons(list);
  list.querySelectorAll('[data-geye]').forEach((b) => b.onclick = (e) => {
    e.stopPropagation();
    const k = b.dataset.geye;
    S.hiddenKinds.has(k) ? S.hiddenKinds.delete(k) : S.hiddenKinds.add(k);
    refreshMap(); renderList(); lgRender(true);
  });
  list.querySelectorAll('[data-g]').forEach((h) => h.onclick = () => {
    const k = h.dataset.g; S.collapsed.has(k) ? S.collapsed.delete(k) : S.collapsed.add(k); renderList();
  });
  pickBind(list, pickVis, pickGroups);
  list.querySelectorAll('.el').forEach((el) => el.onclick = (e) => {
    if (S.pick) return pickRow(Number(el.dataset.id), e.shiftKey, pickVis);
    if (e.target.closest('[data-eye]')) return;
    const f = S.features.find((x) => x.id === Number(el.dataset.id));
    setTool('select'); select(f.id); zoomTo(f);
  });
  list.querySelectorAll('[data-eye]').forEach((b) => b.onclick = () => {
    const f = S.features.find((x) => x.id === Number(b.dataset.eye));
    updateFeature(f, { visible: !f.visible }, true);
  });
}

/* ---------------- Panel: análisis ---------------- */
function renderAnalysis() {
  const box = $('#tabAnalysis');
  const by = (k) => S.features.filter((f) => f.kind === k);
  const routeLen = by('route').reduce((a, f) => a + (UBM.metrics(f).length || 0), 0);
  const zoneArea = by('zone').reduce((a, f) => a + (UBM.metrics(f).area || 0), 0);
  const zoneBars = UBM.CATS.zone.map((c) => ({ c, v: by('zone').filter((f) => f.category === c.id).reduce((a, f) => a + (UBM.metrics(f).area || 0), 0) })).filter((x) => x.v);
  const poiBars = UBM.CATS.poi.map((c) => ({ c, v: by('poi').filter((f) => f.category === c.id).length })).filter((x) => x.v).sort((a, b) => b.v - a.v);
  const estado = {};
  by('poi').forEach((f) => { const e = f.properties?.estado; if (e) estado[e] = (estado[e] || 0) + 1; });
  const bars = (arr, fmt) => {
    const max = Math.max(1, ...arr.map((x) => x.v));
    return `<div class="bars">${arr.map((x) => `<div class="bar"><div class="lb"><span><i class="dot" style="color:${x.c.color}"></i>${esc(x.c.name)}</span><span>${fmt(x.v)}</span></div><div class="track"><div class="fill" style="width:${(x.v / max) * 100}%;background:${x.c.color}"></div></div></div>`).join('')}</div>`;
  };
  const prevStudy = $('#studyResult')?.innerHTML;
  box.innerHTML = `
    <div class="sec">
      <h4>Resumen del proyecto</h4>
      <div class="stat-grid">
        <div class="stat"><b>${by('poi').length}</b><span>Puntos levantados</span></div>
        <div class="stat"><b>${by('zone').length + by('radius').length}</b><span>Zonas y radios</span></div>
        <div class="stat"><b>${fmtDist(routeLen)}</b><span>${by('route').length} rutas trazadas</span></div>
        <div class="stat"><b>${fmtArea(zoneArea)}</b><span>Área zonificada</span></div>
      </div>
    </div>
    ${zoneBars.length ? `<div class="sec"><h4>Zonificación por área</h4>${bars(zoneBars, fmtArea)}</div>` : ''}
    ${poiBars.length ? `<div class="sec"><h4>Puntos por categoría</h4>${bars(poiBars, (v) => v)}</div>` : ''}
    ${Object.keys(estado).length ? `<div class="sec"><h4>Estado de visitas</h4><dl class="kv">${Object.entries(estado).map(([k, v]) => `<dt>${esc(k)}</dt><dd>${v}</dd>`).join('')}</dl></div>` : ''}
    <div class="sec">
      <h4>Estudio de zona <span class="badge blue">OpenStreetMap</span></h4>
      <p class="subtle" style="font-size:12.5px;margin:0 0 10px">Cuantifica vías y avenidas por tipo, estado de pistas, negocios, servicios y edificaciones.</p>
      <div class="btn-col">
        <button class="btn btn-sm" id="aDraw"><i data-lucide="pentagon"></i> Dibujar área y analizar</button>
        <button class="btn btn-sm" id="aView"><i data-lucide="scan"></i> Analizar la vista actual</button>
        <button class="btn btn-sm ${S.roads ? 'btn-primary' : ''}" id="aRoads"><i data-lucide="waypoints"></i> ${S.roads ? 'Ocultar' : 'Mostrar'} clasificación de vías</button>
      </div>
      <div id="studyResult" style="margin-top:14px"></div>
    </div>`;
  icons(box);
  $('#aDraw').onclick = () => setTool('analyze');
  $('#aView').onclick = () => {
    const b = S.map.getBounds();
    const geom = turf.bboxPolygon([b.getWest(), b.getSouth(), b.getEast(), b.getNorth()]).geometry;
    S.lastStudy = null;
    runStudy(geom);
  };
  $('#aRoads').onclick = () => { toggleRoads(); renderAnalysis(); };
  if (S.lastStudy) renderStudyResult(); else if (prevStudy && /spinner/.test(prevStudy)) $('#studyResult').innerHTML = prevStudy;
}

/* ---------------- Panel: proyecto ---------------- */
async function renderProject() {
  const p = S.project, box = $('#tabProject');
  box.innerHTML = `
    <div class="sec">
      <h4>Datos del proyecto</h4>
      <dl class="kv" style="background:var(--surface-2);border:1px solid var(--border);border-radius:10px;padding:11px 13px">
        <dt>Código</dt><dd class="mono">${esc(p.code || '—')}</dd>
        <dt>Cliente</dt><dd>${esc(p.client || '—')}</dd>
        <dt>Responsable</dt><dd>${esc(p.owner_name)}</dd>
        <dt>Creado</dt><dd>${fmtDate(p.created_at)}</dd>
        <dt>Ubicación</dt><dd style="font-weight:500">${esc(p.location_name || '—')}</dd>
      </dl>
      ${p.description ? `<p class="muted" style="font-size:12.5px;margin:12px 0 0;line-height:1.5">${esc(p.description)}</p>` : ''}
      <button class="btn btn-sm btn-block" id="pView" style="margin-top:12px"><i data-lucide="locate-fixed"></i> Fijar vista actual como inicial</button>
      <button class="btn btn-sm btn-block" id="pShip" style="margin-top:8px"><i data-lucide="truck"></i> Costos de envío por zona</button>
    </div>
    <div class="sec" id="pLinks">
    </div>
    <div class="sec">
      <h4>Exportar e importar</h4>
      <div class="btn-col">
        <button class="btn btn-sm" id="exGeo"><i data-lucide="file-json"></i> Exportar GeoJSON (SIG)</button>
        <button class="btn btn-sm" id="exCsv"><i data-lucide="sheet"></i> Exportar puntos a CSV / Excel</button>
        <button class="btn btn-sm" id="exPng"><i data-lucide="image"></i> Descargar imagen del mapa (PNG)</button>
        <button class="btn btn-sm" id="mgCats"><i data-lucide="tags"></i> Categorías propias (crear / editar)</button>
        <button class="btn btn-sm" id="imCsv"><i data-lucide="users"></i> Importar clientes / puntos (CSV de Excel)</button>
        <button class="btn btn-sm" id="imGeo"><i data-lucide="upload"></i> Importar GeoJSON</button>
        <input type="file" id="imFile" accept=".geojson,.json,application/geo+json,application/json" hidden>
      </div>
    </div>
    <div class="sec"><h4>Actividad reciente</h4><div id="activity"><span class="spinner"></span></div></div>`;
  icons(box);
  $('#pShip').onclick = () => shipPanel();
  lnkRender();
  $('#pView').onclick = async () => {
    const c = S.map.getCenter();
    try { S.project = { ...S.project, ...(await API.put(`/projects/${PID}`, { center_lng: c.lng, center_lat: c.lat, zoom: S.map.getZoom() })) }; toast('Vista inicial guardada', 'success'); } catch (e) { toast(e.message, 'error'); }
  };
  $('#exGeo').onclick = exportGeoJSON;
  $('#exCsv').onclick = exportCSV;
  $('#exPng').onclick = () => {
    S.map.once('render', () => download(S.map.getCanvas().toDataURL('image/png'), `${fileBase()}.png`));
    S.map.triggerRepaint();
  };
  $('#imGeo').onclick = () => $('#imFile').click();
  $('#imCsv').onclick = importCSVDialog;
  $('#mgCats').onclick = manageCatsDialog;
  $('#imFile').onchange = importGeoJSON;
  try {
    const acts = await API.get(`/projects/${PID}/activity`);
    const L = { proyecto_creado: 'creó el proyecto', proyecto_editado: 'editó el proyecto', elemento_creado: 'agregó', elemento_editado: 'editó', elemento_eliminado: 'eliminó', importacion: 'importó' };
    $('#activity').innerHTML = acts.length ? acts.slice(0, 25).map((a) => `<div class="act"><div style="flex:1"><b>${esc(a.user_name || '—')}</b> ${L[a.action] || a.action} ${a.detail ? `<span class="muted">${esc(a.detail)}</span>` : ''}</div><span class="when">${fmtDateTime(a.created_at)}</span></div>`).join('') : '<span class="subtle">Sin actividad</span>';
  } catch (e) { $('#activity').textContent = ''; }
}

function fileBase() { return `${(S.project.code || 'ubimap')}_${S.project.name}`.replace(/[^\w\-]+/g, '_').slice(0, 60); }
function download(href, name) { const a = document.createElement('a'); a.href = href; a.download = name; document.body.appendChild(a); a.click(); a.remove(); }
function downloadText(text, name, type) { const url = URL.createObjectURL(new Blob([text], { type })); download(url, name); setTimeout(() => URL.revokeObjectURL(url), 2000); }

function exportGeoJSON() {
  const fc = {
    type: 'FeatureCollection',
    name: S.project.name,
    features: S.features.map((f) => ({
      type: 'Feature', geometry: f.geometry,
      properties: { ubimap_id: f.id, tipo: f.kind, categoria: f.category, categoria_nombre: UBM.cat(f.kind, f.category).name, nombre: f.name, descripcion: f.description, color: f.color, ...Object.fromEntries(Object.entries(f.properties || {}).filter(([, v]) => typeof v !== 'object')) },
    })),
  };
  downloadText(JSON.stringify(fc, null, 2), `${fileBase()}.geojson`, 'application/geo+json');
}
function exportCSV() {
  const pts = S.features.filter((f) => f.geometry.type === 'Point');
  if (!pts.length) return toast('No hay puntos para exportar', 'info');
  const keys = [...new Set(pts.flatMap((f) => Object.entries(f.properties || {}).filter(([, v]) => typeof v !== 'object').map(([k]) => k)))];
  const head = ['id', 'tipo', 'categoria', 'nombre', 'latitud', 'longitud', 'descripcion', ...keys];
  const q = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const rows = pts.map((f) => [f.id, f.kind, UBM.cat(f.kind, f.category).name, f.name, f.geometry.coordinates[1], f.geometry.coordinates[0], f.description, ...keys.map((k) => f.properties?.[k])].map(q).join(';'));
  downloadText('﻿' + [head.map(q).join(';'), ...rows].join('\r\n'), `${fileBase()}_puntos.csv`, 'text/csv;charset=utf-8');
}
async function importGeoJSON(e) {
  const file = e.target.files[0]; e.target.value = '';
  if (!file) return;
  try {
    const gj = JSON.parse(await file.text());
    const feats = gj.type === 'FeatureCollection' ? gj.features : gj.type === 'Feature' ? [gj] : [];
    const list = [];
    for (const ft of feats) {
      const g = ft.geometry; if (!g) continue;
      const pr = ft.properties || {};
      const kind = ['poi', 'route', 'zone', 'radius', 'note'].includes(pr.tipo) ? pr.tipo
        : g.type === 'Point' ? 'poi' : /LineString/.test(g.type) ? 'route' : /Polygon/.test(g.type) ? 'zone' : null;
      if (!kind || !['Point', 'LineString', 'Polygon', 'MultiPolygon', 'MultiLineString'].includes(g.type)) continue;
      const cat = UBM.CATS[kind].some((c) => c.id === pr.categoria) ? pr.categoria : UBM.CATS[kind][0].id;
      const extra = Object.fromEntries(Object.entries(pr).filter(([k, v]) => !['ubimap_id', 'tipo', 'categoria', 'categoria_nombre', 'nombre', 'name', 'descripcion', 'color'].includes(k) && typeof v !== 'object'));
      list.push({ kind, category: cat, name: pr.nombre || pr.name || 'Importado', description: pr.descripcion || pr.description || '', color: pr.color || UBM.cat(kind, cat).color, geometry: g, properties: extra });
    }
    if (!list.length) return toast('El archivo no contiene geometrías compatibles', 'error');
    saving(true);
    const created = await API.post(`/projects/${PID}/features`, list);
    S.features.push(...created);
    refreshMap(); renderList(); renderAnalysis();
    S.map.fitBounds(turf.bbox({ type: 'FeatureCollection', features: created.map((f) => ({ type: 'Feature', geometry: f.geometry, properties: {} })) }), { padding: 60, maxZoom: 17 });
    toast(`${created.length} elementos importados`, 'success');
  } catch (ex) { toast('No se pudo importar: ' + ex.message, 'error'); } finally { saving(false); }
}

/* ---------------- Impresión ---------------- */
function printDialog() {
  const m = openModal({
    title: 'Imprimir plano', subtitle: 'Se usará la vista actual del mapa (mapa base, 3D, vías y capas visibles).',
    body: `
      <div class="field"><label>Título</label><input class="input" id="prTitle" value="${esc(S.project.name)}"></div>
      <div class="field"><label>Subtítulo</label><input class="input" id="prSub" value="${esc(S.project.location_name || '')}"></div>
      <div class="row">
        <div class="field"><label>Tamaño de papel</label><select class="input" id="prPaper"><option value="A4">A4</option><option value="A3">A3</option><option value="letter">Carta</option><option value="legal">Oficio</option></select></div>
        <div class="field"><label>Orientación</label><select class="input" id="prOri"><option value="landscape">Horizontal</option><option value="portrait">Vertical</option></select></div>
      </div>
      <div class="field"><label>Contenido</label>
        <label style="display:flex;gap:8px;align-items:center;font-weight:500;color:var(--text)"><input type="checkbox" id="prLegend" checked> Leyenda y resumen</label>
        <label style="display:flex;gap:8px;align-items:center;font-weight:500;color:var(--text);margin-top:6px"><input type="checkbox" id="prTable" checked> Anexo: tabla de elementos (página adicional)</label>
        <label style="display:flex;gap:8px;align-items:center;font-weight:500;color:var(--text);margin-top:6px"><input type="checkbox" id="prStudy" checked> Anexo: estudios de zona</label>
      </div>
      <div class="field"><label>Notas para el plano</label><textarea class="input" id="prNotes" placeholder="Opcional"></textarea></div>`,
    foot: '<button class="btn" data-close>Cancelar</button><button class="btn btn-primary" id="prGo"><i data-lucide="printer"></i> Generar plano</button>',
  });
  m.el.querySelector('#prGo').onclick = () => {
    const v = (id) => m.el.querySelector(id);
    const c = S.map.getCenter();
    const cfg = {
      title: v('#prTitle').value, subtitle: v('#prSub').value, paper: v('#prPaper').value, orientation: v('#prOri').value,
      legend: v('#prLegend').checked, table: v('#prTable').checked, study: v('#prStudy').checked, notes: v('#prNotes').value,
      view: { center: [c.lng, c.lat], zoom: S.map.getZoom(), bearing: S.map.getBearing(), pitch: S.map.getPitch() },
      basemap: S.basemap, is3d: S.is3d, v3: V3.cfg, roads: S.roads, heat: S.heat, hidden: [...S.hiddenKinds],
      mapW: S.map.getContainer().clientWidth, mapH: S.map.getContainer().clientHeight,
    };
    localStorage.setItem(`ubm-print-${PID}`, JSON.stringify(cfg));
    window.open(`/proyecto/${PID}/imprimir`, '_blank');
    m.close();
  };
}

/* ---------------- Búsqueda / geocodificación ---------------- */
function bindSearch() {
  const inp = $('#geoSearch'), res = $('#geoResults');
  let marker;
  const go = (lng, lat, label, bbox) => {
    res.classList.add('hidden');
    if (bbox) S.map.fitBounds(bbox, { padding: 60, maxZoom: 18 }); else S.map.flyTo({ center: [lng, lat], zoom: 17 });
    marker?.remove();
    const el = document.createElement('div');
    el.innerHTML = `<div class="pp"><b>${esc(label.split(',')[0])}</b><span>${esc(label.split(',').slice(1, 4).join(','))}</span><div style="margin-top:8px"><button class="btn btn-sm btn-primary" id="markHere"><i data-lucide="map-pin-plus"></i> Marcar como punto</button></div></div>`;
    icons(el);
    marker = new maplibregl.Marker({ color: '#0b1424' }).setLngLat([lng, lat]).setPopup(new maplibregl.Popup({ offset: 28, maxWidth: '280px' }).setDOMContent(el)).addTo(S.map);
    marker.togglePopup();
    el.querySelector('#markHere').onclick = () => {
      marker.remove();
      createDialog('poi', { type: 'Point', coordinates: [lng, lat] }, { name: label.split(',')[0] });
    };
  };
  inp.oninput = debounce(async () => {
    const q = inp.value.trim();
    if (q.length < 3) { res.classList.add('hidden'); return; }
    const ll = q.match(/^\s*(-?\d+(?:\.\d+)?)\s*[,;\s]\s*(-?\d+(?:\.\d+)?)\s*$/);
    if (ll) {
      res.innerHTML = `<div data-ll><i data-lucide="crosshair"></i><span>Ir a coordenadas ${ll[1]}, ${ll[2]}</span></div>`;
      res.classList.remove('hidden'); icons(res);
      res.querySelector('[data-ll]').onclick = () => go(+ll[2], +ll[1], `${ll[1]}, ${ll[2]}`);
      return;
    }
    try {
      const c = S.map.getCenter();
      const list = await geocode(`${q}`).catch(() => []);
      list.sort((a, b) => turf.distance([c.lng, c.lat], [+a.lon, +a.lat]) - turf.distance([c.lng, c.lat], [+b.lon, +b.lat]));
      res.innerHTML = list.length ? list.map((r, i) => `<div data-i="${i}"><i data-lucide="map-pin"></i><span>${esc(r.display_name)}</span></div>`).join('') : '<div>Sin resultados</div>';
      res.classList.remove('hidden'); icons(res);
      res.querySelectorAll('[data-i]').forEach((el) => el.onclick = () => {
        const r = list[el.dataset.i];
        const b = r.boundingbox?.map(Number);
        go(+r.lon, +r.lat, r.display_name, b && (b[1] - b[0]) > 0.0008 ? [[b[2], b[0]], [b[3], b[1]]] : null);
      });
    } catch (e) { toast(e.message, 'error'); }
  }, 450);
  document.addEventListener('click', (e) => { if (!e.target.closest('.geo')) res.classList.add('hidden'); });
}

/* ---------------- UI general ---------------- */
function openTab(t) {
  document.querySelectorAll('#tabs button').forEach((b) => b.classList.toggle('on', b.dataset.tab === t));
  $('#tabElements').classList.toggle('hidden', t !== 'elements');
  $('#tabAnalysis').classList.toggle('hidden', t !== 'analysis');
  $('#tabProject').classList.toggle('hidden', t !== 'project');
  if (t !== 'elements' || S.sel) select(null);
  if (t === 'project') renderProject();
  return t;
}

function bindUI() {
  document.querySelectorAll('#tools button').forEach((b) => b.onclick = () => setTool(S.tool === b.dataset.tool && b.dataset.tool !== 'select' ? 'select' : b.dataset.tool));
  document.querySelectorAll('#tabs button').forEach((b) => b.onclick = () => openTab(b.dataset.tab));
  $('#btn3d').onclick = toggle3D;
  $('#btnHeat').onclick = () => {
    S.heat = !S.heat; $('#btnHeat').classList.toggle('on', S.heat); UBM.setHeat(S.map, S.heat);
    if (S.heat && !S.features.some((f) => f.kind === 'poi')) toast('Agrega puntos para ver su densidad', 'info');
  };
  $('#btnRoads').onclick = () => { toggleRoads(); renderAnalysis(); };
  $('#btnPrint').onclick = printDialog;
  $('#elFilter').oninput = renderList;
  $('#elFBtn').onclick = () => { S.lfOpen = !S.lfOpen; renderList(); };
  $('#elPickBtn').onclick = () => pickToggle();
  S.map.on('click', radiusClick);
  S.map.on('mousemove', radiusMove);
  S.map.on('click', (e) => {
    if (S.tool === 'delivery') return DLV.click(e);
    if (S.tool === 'reach') return REACH.click(e);
    if (S.tool !== 'route_auto') return;
    S.temp.pts.push([e.lngLat.lng, e.lngLat.lat]);
    calcAutoRoute();
  });
  bindSearch();
  const KEYS = { v: 'select', p: 'poi', r: 'route', a: 'route_auto', d: 'delivery', z: 'zone', c: 'radius', t: 'reach', n: 'note', m: 'measure_line' };
  document.addEventListener('keydown', (e) => {
    if (e.target.closest('input, textarea, select') || document.querySelector('.modal-backdrop')) return;
    if (e.key === 'Escape' && S.pick) return pickToggle(false);
    if ((e.key === 'Delete' || e.key === 'Backspace') && S.pick?.size) { e.preventDefault(); return pickDelete(); }
    if (e.key === 'Escape') { if (S.editing) cancelEditShape(); else setTool('select'); select(null); return; }
    if ((e.key === 'Delete' || e.key === 'Backspace') && S.sel && S.tool === 'select' && !S.editing) {
      const f = S.features.find((x) => x.id === S.sel); if (f) deleteFeature(f); return;
    }
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.key.toLowerCase() === 's' && S.tool === 'route') { e.preventDefault(); prtCutDrawing(); return; }
    if (e.key.toLowerCase() === 'u' && S.tool === 'route') { e.preventDefault(); prtJoinDrawing(); return; }
    const t = KEYS[e.key.toLowerCase()];
    if (t) setTool(t);
  });
}

init();
