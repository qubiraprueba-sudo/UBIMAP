/* =========================================================
   UBIMAP — Vista de calle (hombrecito)
   Arrastra el hombrecito al mapa para ver la calle en un panel lateral,
   avanzar por la calle paso a paso, mirar las fachadas y ver los negocios
   (OpenStreetMap + puntos del proyecto) para registrarlos en el proyecto.
   Imágenes de calle: Google Street View (vista incrustada).
   ========================================================= */
const SV = {
  prov: localStorage.getItem('ubm-svprov') || 'google', mly: null,
  open: false, pos: null, heading: 0, look: 0, dir: 1, step: 20,
  street: null, streets: [], biz: [], fetchedAt: null, loading: false,
  tab: 'biz', bizMode: 'street', wide: false, marker: null, selBiz: null, q: '',
};
const PEGMAN = `<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><circle cx="12" cy="4.6" r="3.2" fill="#fbbc04" stroke="#b07d00" stroke-width="1"/><path d="M8.2 9.2c0-.9.7-1.6 1.6-1.6h4.4c.9 0 1.6.7 1.6 1.6v5.4c0 .6-.5 1-1 1h-.7l-.5 6.4h-3.2l-.5-6.4h-.7c-.6 0-1-.4-1-1z" fill="#fbbc04" stroke="#b07d00" stroke-width="1"/></svg>`;
const SV_ROAD = /^(trunk|primary|secondary|tertiary|unclassified|residential|living_street|pedestrian|service|road|trunk_link|primary_link|secondary_link|tertiary_link)$/;
const ROAD_NAME = { trunk: 'Vía expresa', primary: 'Avenida principal', secondary: 'Avenida', tertiary: 'Vía colectora', residential: 'Calle / jirón', unclassified: 'Calle', living_street: 'Calle', pedestrian: 'Peatonal', service: 'Acceso / servicio', road: 'Calle' };
const RUBRO_ES = { kiosk: 'Quiosco', convenience: 'Bodega', supermarket: 'Supermercado', grocery: 'Abarrotes', bakery: 'Panadería', butcher: 'Carnicería', greengrocer: 'Verdulería', stationery: 'Librería / útiles', hardware: 'Ferretería', clothes: 'Ropa', clothing_store: 'Ropa', shoes: 'Calzado', hairdresser: 'Peluquería', beauty: 'Salón de belleza', restaurant: 'Restaurante', fast_food: 'Comida rápida', cafe: 'Cafetería', bar: 'Bar', pharmacy: 'Farmacia', chemist: 'Botica', dentist: 'Dentista', doctors: 'Consultorio', clinic: 'Clínica', hospital: 'Hospital', school: 'Colegio', kindergarten: 'Inicial / nido', college: 'Instituto', university: 'Universidad', bank: 'Banco', atm: 'Cajero', bureau_de_change: 'Casa de cambio', fuel: 'Grifo', car_repair: 'Taller mecánico', car: 'Venta de autos', mobile_phone: 'Celulares', electronics: 'Electrónica', furniture: 'Mueblería', laundry: 'Lavandería', pet: 'Mascotas', veterinary: 'Veterinaria', place_of_worship: 'Templo / iglesia', police: 'Policía', marketplace: 'Mercado', mall: 'Centro comercial', optician: 'Óptica', florist: 'Florería', books: 'Librería', gift: 'Regalos', toys: 'Juguetería', sports: 'Deportes', jewelry: 'Joyería', alcohol_shop: 'Licorería', variety_store: 'Bazar', copyshop: 'Fotocopias', internet_cafe: 'Cabina de internet', hotel: 'Hotel', hostel: 'Hostal', guest_house: 'Hospedaje', community_centre: 'Local comunal', townhall: 'Municipalidad', post_office: 'Correo', library: 'Biblioteca', shop: 'Tienda' };
const rubroEs = (r) => RUBRO_ES[r] || (r ? r.replace(/_/g, ' ') : '');
const svm = (a, b) => turf.distance(a, b, { units: 'meters' });
const svNorm = (a) => ((a % 360) + 540) % 360 - 180;

/* ---------------- Control del hombrecito (arrastrar o clic) ---------------- */
class PegmanControl {
  onAdd(map) {
    this.el = document.createElement('div');
    this.el.className = 'maplibregl-ctrl maplibregl-ctrl-group';
    this.el.innerHTML = `<button type="button" class="sv-peg" title="Vista de calle: arrastra el hombrecito a una calle (o haz clic y luego clic en el mapa)">${PEGMAN}</button>`;
    const btn = this.el.querySelector('button');
    btn.onpointerdown = (e) => svStartDrag(e, map);
    return this.el;
  }
  onRemove() { this.el.remove(); }
}

function svStartDrag(e, map) {
  e.preventDefault();
  if (!SV.cfg) SV.cfg = { ...(S.cfg || {}) };
  const sx = e.clientX, sy = e.clientY;
  let ghost = null, moved = false;
  svRoadsHint(map, true);
  const move = (ev) => {
    if (!moved && Math.hypot(ev.clientX - sx, ev.clientY - sy) < 5) return;
    moved = true;
    if (!ghost) { ghost = document.createElement('div'); ghost.className = 'sv-ghost'; ghost.innerHTML = PEGMAN; document.body.appendChild(ghost); }
    ghost.style.left = `${ev.clientX}px`; ghost.style.top = `${ev.clientY}px`;
  };
  const up = (ev) => {
    window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up);
    ghost?.remove();
    if (!moved) return svPickMode(map);
    svRoadsHint(map, false);
    const r = map.getCanvas().getBoundingClientRect();
    if (ev.clientX < r.left || ev.clientX > r.right || ev.clientY < r.top || ev.clientY > r.bottom) return;
    const ll = map.unproject([ev.clientX - r.left, ev.clientY - r.top]);
    svOpen([ll.lng, ll.lat]);
  };
  window.addEventListener('pointermove', move); window.addEventListener('pointerup', up);
}
function svPickMode(map) {
  setTool('select');
  map.getCanvas().style.cursor = 'crosshair';
  S.svPick = true;
  const h = $('#hint');
  h.innerHTML = `${PEGMAN}<span>Haz clic sobre una calle para ver la vista de calle</span><button class="btn btn-sm" id="svPickX">Cancelar</button>`;
  h.classList.remove('hidden');
  const end = () => { S.svPick = false; map.getCanvas().style.cursor = ''; h.classList.add('hidden'); svRoadsHint(map, false); };
  $('#svPickX').onclick = end;
  map.once('click', (e) => { if (!S.svPick) return; end(); svOpen([e.lngLat.lng, e.lngLat.lat]); });
}
/* Mientras se arrastra: calles en azul (Google) o recorridos fotografiados en verde (Mapillary) */
function svRoadsHint(map, on) {
  const mly = SV.prov === 'mly' && SV.cfg?.mapillaryToken;
  if (mly && (on || SV.open) && !map.getSource('ubm-mly')) {
    map.addSource('ubm-mly', { type: 'vector', tiles: [`https://tiles.mapillary.com/maps/vtp/mly1_public/2/{z}/{x}/{y}?access_token=${encodeURIComponent(SV.cfg.mapillaryToken)}`], minzoom: 6, maxzoom: 14 });
    map.addLayer({ id: 'ubm-mly-seq', type: 'line', source: 'ubm-mly', 'source-layer': 'sequence', paint: { 'line-color': '#05cb63', 'line-opacity': .8, 'line-width': ['interpolate', ['linear'], ['zoom'], 12, 1.5, 18, 5] } }, map.getLayer('ubm-sv-street') ? 'ubm-sv-street' : undefined);
  }
  if (on && !mly && !map.getLayer('ubm-sv-cover')) {
    svEnsureTiles(map);
    map.addLayer({ id: 'ubm-sv-cover', type: 'line', source: 'ubm-sv-omt', 'source-layer': 'transportation', filter: ['in', ['get', 'class'], ['literal', ['primary', 'secondary', 'tertiary', 'minor', 'trunk', 'service']]], paint: { 'line-color': '#1a73e8', 'line-opacity': .55, 'line-width': ['interpolate', ['linear'], ['zoom'], 12, 1.5, 18, 6] } });
  }
  if (map.getLayer('ubm-sv-cover')) map.setLayoutProperty('ubm-sv-cover', 'visibility', on && !mly ? 'visible' : 'none');
  if (map.getLayer('ubm-mly-seq')) map.setLayoutProperty('ubm-mly-seq', 'visibility', (on || SV.open) && mly ? 'visible' : 'none');
}

/* ---------------- Mapillary (fotos de calle de la comunidad, sincronizadas) ---------------- */
function svLoadAsset(tag, attrs) {
  return new Promise((ok, fail) => { const e = document.createElement(tag); Object.assign(e, attrs); e.onload = ok; e.onerror = fail; document.head.appendChild(e); });
}
async function svMlyLib() {
  if (window.mapillary) return;
  await Promise.all([
    svLoadAsset('link', { rel: 'stylesheet', href: 'https://unpkg.com/mapillary-js@4.1.2/dist/mapillary.css' }),
    svLoadAsset('script', { src: 'https://unpkg.com/mapillary-js@4.1.2/dist/mapillary.js' }),
  ]);
}
/* Busca la foto más cercana, prefiriendo las que miran hacia donde mira el hombrecito */
async function svMlyNearest(pos, heading) {
  const T = SV.cfg.mapillaryToken;
  for (const r of [0.0005, 0.0015]) {
    const bbox = [pos[0] - r, pos[1] - r, pos[0] + r, pos[1] + r].map((v) => v.toFixed(6)).join(',');
    const j = await (await fetch(`https://graph.mapillary.com/images?access_token=${encodeURIComponent(T)}&fields=id,computed_geometry,geometry,computed_compass_angle,compass_angle,captured_at&bbox=${bbox}&limit=200`)).json();
    const list = (j.data || []).map((im) => {
      const c = (im.computed_geometry || im.geometry).coordinates;
      const ang = im.computed_compass_angle ?? im.compass_angle ?? heading;
      return { id: im.id, c, score: svm(pos, c) + Math.abs(svNorm(ang - heading)) / 6 };
    });
    if (list.length) return list.sort((a, b) => a.score - b.score)[0];
  }
  return null;
}
async function svMlyGo() {
  const box = $('#svMly'); if (!box) return;
  const tok = (SV.mlyReq = (SV.mlyReq || 0) + 1);
  let im;
  try { await svMlyLib(); im = await svMlyNearest(SV.pos, SV.heading); } catch { $('#svMlyMsg').textContent = 'No se pudo conectar con Mapillary.'; $('#svMlyMsg').classList.remove('hidden'); return; }
  if (tok !== SV.mlyReq || !$('#svMly')) return;
  $('#svMlyMsg').classList.toggle('hidden', !!im);
  if (!im) { $('#svMlyMsg').textContent = 'No hay fotos de Mapillary aquí. Las calles fotografiadas se ven en verde en el mapa.'; return; }
  SV.own = Date.now();
  if (!SV.mly) {
    SV.mly = new mapillary.Viewer({ accessToken: SV.cfg.mapillaryToken, container: box, imageId: im.id, component: { cover: false } });
    SV.mly.on('image', (e) => {
      const ll = e.image.lngLat, pos = [ll.lng, ll.lat];
      if (Date.now() - (SV.own || 0) < 2500) { SV.pos = pos; svMarker(); return; }
      svFollow(pos);
    });
    SV.mly.on('bearing', (e) => {
      if (Date.now() - (SV.own || 0) < 2500) return;
      SV.heading = e.bearing;
      if (SV.street) SV.look = Math.round(svNorm(e.bearing - svStreetBearing()));
      svMarker(); svLooks(); $('#svHead').textContent = svHeadTxt();
    });
  } else SV.mly.moveTo(im.id).catch(() => {});
}
function svSetProv(p) {
  if (p === 'mly' && !SV.cfg?.mapillaryToken) {
    toast('Mapillary necesita un token gratuito (MAPILLARY_TOKEN). Créalo en mapillary.com/dashboard/developers y pídele al administrador que lo configure.', 'info', 7000);
    return;
  }
  SV.prov = p; localStorage.setItem('ubm-svprov', p);
  SV.mly?.remove(); SV.mly = null; SV.g = null;
  svPanel(); svRoadsHint(S.map, false); svUpdate();
}

/* ---------------- Capas propias del modo calle ---------------- */
function svAddLayers(map) {
  if (map.getSource('ubm-sv')) return;
  map.addSource('ubm-sv', { type: 'geojson', data: svData() });
  map.addLayer({ id: 'ubm-sv-street', type: 'line', source: 'ubm-sv', filter: ['==', ['get', 't'], 'street'], layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': '#fbbc04', 'line-width': ['interpolate', ['linear'], ['zoom'], 13, 4, 19, 12], 'line-opacity': .75 } });
  map.addLayer({ id: 'ubm-sv-biz', type: 'circle', source: 'ubm-sv', filter: ['==', ['get', 't'], 'biz'], paint: { 'circle-radius': ['case', ['get', 'sel'], 9, 5.5], 'circle-color': ['get', 'color'], 'circle-stroke-color': ['case', ['get', 'sel'], '#fbbc04', '#fff'], 'circle-stroke-width': ['case', ['get', 'sel'], 3.5, 1.8] } });
  map.addLayer({ id: 'ubm-sv-biz-lbl', type: 'symbol', source: 'ubm-sv', filter: ['==', ['get', 't'], 'biz'], minzoom: 17, layout: { 'text-field': ['get', 'name'], 'text-font': ['Noto Sans Regular'], 'text-size': 11, 'text-offset': [0, 1.1], 'text-anchor': 'top', 'text-optional': true }, paint: { 'text-color': '#0b1424', 'text-halo-color': '#fff', 'text-halo-width': 1.6 } });
  map.on('click', 'ubm-sv-biz', (e) => { const b = SV.biz.find((x) => x.key === e.features[0].properties.key); if (b) svLookBiz(b); });
  map.on('mouseenter', 'ubm-sv-biz', () => { map.getCanvas().style.cursor = 'pointer'; });
  map.on('mouseleave', 'ubm-sv-biz', () => { map.getCanvas().style.cursor = ''; });
}
function svData() {
  const fs = [];
  if (!SV.open) return { type: 'FeatureCollection', features: fs };
  if (SV.street) fs.push({ type: 'Feature', properties: { t: 'street' }, geometry: SV.street.line.geometry });
  for (const b of SV.biz) if (!b.project) fs.push({ type: 'Feature', properties: { t: 'biz', key: b.key, name: b.name, color: b.color, sel: SV.selBiz === b.key }, geometry: { type: 'Point', coordinates: b.c } });
  return { type: 'FeatureCollection', features: fs };
}
function svRefreshLayer() { S.map.getSource('ubm-sv')?.setData(svData()); }

/* ---------------- Abrir / cerrar ---------------- */
/* Visor oficial de Google (con clave): avisa cada paso y giro para mover el hombrecito.
   Sin clave se usa la vista incrustada, que no permite sincronizar. */
async function svConfig() {
  if (SV.cfgDone) return SV.cfg;
  SV.cfgDone = true;
  SV.cfg = { ...(S.cfg || await API.get('/config').catch(() => ({}))) };
  if (SV.cfg.gmapsKey) {
    try {
      await new Promise((ok, fail) => {
        if (window.google?.maps?.StreetViewPanorama) return ok();
        window.__svReady = ok;
        const sc = document.createElement('script');
        sc.src = `https://maps.googleapis.com/maps/api/js?key=${encodeURIComponent(SV.cfg.gmapsKey)}&v=weekly&language=es&region=PE&callback=__svReady`;
        sc.async = true; sc.onerror = fail; document.head.appendChild(sc);
        setTimeout(() => fail(new Error('timeout')), 15000);
      });
      SV.cfg.live = true;
    } catch { SV.cfg.live = false; }
  }
  return SV.cfg;
}
function svCreatePano() {
  const box = $('#svPano'); if (!box) return;
  const g = google.maps;
  SV.g = new g.StreetViewPanorama(box, {
    position: { lat: SV.pos[1], lng: SV.pos[0] }, pov: { heading: SV.heading, pitch: 0 }, zoom: 0,
    addressControl: false, fullscreenControl: true, motionTracking: false, motionTrackingControl: false, showRoadLabels: true, linksControl: true, panControl: true, enableCloseButton: false,
  });
  SV.g.addListener('position_changed', () => {
    const p = SV.g.getPosition(); if (!p) return;
    const pos = [p.lng(), p.lat()];
    if (Date.now() - (SV.own || 0) < 1500) { SV.pos = pos; svMarker(); return; } // movimiento pedido por nosotros
    svFollow(pos); // el usuario caminó dentro de la vista
  });
  SV.g.addListener('pov_changed', () => {
    const h = SV.g.getPov().heading;
    if (Date.now() - (SV.own || 0) < 900) return;
    SV.heading = h;
    if (SV.street) SV.look = Math.round(svNorm(h - svStreetBearing()));
    svMarker(); svLooks();
    $('#svHead').textContent = svHeadTxt();
  });
  SV.g.addListener('status_changed', () => {
    const st = SV.g.getStatus();
    $('#svNoPano')?.classList.toggle('hidden', st === 'OK');
  });
}
/* Sigue al usuario cuando camina dentro de la vista: mueve el hombrecito y actualiza calle y listas */
async function svFollow(pos) {
  SV.pos = pos;
  const cur = SV.street;
  if (cur) {
    const p = turf.nearestPointOnLine(cur.line, pos, { units: 'meters' });
    if (p.properties.dist < 25) SV.along = p.properties.location;
    else { svSnapQuiet(pos); }
  } else svSnapQuiet(pos);
  if (SV.street) {
    // Sentido de avance según hacia dónde mira
    if (Math.abs(svNorm(SV.heading - svStreetBearing())) > 100) { SV.dir = -SV.dir; }
    SV.look = Math.round(svNorm(SV.heading - svStreetBearing()));
  }
  svMarker();
  S.map.easeTo({ center: pos, duration: 300 });
  svInfo(); svRefreshLayer(); svRenderTabs();
  if (svm(SV.fetchedAt || pos, pos) > 280) { await svLoad(pos); svSnapQuiet(SV.pos); svInfo(); svRenderTabs(); }
}
function svSnapQuiet(pos) {
  let best = null;
  for (const s of SV.streets) {
    const p = turf.nearestPointOnLine(s.line, pos, { units: 'meters' });
    const sc = p.properties.dist + (s.named ? 0 : 15);
    if (!best || sc < best.sc) best = { s, sc, d: p.properties.dist, along: p.properties.location };
  }
  if (best && best.d < 40) { SV.street = best.s; SV.along = best.along; } else SV.street = null;
}

async function svOpen(pos, lookAt) {
  SV.open = true; SV.pos = pos; SV.selBiz = null;
  if (lookAt) SV.lookTarget = lookAt;
  await svConfig();
  if (SV.prov === 'mly' && !SV.cfg.mapillaryToken) SV.prov = 'google';
  svPanel();
  svRoadsHint(S.map, false);
  document.querySelector('.map-wrap').classList.add('sv-open');
  document.querySelector('.map-wrap').classList.toggle('sv-wide', SV.wide);
  setTimeout(() => { S.map.resize(); S.map.easeTo({ center: pos, zoom: Math.max(S.map.getZoom(), 17.5), duration: 600 }); }, 30);
  svMarker();
  svFrame();
  await svLoad(pos);
  svSnap(pos);
}
function svClose() {
  SV.open = false; SV.street = null; SV.selBiz = null; SV.g = null;
  SV.mly?.remove(); SV.mly = null;
  if (S.map.getLayer('ubm-mly-seq')) S.map.setLayoutProperty('ubm-mly-seq', 'visibility', 'none');
  SV.marker?.remove(); SV.marker = null;
  $('#sv')?.remove();
  document.querySelector('.map-wrap').classList.remove('sv-open', 'sv-wide');
  svRefreshLayer();
  setTimeout(() => S.map.resize(), 30);
}

/* ---------------- Datos: calles y negocios alrededor ----------------
   1) Al instante: teselas vectoriales de OpenFreeMap (funciona sobre cualquier mapa base).
   2) En segundo plano: OpenStreetMap vía Overpass (más detalle: teléfono, horario, dirección). */
const OMT_CLASS = { motorway: 'trunk', trunk: 'trunk', primary: 'primary', secondary: 'secondary', tertiary: 'tertiary', minor: 'residential', service: 'service', pedestrian: 'pedestrian', living_street: 'living_street', unclassified: 'unclassified', residential: 'residential' };
const OMT_SKIP = new Set(['park', 'playground', 'bus', 'railway', 'entrance', 'toilets', 'bicycle', 'parking', 'information', 'drinking_water', 'attraction', 'monument', 'castle', 'garden', 'water_park', 'golf', 'pitch', 'stadium', 'harbor', 'ferry', 'aerialway', 'campsite', 'swimming', 'cemetery', 'ice_rink', 'zoo', 'town_hall', 'atm', 'bench', 'recycling', 'waste_basket', 'post', 'fountain']);
const OMT_SHOP = new Set(['shop', 'grocery', 'clothing_store', 'alcohol_shop', 'bakery', 'butcher', 'hardware', 'furniture', 'jewelry', 'mobile_phone', 'optician', 'florist', 'books', 'beauty', 'hairdresser', 'car', 'car_repair', 'laundry', 'stationery', 'shoes', 'pet', 'electronics', 'gift', 'music', 'sports', 'toys', 'convenience', 'supermarket', 'department_store', 'mall']);
function svEnsureTiles(map) {
  if (map.getSource('ubm-sv-omt')) return;
  map.addSource('ubm-sv-omt', { type: 'vector', url: 'https://tiles.openfreemap.org/planet' });
  map.addLayer({ id: 'ubm-sv-omt-roads', type: 'line', source: 'ubm-sv-omt', 'source-layer': 'transportation_name', paint: { 'line-opacity': 0 } });
  map.addLayer({ id: 'ubm-sv-omt-roads2', type: 'line', source: 'ubm-sv-omt', 'source-layer': 'transportation', paint: { 'line-opacity': 0 } });
  map.addLayer({ id: 'ubm-sv-omt-poi', type: 'circle', source: 'ubm-sv-omt', 'source-layer': 'poi', paint: { 'circle-opacity': 0, 'circle-radius': 0 } });
}
async function svTilesReady(map) {
  for (let i = 0; i < 40; i++) {
    if (map.isSourceLoaded('ubm-sv-omt') && map.querySourceFeatures('ubm-sv-omt', { sourceLayer: 'transportation' }).length) return true;
    await new Promise((r) => setTimeout(r, 150));
  }
  return false;
}
async function svFromTiles(pos) {
  const map = S.map;
  svEnsureTiles(map);
  if (!(await svTilesReady(map))) return false;
  const near = (c) => svm(pos, c) < 700;
  const ways = [];
  let n = 0;
  // Calles con nombre (y tramos sin nombre para poder caminar por ellos)
  for (const layer of ['transportation_name', 'transportation']) {
    for (const f of map.querySourceFeatures('ubm-sv-omt', { sourceLayer: layer })) {
      const p = f.properties, hw = OMT_CLASS[p.class];
      if (!hw) continue;
      if (layer === 'transportation' && p.name) continue;
      const name = layer === 'transportation_name' ? (p['name:es'] || p.name || '') : '';
      const lines = f.geometry.type === 'LineString' ? [f.geometry.coordinates] : f.geometry.type === 'MultiLineString' ? f.geometry.coordinates : [];
      for (const c of lines) if (c.length > 1 && c.some(near)) ways.push({ id: `t${n++}`, name, hw, coords: c });
    }
  }
  const biz = [], seen = new Set();
  for (const f of map.querySourceFeatures('ubm-sv-omt', { sourceLayer: 'poi' })) {
    const p = f.properties, c = f.geometry.coordinates;
    if (f.geometry.type !== 'Point' || !near(c) || OMT_SKIP.has(p.class) || OMT_SKIP.has(p.subclass)) continue;
    const k = `${p.name}|${c[0].toFixed(5)}|${c[1].toFixed(5)}`; if (seen.has(k)) continue; seen.add(k);
    const sub = p.subclass || p.class;
    const t = OMT_SHOP.has(p.class) || OMT_SHOP.has(sub) ? { shop: sub } : { amenity: sub };
    const g = UBMA.POI_GROUPS.find((x) => x.test(t));
    biz.push({ key: `t:${k}`, c, group: g.name, color: g.color, cat: g.cat, name: p['name:es'] || p.name || rubroEs(sub), rubro: rubroEs(sub), direccion: '' });
  }
  SV.ways = ways; SV.streets = svGroupStreets(ways); SV.osmBiz = biz; SV.src = 'tiles';
  SV.fetchedAt = pos;
  svMergeBiz();
  return true;
}
async function svFromOverpass(pos) {
  const [lng, lat] = pos, A = `(around:450,${lat.toFixed(6)},${lng.toFixed(6)})`;
  const q = `[out:json][timeout:40];
way["highway"]${A};out tags geom;
(node["shop"]${A};way["shop"]${A};node["amenity"]${A};way["amenity"]${A};node["office"]${A};node["craft"]${A};node["healthcare"]${A};node["tourism"~"hotel|hostel|guest_house|motel"]${A};);out center tags;`;
  const servers = ['https://maps.mail.ru/osm/tools/overpass/api/interpreter', 'https://overpass-api.de/api/interpreter', 'https://overpass.kumi.systems/api/interpreter', 'https://overpass.private.coffee/api/interpreter'];
  const one = async (url) => {
    const r = await fetch(url, { method: 'POST', body: 'data=' + encodeURIComponent(q), headers: { 'Content-Type': 'application/x-www-form-urlencoded' } });
    if (!r.ok) throw new Error(r.status);
    const j = await r.json();
    if (!j.elements?.length) throw new Error('vacío');
    return j;
  };
  let json;
  try { json = await Promise.any(servers.map(one)); } catch { return false; }
  const ways = [], biz = [];
  for (const el of json.elements) {
    const t = el.tags || {};
    if (el.type === 'way' && t.highway && el.geometry) {
      if (!SV_ROAD.test(t.highway) || el.geometry.length < 2) continue;
      ways.push({ id: el.id, name: t.name || '', hw: t.highway, coords: el.geometry.map((g) => [g.lon, g.lat]) });
      continue;
    }
    if (t.amenity && IGNORE_AMENITY.has(t.amenity) && !t.shop) continue;
    if (!(t.shop || t.amenity || t.office || t.craft || t.tourism || t.healthcare)) continue;
    const lo = el.lon ?? el.center?.lon, la = el.lat ?? el.center?.lat;
    if (lo == null) continue;
    const g = UBMA.POI_GROUPS.find((x) => x.test(t));
    biz.push({
      key: `${el.type}/${el.id}`, osm: `${el.type}/${el.id}`, c: [lo, la], group: g.name, color: g.color, cat: g.cat,
      name: t.name || t.brand || rubroEs([t.shop, t.amenity, t.office, t.craft, t.tourism].find((v) => v && v !== 'yes')) || 'Establecimiento',
      rubro: rubroEs([t.shop, t.amenity, t.office, t.craft, t.tourism, t.healthcare].find((v) => v && v !== 'yes')),
      direccion: [t['addr:street'], t['addr:housenumber']].filter(Boolean).join(' '),
      contacto: t.phone || t['contact:phone'] || '', horario: t.opening_hours || '',
    });
  }
  if (!SV.open || svm(SV.pos, pos) > 400) return false;
  // Reemplaza los datos de teselas conservando la calle actual
  const cur = SV.street?.name;
  if (ways.length) { SV.ways = ways; SV.streets = svGroupStreets(ways); }
  SV.osmBiz = biz; SV.src = 'osm'; SV.fetchedAt = pos;
  svMergeBiz();
  if (SV.street) {
    const same = SV.streets.filter((x) => x.name === cur);
    const keepLook = SV.look, keepDir = SV.dir, keepHead = SV.heading;
    svSnap(SV.pos, same.length ? same.reduce((a, b) => (turf.pointToLineDistance(SV.pos, a.line) < turf.pointToLineDistance(SV.pos, b.line) ? a : b)) : null);
    // Mantener hacia dónde se miraba
    if (SV.street) {
      SV.look = keepLook; SV.dir = keepDir;
      if (svNorm(svStreetBearing() + SV.look - keepHead) > 90 || svNorm(svStreetBearing() + SV.look - keepHead) < -90) SV.dir = -SV.dir;
      SV.heading = svStreetBearing() + SV.look; svUpdate();
    }
  } else svUpdate();
  return true;
}
async function svLoad(pos, force) {
  if (!force && SV.fetchedAt && svm(SV.fetchedAt, pos) < 280) return;
  SV.loading = true; svRenderTabs();
  const ok = await svFromTiles(pos);
  SV.loading = false;
  svRenderTabs();
  SV.osmLoading = true; svRenderTabs();
  const p = svFromOverpass(pos).then((r) => { SV.osmLoading = false; svRenderTabs(); return r; });
  if (!ok) { SV.loading = true; svRenderTabs(); const r = await p; SV.loading = false; if (!r) toast('No se pudieron cargar las calles de esta zona. Intenta otra vez.', 'error'); svRenderTabs(); }
}
/* Une los tramos de una misma calle en líneas continuas */
function svGroupStreets(ways) {
  const groups = {};
  for (const w of ways) {
    const k = w.name ? `n:${w.name.toLowerCase()}` : `w:${w.id}`;
    (groups[k] = groups[k] || { name: w.name || ROAD_NAME[w.hw] + ' sin nombre', hw: w.hw, ways: [] }).ways.push(w);
  }
  const out = [];
  for (const g of Object.values(groups)) {
    const pool = g.ways.map((w) => w.coords.slice());
    const same = (a, b) => Math.abs(a[0] - b[0]) < 2e-5 && Math.abs(a[1] - b[1]) < 2e-5;
    while (pool.length) {
      let chain = pool.shift(), grown = true;
      while (grown) {
        grown = false;
        for (let i = 0; i < pool.length; i++) {
          const p = pool[i], s = chain[0], e = chain[chain.length - 1];
          if (same(e, p[0])) chain = chain.concat(p.slice(1));
          else if (same(e, p[p.length - 1])) chain = chain.concat(p.slice(0, -1).reverse());
          else if (same(s, p[p.length - 1])) chain = p.concat(chain.slice(1));
          else if (same(s, p[0])) chain = p.slice(1).reverse().concat(chain);
          else continue;
          pool.splice(i, 1); grown = true; break;
        }
      }
      const line = turf.lineString(chain);
      out.push({ id: `${g.name}#${out.length}`, name: g.name, hw: g.hw, line, len: turf.length(line, { units: 'meters' }), named: !g.name.endsWith('sin nombre') });
    }
  }
  return out.filter((s) => s.len > 15);
}
function svMergeBiz() {
  const inProject = new Set(S.features.filter((f) => f.properties?.osm).map((f) => f.properties.osm));
  const proj = S.features.filter((f) => f.kind === 'poi' && SV.fetchedAt && svm(SV.fetchedAt, f.geometry.coordinates) < 600)
    .map((f) => ({ key: `p${f.id}`, project: f.id, c: f.geometry.coordinates, name: f.name, color: f.color, group: UBM.cat('poi', f.category).name, rubro: f.properties?.rubro || '', direccion: f.properties?.direccion || '', estado: f.properties?.estado }));
  SV.biz = [...proj, ...(SV.osmBiz || []).filter((b) => !inProject.has(b.osm))];
}

/* ---------------- Posición sobre la calle ---------------- */
function svSnap(pos, prefer) {
  let best = null;
  const cands = prefer ? [prefer] : SV.streets;
  for (const s of cands) {
    const p = turf.nearestPointOnLine(s.line, pos, { units: 'meters' });
    const d = p.properties.dist, sc = d + (s.named ? 0 : 15); // preferir calles con nombre
    if (!best || sc < best.sc) best = { s, d, sc, along: p.properties.location, pt: p.geometry.coordinates };
  }
  if (!best || (!prefer && best.d > 80)) {
    svSetStreet(null);
    if (SV.lookTarget) { SV.heading = turf.bearing(SV.pos, SV.lookTarget); SV.lookTarget = null; }
    svUpdate(); return;
  }
  svSetStreet(best.s, best.along);
  SV.pos = best.pt;
  if (SV.lookTarget) {
    SV.heading = turf.bearing(SV.pos, SV.lookTarget);
    SV.look = Math.round(svNorm(SV.heading - svStreetBearing()));
    SV.lookTarget = null;
  } else SV.heading = svStreetBearing() + SV.look;
  svUpdate();
}
function svSetStreet(s, along = 0) {
  SV.street = s; SV.along = along;
}
function svStreetBearing() {
  const s = SV.street; if (!s) return SV.heading;
  const a = Math.max(0, SV.along - 3), b = Math.min(s.len, SV.along + 3);
  const p1 = turf.along(s.line, a, { units: 'meters' }), p2 = turf.along(s.line, b, { units: 'meters' });
  const br = turf.bearing(p1, p2);
  return SV.dir > 0 ? br : br + 180;
}
function svWalk(sign) {
  const s = SV.street;
  if (!s) return toast('Primero ubica el hombrecito sobre una calle', 'info');
  const next = SV.along + sign * SV.dir * SV.step;
  if (next < 0 || next > s.len) {
    SV.along = Math.max(0, Math.min(s.len, next));
    toast(`Fin de ${s.name}. Usa “Gira 180°” o elige otra calle en la pestaña Calles.`, 'info');
  } else SV.along = next;
  SV.pos = turf.along(s.line, SV.along, { units: 'meters' }).geometry.coordinates;
  SV.heading = svStreetBearing() + SV.look;
  svUpdate(true);
}
function svSetLook(deg) { SV.look = deg; SV.heading = svStreetBearing() + deg; svUpdate(); }
function svTurn(d) {
  if (SV.street) { SV.look = svNorm(SV.look + d); SV.heading = svStreetBearing() + SV.look; } else SV.heading += d;
  svUpdate();
}
function svGoStreet(s) {
  SV.dir = 1; SV.look = 0;
  svSnap(SV.pos, s);
  S.map.easeTo({ center: SV.pos, duration: 500 });
}
function svLookBiz(b) {
  SV.selBiz = b.key;
  if (SV.street) {
    // Ubicarse en la calle frente al negocio y mirarlo
    const p = turf.nearestPointOnLine(SV.street.line, b.c, { units: 'meters' });
    if (p.properties.dist < 70) { SV.along = p.properties.location; SV.pos = p.geometry.coordinates; }
  }
  if (svm(SV.pos, b.c) > 120) svSnap(b.c);
  SV.heading = turf.bearing(SV.pos, b.c);
  SV.look = Math.round(svNorm(SV.heading - svStreetBearing()));
  svUpdate(true);
}

/* ---------------- Render ---------------- */
function svMarker() {
  if (!SV.marker) {
    const el = document.createElement('div');
    el.className = 'sv-mk';
    el.innerHTML = `<div class="sv-cone"></div><div class="sv-dot">${PEGMAN}</div>`;
    SV.marker = new maplibregl.Marker({ element: el, draggable: true }).setLngLat(SV.pos).addTo(S.map);
    SV.marker.on('dragend', async () => {
      const ll = SV.marker.getLngLat(); SV.pos = [ll.lng, ll.lat];
      await svLoad(SV.pos); svSnap(SV.pos);
    });
  }
  SV.marker.setLngLat(SV.pos);
  SV.marker.getElement().querySelector('.sv-cone').style.transform = `rotate(${SV.heading - S.map.getBearing()}deg)`;
}
function svFrame() {
  const [lng, lat] = SV.pos;
  const hd = ((SV.heading % 360) + 360) % 360;
  $('#svExt').href = `https://www.google.com/maps/@?api=1&map_action=pano&viewpoint=${lat},${lng}&heading=${Math.round(hd)}`;
  if (SV.prov === 'mly') return svMlyGo();
  if (SV.cfg?.live) {
    if (!SV.g) return svCreatePano();
    SV.own = Date.now();
    const cur = SV.g.getPosition();
    if (!cur || svm([cur.lng(), cur.lat()], SV.pos) > 2) SV.g.setPosition({ lat, lng });
    SV.g.setPov({ heading: hd, pitch: SV.g.getPov().pitch || 0 });
    return;
  }
  const f = $('#svFrame'); if (!f) return;
  f.src = `https://maps.google.com/maps?layer=c&cbll=${lat.toFixed(6)},${lng.toFixed(6)}&cbp=12,${Math.round(((SV.heading % 360) + 360) % 360)},0,0,0&output=svembed&hl=es`;
  $('#svExt').href = `https://www.google.com/maps/@?api=1&map_action=pano&viewpoint=${lat},${lng}&heading=${Math.round(((SV.heading % 360) + 360) % 360)}`;
}
let svFrameT;
function svHeadTxt() {
  const hd = ((SV.heading % 360) + 360) % 360;
  return `${['N', 'NE', 'E', 'SE', 'S', 'SO', 'O', 'NO'][Math.round(hd / 45) % 8]} ${Math.round(hd)}°`;
}
function svLooks() { document.querySelectorAll('#sv [data-look]').forEach((b) => b.classList.toggle('on', Number(b.dataset.look) === Math.round(svNorm(SV.look)))); }
function svInfo() {
  const s = SV.street;
  $('#svStreet').textContent = s ? s.name : 'Fuera de una calle';
  $('#svSub').textContent = s ? `${ROAD_NAME[s.hw] || 'Vía'} · ${fmtDist(s.len)} · avanzaste ${fmtDist(SV.along)}` : 'Arrastra el hombrecito sobre una calle o elige una en “Calles”';
  $('#svHead').textContent = svHeadTxt();
  svLooks();
}
function svUpdate(follow) {
  if (!SV.open) return;
  svMarker();
  clearTimeout(svFrameT); svFrameT = setTimeout(svFrame, SV.cfg?.live ? 0 : 180);
  if (follow) S.map.easeTo({ center: SV.pos, duration: 400 });
  svInfo();
  svRefreshLayer();
  svRenderTabs();
  if (svm(SV.fetchedAt || SV.pos, SV.pos) > 280) svLoad(SV.pos).then(() => svRenderTabs());
}
function svPanel() {
  let el = $('#sv');
  if (!el) { el = document.createElement('div'); el.id = 'sv'; el.className = 'sv'; document.querySelector('.map-wrap').appendChild(el); }
  el.innerHTML = `
    <div class="sv-head">
      <span class="sv-hic">${PEGMAN}</span>
      <div class="sv-ttl"><b id="svStreet">Cargando…</b><span id="svSub"></span></div>
      <button class="v3-ic sv-l" id="svPrev" title="Calle anterior"><i data-lucide="chevron-left"></i></button>
      <button class="v3-ic sv-l" id="svNext" title="Calle siguiente"><i data-lucide="chevron-right"></i></button>
      <a class="v3-ic sv-l" id="svExt" target="_blank" rel="noopener" title="Abrir en Google Maps"><i data-lucide="external-link"></i></a>
      <button class="v3-ic sv-l" id="svWide" title="Agrandar / achicar panel"><i data-lucide="${SV.wide ? 'minimize-2' : 'maximize-2'}"></i></button>
      <button class="v3-ic sv-l" id="svX" title="Cerrar vista de calle (Esc)"><i data-lucide="x"></i></button>
    </div>
    <div class="sv-view">${SV.prov === 'mly' ? '<div id="svMly"></div><div id="svMlyMsg" class="sv-nopano hidden"></div>' : SV.cfg?.live ? '<div id="svPano"></div><div id="svNoPano" class="sv-nopano hidden">No hay imágenes de calle en este punto. Arrastra el hombrecito a una calle cercana.</div>' : '<iframe id="svFrame" title="Vista de calle" allow="accelerometer; gyroscope; fullscreen" allowfullscreen referrerpolicy="no-referrer-when-downgrade"></iframe><div class="sv-sync">Vista básica: los pasos que des <b>dentro</b> de la imagen no mueven el hombrecito. Usa los botones de abajo o las flechas ↑ ↓ ← →.</div>'}</div>
    <div class="sv-nav">
      <button class="btn btn-sm" id="svBack" title="Retroceder (↓ o S)"><i data-lucide="arrow-down"></i> Atrás</button>
      <div class="sv-looks">
        <button data-look="-90" title="Mirar la fachada izquierda">◀ Izq.</button>
        <button data-look="0" title="Mirar hacia adelante">▲ Frente</button>
        <button data-look="90" title="Mirar la fachada derecha">Der. ▶</button>
      </div>
      <button class="btn btn-sm btn-primary" id="svFwd" title="Avanzar (↑ o W)">Avanzar <i data-lucide="arrow-up"></i></button>
    </div>
    <div class="sv-nav2">
      <button class="v3-ic sv-l" id="svTL" title="Girar 45° a la izquierda (←)"><i data-lucide="rotate-ccw"></i></button>
      <span class="sv-headlbl">Mirando: <b id="svHead">—</b></span>
      <button class="v3-ic sv-l" id="svTR" title="Girar 45° a la derecha (→)"><i data-lucide="rotate-cw"></i></button>
      <button class="btn btn-sm" id="svU" title="Dar la vuelta: recorrer la calle en sentido contrario"><i data-lucide="repeat"></i> Gira 180°</button>
<div class="sv-prov" title="Fuente de las imágenes de calle"><button data-prov="google" class="${SV.prov === 'google' ? 'on' : ''}">Google</button><button data-prov="mly" class="${SV.prov === 'mly' ? 'on' : ''}">Mapillary${SV.cfg?.mapillaryToken ? '' : ' 🔒'}</button></div>
      <label class="sv-steplbl">Paso <select id="svStep">${[10, 20, 30, 50, 100].map((v) => `<option value="${v}" ${v === SV.step ? 'selected' : ''}>${v} m</option>`).join('')}</select></label>
      <button class="btn btn-sm" id="svMark" title="Registrar un negocio en la fachada que estás mirando"><i data-lucide="map-pin-plus"></i> Marcar aquí</button>
    </div>
    <div class="sv-tabs">
      <button data-t="biz" class="${SV.tab === 'biz' ? 'on' : ''}"><i data-lucide="store"></i> Negocios <span id="svBizN" class="badge gray"></span></button>
      <button data-t="streets" class="${SV.tab === 'streets' ? 'on' : ''}"><i data-lucide="signpost"></i> Calles <span id="svStN" class="badge gray"></span></button>
    </div>
    <div class="sv-list" id="svList"></div>`;
  icons(el);
  el.querySelector('#svX').onclick = svClose;
  el.querySelectorAll('[data-prov]').forEach((b) => b.onclick = () => { if (b.dataset.prov !== SV.prov) svSetProv(b.dataset.prov); });
  el.querySelector('#svWide').onclick = () => { SV.wide = !SV.wide; document.querySelector('.map-wrap').classList.toggle('sv-wide', SV.wide); el.querySelector('#svWide').innerHTML = `<i data-lucide="${SV.wide ? 'minimize-2' : 'maximize-2'}"></i>`; icons(el); setTimeout(() => S.map.resize(), 260); };
  el.querySelector('#svFwd').onclick = () => svWalk(1);
  el.querySelector('#svBack').onclick = () => svWalk(-1);
  el.querySelector('#svTL').onclick = () => svTurn(-45);
  el.querySelector('#svTR').onclick = () => svTurn(45);
  el.querySelector('#svU').onclick = () => { SV.dir = -SV.dir; SV.look = SV.look ? -SV.look : 0; SV.heading = svStreetBearing() + SV.look; svUpdate(); };
  el.querySelector('#svStep').onchange = (e) => { SV.step = +e.target.value; };
  el.querySelectorAll('[data-look]').forEach((b) => b.onclick = () => svSetLook(Number(b.dataset.look)));
  el.querySelectorAll('.sv-tabs [data-t]').forEach((b) => b.onclick = () => { SV.tab = b.dataset.t; el.querySelectorAll('.sv-tabs [data-t]').forEach((x) => x.classList.toggle('on', x === b)); svRenderTabs(); });
  el.querySelector('#svMark').onclick = svMarkHere;
  const cyc = (d) => {
    const list = svStreetList();
    if (!list.length) return;
    const i = list.findIndex((x) => x.s === SV.street);
    svGoStreet(list[(i + d + list.length) % list.length].s);
  };
  el.querySelector('#svPrev').onclick = () => cyc(-1);
  el.querySelector('#svNext').onclick = () => cyc(1);
}
function svStreetList() {
  return SV.streets.filter((s) => s.named || s === SV.street)
    .map((s) => ({ s, d: turf.pointToLineDistance(SV.pos, s.line, { units: 'meters' }) }))
    .filter((x) => x.d < 450).sort((a, b) => a.d - b.d);
}
function svBizList() {
  const s = SV.street;
  let list = SV.biz.map((b) => {
    const d = svm(SV.pos, b.c);
    let rel = svNorm(turf.bearing(SV.pos, b.c) - (SV.street ? svStreetBearing() : SV.heading));
    const side = d < 8 ? 'aquí' : Math.abs(rel) < 30 ? 'adelante' : Math.abs(rel) > 150 ? 'atrás' : rel > 0 ? 'a la derecha' : 'a la izquierda';
    let along = null, off = null;
    if (s) { const p = turf.nearestPointOnLine(s.line, b.c, { units: 'meters' }); along = p.properties.location; off = p.properties.dist; }
    return { b, d, side, along, off };
  });
  if (SV.bizMode === 'street' && s) {
    // Orden de recorrido: primero los que están adelante (del más cercano al más lejano), luego los de atrás
    const ahead = (x) => (x.along - SV.along) * SV.dir;
    list = list.filter((x) => x.off != null && x.off < 45 && x.along > 0.5 && x.along < s.len - 0.5)
      .sort((a, b) => { const A = ahead(a), B = ahead(b); return (A < -5) - (B < -5) || Math.abs(A) - Math.abs(B); });
  }
  else list = list.filter((x) => x.d < 200).sort((a, b) => a.d - b.d);
  if (SV.q) { const q = SV.q.toLowerCase(); list = list.filter((x) => `${x.b.name} ${x.b.rubro} ${x.b.group}`.toLowerCase().includes(q)); }
  return list;
}
function svRenderTabs() {
  const box = $('#svList'); if (!box) return;
  if (SV.loading && !SV.streets.length) { box.innerHTML = '<div class="sv-empty"><span class="spinner"></span> Cargando calles y negocios de OpenStreetMap…</div>'; return; }
  const sl = svStreetList();
  $('#svStN').textContent = sl.length;
  const bl = svBizList();
  $('#svBizN').textContent = bl.length;
  if (SV.tab === 'streets') {
    box.innerHTML = sl.length ? sl.map(({ s, d }, i) => `
      <div class="sv-row ${s === SV.street ? 'on' : ''}" data-st="${i}">
        <i data-lucide="signpost" class="sv-ri"></i>
        <div class="sv-rt"><b>${esc(s.name)}</b><span>${ROAD_NAME[s.hw] || 'Vía'} · ${fmtDist(s.len)}</span></div>
        <span class="when">${s === SV.street ? 'aquí' : fmtDist(d)}</span>
      </div>`).join('') : '<div class="sv-empty">No hay calles con nombre cerca.</div>';
    icons(box);
    box.querySelectorAll('[data-st]').forEach((r) => r.onclick = () => svGoStreet(sl[+r.dataset.st].s));
    return;
  }
  const head = `<div class="sv-bizbar">
      <div class="seg"><button data-m="street" class="${SV.bizMode === 'street' ? 'on' : ''}" ${SV.street ? '' : 'disabled'}>En esta calle</button><button data-m="around" class="${SV.bizMode === 'around' || !SV.street ? 'on' : ''}">Alrededor (200 m)</button></div>
      <input class="input sm" id="svQ" placeholder="Filtrar negocios…" value="${esc(SV.q)}">
    </div>`;
  const rows = bl.length ? bl.map(({ b, d, side }) => `
      <div class="sv-row ${SV.selBiz === b.key ? 'on' : ''}" data-bz="${esc(b.key)}">
        <i class="dot" style="color:${b.color}"></i>
        <div class="sv-rt"><b>${esc(b.name)}</b><span>${esc(b.group)}${b.rubro ? ` · ${esc(b.rubro)}` : ''}${b.direccion ? ` · ${esc(b.direccion)}` : ''}</span></div>
        <span class="when">${fmtDist(d)}<br><small>${side}</small></span>
        ${b.project ? `<span class="badge blue" title="Ya está en el proyecto">${esc(b.estado || 'Proyecto')}</span>` : `<button class="v3-ic sv-add" data-add="${esc(b.key)}" title="Agregar al proyecto"><i data-lucide="plus"></i></button>`}
      </div>`).join('') : `<div class="sv-empty">${SV.loading ? 'Cargando…' : SV.bizMode === 'street' && SV.street ? 'No hay negocios registrados en OpenStreetMap en esta calle. Recorre la calle y usa “Marcar aquí” para registrar los que veas.' : 'No hay negocios registrados cerca.'}</div>`;
  box.innerHTML = head + (SV.osmLoading ? '<div class="sv-note"><span class="spinner"></span> Buscando más detalle en OpenStreetMap (teléfono, horario)…</div>' : '') + rows;
  icons(box);
  box.querySelectorAll('[data-m]').forEach((b) => b.onclick = () => { SV.bizMode = b.dataset.m; svRenderTabs(); });
  const qi = box.querySelector('#svQ');
  qi.oninput = debounce(() => { SV.q = qi.value; svRenderTabs(); const n = $('#svQ'); n.focus(); n.setSelectionRange(n.value.length, n.value.length); }, 250);
  box.querySelectorAll('[data-bz]').forEach((r) => r.onclick = (e) => {
    if (e.target.closest('[data-add]')) return;
    const b = SV.biz.find((x) => x.key === r.dataset.bz); if (b) svLookBiz(b);
  });
  box.querySelectorAll('[data-add]').forEach((btn) => btn.onclick = () => {
    const b = SV.biz.find((x) => x.key === btn.dataset.add); if (!b) return;
    createDialog('poi', { type: 'Point', coordinates: b.c }, { rubro: b.rubro, direccion: b.direccion || undefined, contacto: b.contacto || undefined, horario: b.horario || undefined, osm: b.osm, fuente: 'OpenStreetMap', estado: 'Pendiente' }, () => { svMergeBiz(); svRenderTabs(); svRefreshLayer(); }, { cat: UBM.CATS.poi.some((c) => c.id === b.cat) ? b.cat : undefined, name: b.name });
  });
}
/* Registrar un negocio en la fachada que se está mirando (unos metros hacia la vista) */
function svMarkHere() {
  if (!SV.pos) return;
  const p = turf.destination(SV.pos, SV.look ? 9 : 4, SV.heading, { units: 'meters' }).geometry.coordinates;
  createDialog('poi', { type: 'Point', coordinates: p }, { fuente: 'Vista de calle', estado: 'Pendiente' }, () => { svMergeBiz(); svRenderTabs(); });
}

/* Teclado: flechas para caminar y girar mientras la vista de calle está abierta */
document.addEventListener('keydown', (e) => {
  if (!SV.open || e.ctrlKey || e.metaKey || e.altKey || e.target.closest?.('input, textarea, select') || document.querySelector('.modal-backdrop')) return;
  const k = e.key;
  if (k === 'Escape') { svClose(); return; }
  if (k === 'ArrowUp') svWalk(1); else if (k === 'ArrowDown') svWalk(-1);
  else if (k === 'ArrowLeft') svTurn(-45); else if (k === 'ArrowRight') svTurn(45);
  else return;
  e.preventDefault(); e.stopPropagation();
}, true);

function svInit(map) {
  map.addControl(new PegmanControl(), 'top-right');
  map.on('rotate', () => { if (SV.marker) SV.marker.getElement().querySelector('.sv-cone').style.transform = `rotate(${SV.heading - map.getBearing()}deg)`; });
}
