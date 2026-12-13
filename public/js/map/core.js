/* =========================================================
   UBIMAP — núcleo cartográfico compartido (editor e impresión)
   ========================================================= */
const UBM = {};

/* ---------- Catálogo de categorías ---------- */
UBM.CATS = {
  poi: [
    { id: 'negocio', name: 'Negocio', icon: 'Store', color: '#2563eb' },
    { id: 'restaurante', name: 'Restaurante / comida', icon: 'Utensils', color: '#ea580c' },
    { id: 'bodega', name: 'Bodega / minimarket', icon: 'ShoppingBasket', color: '#0891b2' },
    { id: 'mercado', name: 'Mercado / galería', icon: 'ShoppingCart', color: '#ca8a04' },
    { id: 'vivienda', name: 'Casa / vivienda', icon: 'House', color: '#65a30d' },
    { id: 'edificio', name: 'Edificio / condominio', icon: 'Building2', color: '#475569' },
    { id: 'lote', name: 'Lote / terreno', icon: 'LandPlot', color: '#a16207' },
    { id: 'cliente', name: 'Cliente potencial', icon: 'UserCheck', color: '#16a34a' },
    { id: 'competencia', name: 'Competencia', icon: 'Swords', color: '#dc2626' },
    { id: 'colegio', name: 'Colegio / educación', icon: 'School', color: '#7c3aed' },
    { id: 'salud', name: 'Salud / farmacia', icon: 'Hospital', color: '#e11d48' },
    { id: 'banco', name: 'Banco / agente', icon: 'Landmark', color: '#0f766e' },
    { id: 'seguridad', name: 'Comisaría / serenazgo', icon: 'Shield', color: '#1e3a8a' },
    { id: 'transporte', name: 'Paradero / transporte', icon: 'Bus', color: '#9333ea' },
    { id: 'grifo', name: 'Grifo / estación', icon: 'Fuel', color: '#b45309' },
    { id: 'parque', name: 'Parque / área verde', icon: 'Trees', color: '#15803d' },
    { id: 'incidente', name: 'Incidente / riesgo', icon: 'TriangleAlert', color: '#b91c1c' },
    { id: 'otro', name: 'Otro punto', icon: 'MapPin', color: '#64748b' },
  ],
  zone: [
    { id: 'roja', name: 'Zona roja (riesgo alto)', color: '#dc2626' },
    { id: 'amarilla', name: 'Zona amarilla (precaución)', color: '#eab308' },
    { id: 'verde', name: 'Zona verde (segura / oportunidad)', color: '#16a34a' },
    { id: 'comercial', name: 'Zona comercial', color: '#7c3aed' },
    { id: 'residencial', name: 'Zona residencial', color: '#0ea5e9' },
    { id: 'industrial', name: 'Zona industrial', color: '#64748b' },
    { id: 'estudio', name: 'Área de estudio', color: '#1f5eff' },
    { id: 'alcance', name: 'Alcance por tiempo', color: '#0d9488' },
    { id: 'sector', name: 'Sector de trabajo', color: '#4f46e5' },
    { id: 'reparto', name: 'Zona de reparto', color: '#0891b2' },
    { id: 'envio', name: 'Zona de envío (tarifa)', color: '#059669' },
    { id: 'otra', name: 'Otra zona', color: '#db2777' },
  ],
  route: [
    { id: 'recorrido', name: 'Ruta de recorrido', color: '#1f5eff' },
    { id: 'reparto', name: 'Ruta de reparto', color: '#0d9488' },
    { id: 'cobranza', name: 'Ruta de cobranza / visitas', color: '#9333ea' },
    { id: 'acceso', name: 'Vía de acceso', color: '#f59e0b' },
    { id: 'alternativa', name: 'Ruta alternativa', color: '#7c3aed', dash: true },
    { id: 'evacuacion', name: 'Ruta de evacuación', color: '#16a34a', dash: true },
    { id: 'peligrosa', name: 'Ruta peligrosa', color: '#dc2626', dash: true },
    { id: 'trocha', name: 'Trocha (camino de tierra)', color: '#a16207', dash: true },
    { id: 'sinasfaltar', name: 'Calle sin asfaltar', color: '#65a30d', dash: true },
    { id: 'peatonal', name: 'Peatonal / vereda', color: '#db2777', dash: true },
    { id: 'escalera', name: 'Escalera', color: '#7c3aed', dash: true },
    { id: 'ciclovia', name: 'Ciclovía', color: '#0891b2', dash: true },
  ],
  radius: [
    { id: 'influencia', name: 'Área de influencia', color: '#1f5eff' },
    { id: 'cobertura', name: 'Cobertura de servicio', color: '#0d9488' },
    { id: 'riesgo', name: 'Radio de riesgo', color: '#dc2626' },
    { id: 'envio', name: 'Radio de envío (tarifa)', color: '#059669' },
  ],
  note: [
    { id: 'nota', name: 'Nota de campo', color: '#f59e0b' },
  ],
};
UBM.KIND_LABEL = { poi: 'Puntos', route: 'Rutas', zone: 'Zonas', radius: 'Radios', note: 'Notas' };
UBM.KIND_ICON = { poi: 'map-pin', route: 'route', zone: 'hexagon', radius: 'circle-dot', note: 'sticky-note' };
UBM.cat = (kind, id) => (UBM.CATS[kind] || []).find((c) => c.id === id) || (UBM.CATS[kind] || [])[0] || { id, name: id, color: '#64748b' };

/* ---------- Mapas base ---------- */
const ESRI = 'https://server.arcgisonline.com/ArcGIS/rest/services';
UBM.BASEMAPS = {
  calles: { name: 'Calles', style: 'https://tiles.openfreemap.org/styles/liberty', thumb: `${ESRI}/World_Street_Map/MapServer/tile/14/8546/4652` },
  claro: { name: 'Claro', style: 'https://tiles.openfreemap.org/styles/positron', thumb: `${ESRI}/Canvas/World_Light_Gray_Base/MapServer/tile/14/8546/4652` },
  oscuro: { name: 'Oscuro', style: 'https://tiles.openfreemap.org/styles/dark', thumb: `${ESRI}/Canvas/World_Dark_Gray_Base/MapServer/tile/14/8546/4652` },
  satelite: {
    name: 'Satélite',
    style: () => rasterStyle([`${ESRI}/World_Imagery/MapServer/tile/{z}/{y}/{x}`], 'Imágenes © Esri, Maxar, Earthstar Geographics', 19),
    thumb: `${ESRI}/World_Imagery/MapServer/tile/14/8546/4652`,
  },
  hibrido: {
    name: 'Híbrido',
    style: () => rasterStyle([`${ESRI}/World_Imagery/MapServer/tile/{z}/{y}/{x}`], 'Imágenes © Esri, Maxar · Referencia © Esri', 19,
      [[`${ESRI}/Reference/World_Transportation/MapServer/tile/{z}/{y}/{x}`], [`${ESRI}/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}`]]),
    thumb: `${ESRI}/World_Imagery/MapServer/tile/14/8546/4652`,
  },
  google: {
    name: 'Google', needsKey: 'google',
    style: () => UBM.G.roadmap ? rasterStyle([UBM.gTiles('roadmap')], 'Datos del mapa ©' + new Date().getFullYear() + ' Google', 22) : rasterStyle(['https://tile.openstreetmap.org/{z}/{x}/{y}.png'], '© OpenStreetMap', 19),
    thumb: '/img/google-thumb.svg',
  },
  google_hyb: {
    name: 'Google Sat.', needsKey: 'google',
    style: () => UBM.G.hybrid ? rasterStyle([UBM.gTiles('hybrid')], 'Imágenes ©' + new Date().getFullYear() + ' Google', 22) : rasterStyle([`${ESRI}/World_Imagery/MapServer/tile/{z}/{y}/{x}`], 'Imágenes © Esri', 19),
    thumb: '/img/google-sat-thumb.svg',
  },
  esri: {
    name: 'Esri calles',
    style: () => rasterStyle([`${ESRI}/World_Street_Map/MapServer/tile/{z}/{y}/{x}`], 'Mapa © Esri, HERE, Garmin, © OpenStreetMap', 19),
    thumb: `${ESRI}/World_Street_Map/MapServer/tile/14/8546/4652`,
  },
  topo: {
    name: 'Topográfico',
    style: () => rasterStyle([`${ESRI}/World_Topo_Map/MapServer/tile/{z}/{y}/{x}`], 'Mapa © Esri, HERE, Garmin, USGS, © OpenStreetMap', 19),
    thumb: `${ESRI}/World_Topo_Map/MapServer/tile/14/8546/4652`,
  },
  osm: {
    name: 'OSM',
    style: () => rasterStyle(['https://tile.openstreetmap.org/{z}/{x}/{y}.png'], '© colaboradores de OpenStreetMap', 19),
    thumb: 'https://tile.openstreetmap.org/14/4652/8546.png',
  },
};
/* Google Map Tiles API (oficial). Requiere GOOGLE_MAPS_KEY con "Map Tiles API" habilitada. */
UBM.G = { key: null };
UBM.gTiles = (t) => `https://tile.googleapis.com/v1/2dtiles/{z}/{x}/{y}?session=${UBM.G[t]}&key=${UBM.G.key}`;
UBM.gInit = async (cfg) => {
  if (!cfg?.gmapsKey) return false;
  UBM.G.key = cfg.gmapsKey;
  const bodies = { roadmap: { mapType: 'roadmap', language: 'es-419', region: 'PE', scale: 'scaleFactor2x', highDpi: true }, hybrid: { mapType: 'satellite', language: 'es-419', region: 'PE', layerTypes: ['layerRoadmap'] } };
  const cache = JSON.parse(localStorage.getItem('ubm-gsess') || '{}');
  await Promise.all(Object.entries(bodies).map(async ([t, body]) => {
    const c = cache[t];
    if (c && c.key === cfg.gmapsKey && c.expiry * 1000 > Date.now() + 864e5) { UBM.G[t] = c.session; return; }
    try {
      const r = await fetch(`https://tile.googleapis.com/v1/createSession?key=${encodeURIComponent(cfg.gmapsKey)}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      if (!r.ok) return;
      const j = await r.json();
      UBM.G[t] = j.session; cache[t] = { session: j.session, expiry: Number(j.expiry), key: cfg.gmapsKey };
    } catch { /* sin conexión */ }
  }));
  localStorage.setItem('ubm-gsess', JSON.stringify(cache));
  return !!UBM.G.roadmap;
};
UBM.resolveStyle = (key) => {
  const b = UBM.BASEMAPS[key] || UBM.BASEMAPS.calles;
  return typeof b.style === 'function' ? b.style() : b.style;
};

/* ---------- Clasificación vial (OpenMapTiles "transportation") ---------- */
UBM.ROAD_CLASSES = [
  { id: 'motorway', name: 'Vía expresa / autopista', color: '#e11d48', match: ['motorway', 'trunk'] },
  { id: 'primary', name: 'Avenida principal', color: '#f97316', match: ['primary'] },
  { id: 'secondary', name: 'Avenida secundaria', color: '#eab308', match: ['secondary'] },
  { id: 'tertiary', name: 'Vía colectora', color: '#22c55e', match: ['tertiary'] },
  { id: 'minor', name: 'Calle / jirón', color: '#3b82f6', match: ['minor', 'residential', 'unclassified', 'living_street'] },
  { id: 'service', name: 'Vía de servicio', color: '#a855f7', match: ['service'] },
  { id: 'track', name: 'Trocha / sin asfaltar', color: '#a16207', match: ['track'] },
  { id: 'path', name: 'Peatonal / ciclovía', color: '#94a3b8', match: ['path', 'pedestrian', 'footway', 'cycleway', 'steps'] },
];

/* ---------- Iconos dibujados en canvas (sincrónico) ---------- */
function drawLucide(ctx, name) {
  const node = window.lucide && lucide.icons[name];
  if (!node) return;
  for (const [tag, a] of node) {
    ctx.beginPath();
    if (tag === 'path') { ctx.stroke(new Path2D(a.d)); continue; }
    if (tag === 'circle') ctx.arc(+a.cx, +a.cy, +a.r, 0, Math.PI * 2);
    else if (tag === 'ellipse') ctx.ellipse(+a.cx, +a.cy, +a.rx, +a.ry, 0, 0, Math.PI * 2);
    else if (tag === 'rect') ctx.roundRect ? ctx.roundRect(+a.x, +a.y, +a.width, +a.height, +(a.rx || 0)) : ctx.rect(+a.x, +a.y, +a.width, +a.height);
    else if (tag === 'line') { ctx.moveTo(+a.x1, +a.y1); ctx.lineTo(+a.x2, +a.y2); }
    else if (tag === 'polyline' || tag === 'polygon') {
      const pts = a.points.trim().split(/[\s,]+/).map(Number);
      ctx.moveTo(pts[0], pts[1]);
      for (let i = 2; i < pts.length; i += 2) ctx.lineTo(pts[i], pts[i + 1]);
      if (tag === 'polygon') ctx.closePath();
    }
    ctx.stroke();
  }
}

function makeImage(id) {
  const R = 2;
  const [type, a, b] = id.split('|');
  const cv = document.createElement('canvas');
  const ctx = cv.getContext('2d');
  if (type === 'pin') {
    const W = 34, H = 44, color = b || '#2563eb';
    cv.width = W * R; cv.height = H * R; ctx.scale(R, R);
    ctx.fillStyle = 'rgba(0,0,0,.22)';
    ctx.beginPath(); ctx.ellipse(17, 41.5, 6, 2.2, 0, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.arc(17, 16, 14, 0.78 * Math.PI, 0.22 * Math.PI, false); ctx.lineTo(17, 40); ctx.closePath();
    ctx.fillStyle = color; ctx.fill();
    ctx.lineWidth = 2.2; ctx.strokeStyle = '#fff'; ctx.stroke();
    ctx.save(); ctx.translate(9, 8); ctx.scale(16 / 24, 16 / 24);
    ctx.strokeStyle = '#fff'; ctx.lineWidth = 2.3; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    drawLucide(ctx, a); ctx.restore();
  } else if (type === 'note') {
    const S = 30, color = a || '#f59e0b';
    cv.width = S * R; cv.height = S * R; ctx.scale(R, R);
    ctx.beginPath(); ctx.roundRect ? ctx.roundRect(2, 2, 26, 26, 7) : ctx.rect(2, 2, 26, 26);
    ctx.fillStyle = color; ctx.fill(); ctx.lineWidth = 2; ctx.strokeStyle = '#fff'; ctx.stroke();
    ctx.save(); ctx.translate(7, 7); ctx.scale(16 / 24, 16 / 24);
    ctx.strokeStyle = '#fff'; ctx.lineWidth = 2.4; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    drawLucide(ctx, 'StickyNote'); ctx.restore();
  } else if (type === 'arrow' || type === 'arrow2') {
    // arrow = un sentido (>) · arrow2 = doble sentido (< >) · a = 'r' flecha roja (contramano)
    const W = type === 'arrow2' ? 30 : 16, S = 16;
    cv.width = W * R; cv.height = S * R; ctx.scale(R, R);
    ctx.beginPath();
    if (type === 'arrow2') { ctx.moveTo(8, 3.5); ctx.lineTo(3.5, 8); ctx.lineTo(8, 12.5); ctx.moveTo(3.5, 8); ctx.lineTo(26.5, 8); ctx.moveTo(22, 3.5); ctx.lineTo(26.5, 8); ctx.lineTo(22, 12.5); }
    else { ctx.moveTo(5, 3); ctx.lineTo(11, 8); ctx.lineTo(5, 13); }
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    // un sentido: blanca · doble sentido: verde · contramano: roja (las de color llevan borde blanco)
    const col = a === 'r' ? '#dc2626' : type === 'arrow2' ? '#16a34a' : '#fff';
    ctx.strokeStyle = col === '#fff' ? 'rgba(0,0,0,.4)' : '#fff'; ctx.lineWidth = col === '#fff' ? 4.5 : 5.5; ctx.stroke();
    ctx.strokeStyle = col; ctx.lineWidth = 2.6; ctx.stroke();
  } else if (type === 'vertex') {
    const S = 14;
    cv.width = S * R; cv.height = S * R; ctx.scale(R, R);
    ctx.beginPath(); ctx.arc(7, 7, 5, 0, Math.PI * 2); ctx.fillStyle = a || '#1f5eff'; ctx.fill();
    ctx.lineWidth = 2; ctx.strokeStyle = '#fff'; ctx.stroke();
  } else return null;
  return { width: cv.width, height: cv.height, data: ctx.getImageData(0, 0, cv.width, cv.height).data };
}

UBM.bindImages = (map) => {
  map.on('styleimagemissing', (e) => {
    if (!/^(pin|note|arrow2?|vertex)\|/.test(e.id) || map.hasImage(e.id)) return;
    const img = makeImage(e.id);
    if (img) map.addImage(e.id, img, { pixelRatio: 2 });
  });
};

/* ---------- Conversión de elementos a GeoJSON ---------- */
UBM.metrics = (f) => {
  const g = f.geometry;
  try {
    if (g.type === 'LineString' || g.type === 'MultiLineString') return { length: turf.length(g, { units: 'meters' }) };
    if (g.type === 'Polygon' || g.type === 'MultiPolygon') return { area: turf.area(g), perimeter: turf.length(turf.polygonToLine(g), { units: 'meters' }) };
  } catch (e) { /* geometría degenerada */ }
  return {};
};

/* Costo de envío de una zona o radio (null si no tiene tarifa) */
UBM.shipCost = (f) => { const v = f?.properties?.costo_envio; return v === undefined || v === null || v === '' || isNaN(Number(v)) ? null : Number(v); };
UBM.money = (v) => (Number(v) === 0 ? 'Envío gratis' : `S/ ${Number(v).toFixed(2)}`);
UBM.toGeoJSON = (features, { hidden = new Set() } = {}) => {
  const shapes = [], labels = [], stops = [];
  for (const f of features) {
    if (!f.visible || hidden.has(f.kind) || hidden.has(`${f.kind}:${f.category}`)) continue;
    const cat = UBM.cat(f.kind, f.category);
    const color = f.color || cat.color;
    const props = { id: f.id, kind: f.kind, category: f.category, name: f.name, color, dash: !!cat.dash };
    if (f.kind === 'route') props.sentido = f.properties?.sentido || '';
    if (f.kind === 'poi') props.icon = `pin|${cat.icon || 'MapPin'}|${color}`;
    if (f.kind === 'note') props.icon = `note|${color}`;
    if (f.kind === 'zone' || f.kind === 'radius') props.h = f.kind === 'zone' ? ({ roja: 60, amarilla: 40, verde: 25 }[f.category] || 30) : 15;
    shapes.push({ type: 'Feature', id: f.id, properties: props, geometry: f.geometry });
    if (Array.isArray(f.properties?.paradas)) {
      for (const s of f.properties.paradas) {
        stops.push({ type: 'Feature', properties: { id: f.id, n: s.n === 0 ? 'A' : String(s.n), origin: s.n === 0, color }, geometry: { type: 'Point', coordinates: [s.lng, s.lat] } });
      }
    }
    if (f.kind === 'zone' || f.kind === 'radius') {
      try {
        const pt = turf.pointOnFeature(f.geometry);
        const cost = UBM.shipCost(f);
        labels.push({ type: 'Feature', properties: { id: f.id, name: cost == null ? f.name : `${f.name}\n${UBM.money(cost)}`, color }, geometry: pt.geometry });
      } catch (e) { /* ignorar */ }
    }
  }
  return {
    shapes: { type: 'FeatureCollection', features: shapes },
    labels: { type: 'FeatureCollection', features: labels },
    stops: { type: 'FeatureCollection', features: stops },
  };
};

/* ---------- Capas propias (se re-agregan tras cada cambio de estilo) ---------- */
const FONT = ['Noto Sans Regular'];
const FONT_B = ['Noto Sans Bold'];
const EMPTY = { type: 'FeatureCollection', features: [] };

/* Ajustes de la vista 3D */
UBM.V3_DEFAULT = { exag: 1.5, bScale: 1, zScale: 1, shade: true, sky: true, buildings: true, light: 210, palette: 'altura' };
const BLD_PALETTES = {
  altura: ['interpolate', ['linear'], ['coalesce', ['get', 'render_height'], 6], 0, '#e8dfd1', 8, '#d9cbb6', 20, '#b9c2d3', 45, '#8ea2c4', 90, '#647fb0', 180, '#3f5b93'],
  neutro: ['interpolate', ['linear'], ['coalesce', ['get', 'render_height'], 6], 0, '#eceff3', 40, '#cfd6e0', 150, '#aab4c3'],
  tipo: ['match', ['coalesce', ['get', 'class'], ''], 'commercial', '#f59e0b', 'retail', '#f59e0b', 'industrial', '#a16207', 'school', '#8b5cf6', 'university', '#8b5cf6', 'hospital', '#e11d48', 'church', '#0d9488', 'office', '#3b82f6', '#cbd5e1'],
};

UBM.addOverlays = (map, opts = {}) => {
  const st = map.getStyle();
  const v3 = { ...UBM.V3_DEFAULT, ...(opts.v3 || {}) };

  // Fuente vectorial para edificios 3D y capa vial
  if (!map.getSource('ubm-omt')) map.addSource('ubm-omt', { type: 'vector', url: 'https://tiles.openfreemap.org/planet' });
  if (!map.getSource('ubm-dem')) {
    map.addSource('ubm-dem', {
      type: 'raster-dem', encoding: 'terrarium', tileSize: 256, maxzoom: 15,
      tiles: ['https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png'],
      attribution: 'Relieve © Mapzen / AWS Terrain Tiles',
    });
  }
  if (!map.getSource('ubm-dem-hs')) {
    map.addSource('ubm-dem-hs', { type: 'raster-dem', encoding: 'terrarium', tileSize: 256, maxzoom: 15, tiles: ['https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png'] });
  }
  // Sombreado del relieve, debajo de calles y nombres del mapa base
  const firstSymbol = st.layers.find((l) => l.type === 'symbol' && !l.id.startsWith('ubm-'))?.id;
  map.addLayer({
    id: 'ubm-hillshade', type: 'hillshade', source: 'ubm-dem-hs',
    layout: { visibility: opts.is3d && v3.shade ? 'visible' : 'none' },
    paint: { 'hillshade-exaggeration': .55, 'hillshade-shadow-color': '#3b4252', 'hillshade-highlight-color': '#ffffff', 'hillshade-accent-color': '#5a6478', 'hillshade-illumination-direction': 315 },
  }, firstSymbol);
  // Ocultar edificios 3D propios del estilo para no duplicar y mostrar nombres en español/locales
  for (const l of st.layers) {
    if (l.id.startsWith('ubm-')) continue;
    if (l.type === 'fill-extrusion') map.setLayoutProperty(l.id, 'visibility', 'none');
    if (l.type === 'symbol' && l.layout && l.layout['text-field'] && JSON.stringify(l.layout['text-field']).includes('name')) {
      map.setLayoutProperty(l.id, 'text-field', ['coalesce', ['get', 'name:es'], ['get', 'name'], ['get', 'name:latin']]);
    }
  }

  // Clasificación vial
  const roadColor = ['match', ['get', 'class']];
  const roadW = ['match', ['get', 'class']];
  const widths = { motorway: 6, primary: 5, secondary: 4, tertiary: 3.2, minor: 2.2, service: 1.6, track: 1.6, path: 1.2 };
  for (const rc of UBM.ROAD_CLASSES) {
    roadColor.push(rc.match, rc.color);
    roadW.push(rc.match, widths[rc.id]);
  }
  roadColor.push('#94a3b8'); roadW.push(1);
  map.addLayer({
    id: 'ubm-roads-casing', type: 'line', source: 'ubm-omt', 'source-layer': 'transportation', minzoom: 10,
    filter: ['in', ['get', 'class'], ['literal', UBM.ROAD_CLASSES.flatMap((r) => r.match)]],
    layout: { visibility: opts.roads ? 'visible' : 'none', 'line-cap': 'round', 'line-join': 'round' },
    paint: { 'line-color': '#0b1424', 'line-opacity': .55, 'line-width': ['interpolate', ['linear'], ['zoom'], 12, ['*', roadW, .6], 16, ['*', roadW, 2.1], 19, ['*', roadW, 4.2]] },
  });
  map.addLayer({
    id: 'ubm-roads', type: 'line', source: 'ubm-omt', 'source-layer': 'transportation', minzoom: 10,
    filter: ['in', ['get', 'class'], ['literal', UBM.ROAD_CLASSES.flatMap((r) => r.match)]],
    layout: { visibility: opts.roads ? 'visible' : 'none', 'line-cap': 'round', 'line-join': 'round' },
    paint: { 'line-color': roadColor, 'line-width': ['interpolate', ['linear'], ['zoom'], 12, ['*', roadW, .4], 16, ['*', roadW, 1.5], 19, ['*', roadW, 3.2]] },
  });
  map.addLayer({
    id: 'ubm-roads-label', type: 'symbol', source: 'ubm-omt', 'source-layer': 'transportation_name', minzoom: 14,
    layout: {
      visibility: opts.roads ? 'visible' : 'none', 'symbol-placement': 'line', 'text-field': ['get', 'name'],
      'text-font': FONT_B, 'text-size': 11.5, 'text-max-angle': 30,
    },
    paint: { 'text-color': '#0b1424', 'text-halo-color': '#fff', 'text-halo-width': 1.8 },
  });

  // Edificios 3D
  map.addLayer({
    id: 'ubm-buildings-3d', type: 'fill-extrusion', source: 'ubm-omt', 'source-layer': 'building', minzoom: 13,
    layout: { visibility: opts.is3d && v3.buildings ? 'visible' : 'none' },
    paint: {
      'fill-extrusion-color': BLD_PALETTES[v3.palette] || BLD_PALETTES.altura,
      'fill-extrusion-height': ['interpolate', ['linear'], ['zoom'], 13, 0, 14.2, ['*', ['coalesce', ['get', 'render_height'], 6], v3.bScale]],
      'fill-extrusion-base': ['*', ['coalesce', ['get', 'render_min_height'], 0], v3.bScale],
      'fill-extrusion-opacity': .94,
      'fill-extrusion-vertical-gradient': true,
    },
  });

  // Elementos del proyecto
  map.addSource('ubm', { type: 'geojson', data: opts.data?.shapes || EMPTY, promoteId: 'id' });
  map.addSource('ubm-rdir', { type: 'geojson', data: UBM.routeDir ? UBM.routeDir(map, opts.data?.shapes) : EMPTY });
  map.addSource('ubm-labels', { type: 'geojson', data: opts.data?.labels || EMPTY });
  map.addSource('ubm-stops', { type: 'geojson', data: opts.data?.stops || EMPTY });
  const isArea = ['in', ['geometry-type'], ['literal', ['Polygon', 'MultiPolygon']]];
  const isLine = ['in', ['geometry-type'], ['literal', ['LineString', 'MultiLineString']]];

  map.addLayer({
    id: 'ubm-area-fill', type: 'fill', source: 'ubm', filter: isArea,
    layout: { visibility: opts.is3d ? 'none' : 'visible' },
    paint: { 'fill-color': ['get', 'color'], 'fill-opacity': ['case', ['boolean', ['feature-state', 'sel'], false], .38, .24] },
  });
  map.addLayer({
    id: 'ubm-area-3d', type: 'fill-extrusion', source: 'ubm', filter: isArea,
    layout: { visibility: opts.is3d ? 'visible' : 'none' },
    paint: { 'fill-extrusion-color': ['get', 'color'], 'fill-extrusion-height': ['*', ['get', 'h'], v3.zScale], 'fill-extrusion-opacity': .5, 'fill-extrusion-vertical-gradient': true },
  });
  map.addLayer({
    id: 'ubm-area-line', type: 'line', source: 'ubm', filter: isArea,
    paint: {
      'line-color': ['get', 'color'],
      'line-width': ['case', ['boolean', ['feature-state', 'sel'], false], 4, 2.2],
    },
  });
  map.addLayer({
    id: 'ubm-radius-line', type: 'line', source: 'ubm', filter: ['all', isArea, ['==', ['get', 'kind'], 'radius']],
    paint: { 'line-color': '#ffffff', 'line-width': 1.2, 'line-dasharray': [3, 3] },
  });
  map.addLayer({
    id: 'ubm-line-casing', type: 'line', source: 'ubm', filter: isLine,
    layout: { 'line-cap': 'round', 'line-join': 'round' },
    paint: { 'line-color': '#ffffff', 'line-width': ['case', ['boolean', ['feature-state', 'sel'], false], 11, 8], 'line-opacity': .95 },
  });
  map.addLayer({
    id: 'ubm-line', type: 'line', source: 'ubm', filter: ['all', isLine, ['!', ['get', 'dash']]],
    layout: { 'line-cap': 'round', 'line-join': 'round' },
    paint: { 'line-color': ['get', 'color'], 'line-width': ['case', ['boolean', ['feature-state', 'sel'], false], 7, 5] },
  });
  map.addLayer({
    id: 'ubm-line-dash', type: 'line', source: 'ubm', filter: ['all', isLine, ['get', 'dash']],
    layout: { 'line-join': 'round' },
    paint: { 'line-color': ['get', 'color'], 'line-width': ['case', ['boolean', ['feature-state', 'sel'], false], 7, 5], 'line-dasharray': [2, 1.2] },
  });
  map.addLayer({
    id: 'ubm-line-arrows', type: 'symbol', source: 'ubm-rdir', filter: isLine, minzoom: 13,
    layout: { 'symbol-placement': 'line', 'symbol-spacing': 80, 'icon-image': ['match', ['get', 'st'], 'two', 'arrow2|w', 'wrong', 'arrow|r', 'arrow|w'],
      'icon-size': ['match', ['get', 'st'], 'two', 1, 'wrong', 1, .95], 'icon-allow-overlap': true, 'icon-rotation-alignment': 'map' },
  });
  map.addLayer({
    id: 'ubm-route-jn', type: 'circle', source: 'ubm-rdir', filter: ['all', ['==', ['geometry-type'], 'Point'], ['has', 'jn']], minzoom: 14,
    paint: { 'circle-radius': ['interpolate', ['linear'], ['zoom'], 14, 3.5, 18, 6.5], 'circle-color': '#fff', 'circle-stroke-color': '#0f172a', 'circle-stroke-width': 2 },
  });
  map.addLayer({
    id: 'ubm-line-label', type: 'symbol', source: 'ubm', filter: isLine, minzoom: 14,
    layout: { 'symbol-placement': 'line', 'text-field': ['get', 'name'], 'text-font': FONT_B, 'text-size': 12, 'text-offset': [0, -1.2], 'text-max-angle': 35, 'symbol-spacing': 400 },
    paint: { 'text-color': ['get', 'color'], 'text-halo-color': '#fff', 'text-halo-width': 2 },
  });
  map.addLayer({
    id: 'ubm-area-label', type: 'symbol', source: 'ubm-labels', minzoom: 12,
    layout: { 'text-field': ['get', 'name'], 'text-font': FONT_B, 'text-size': 13, 'text-max-width': 10, 'text-allow-overlap': false },
    paint: { 'text-color': ['get', 'color'], 'text-halo-color': '#fff', 'text-halo-width': 2.2 },
  });
  // Mapa de calor de puntos (densidad de negocios / clientes)
  map.addLayer({
    id: 'ubm-heat', type: 'heatmap', source: 'ubm', filter: ['all', ['==', ['geometry-type'], 'Point'], ['==', ['get', 'kind'], 'poi']],
    layout: { visibility: opts.heat ? 'visible' : 'none' },
    paint: {
      'heatmap-weight': 1,
      'heatmap-intensity': ['interpolate', ['linear'], ['zoom'], 10, .8, 17, 2.2],
      'heatmap-radius': ['interpolate', ['linear'], ['zoom'], 10, 14, 15, 32, 18, 60],
      'heatmap-opacity': .78,
      'heatmap-color': ['interpolate', ['linear'], ['heatmap-density'], 0, 'rgba(37,99,235,0)', .15, '#3b82f6', .35, '#22d3ee', .55, '#a3e635', .75, '#facc15', .9, '#f97316', 1, '#dc2626'],
    },
  });
  // Paradas numeradas de rutas de reparto
  map.addLayer({
    id: 'ubm-stop-circle', type: 'circle', source: 'ubm-stops',
    paint: { 'circle-radius': ['case', ['get', 'origin'], 12, 10], 'circle-color': ['case', ['get', 'origin'], '#0b1424', ['get', 'color']], 'circle-stroke-color': '#fff', 'circle-stroke-width': 2.5, 'circle-translate': [14, -34] },
  });
  map.addLayer({
    id: 'ubm-stop-num', type: 'symbol', source: 'ubm-stops',
    layout: { 'text-field': ['get', 'n'], 'text-font': FONT_B, 'text-size': 11.5, 'text-allow-overlap': true, 'text-ignore-placement': true },
    paint: { 'text-color': '#ffffff', 'text-translate': [14, -34] },
  });
  map.addLayer({
    id: 'ubm-sel-halo', type: 'circle', source: 'ubm', filter: ['==', ['geometry-type'], 'Point'],
    paint: {
      'circle-radius': 20, 'circle-color': '#1f5eff', 'circle-translate': [0, -12], 'circle-stroke-color': '#1f5eff',
      'circle-opacity': ['case', ['boolean', ['feature-state', 'sel'], false], .18, 0],
      'circle-stroke-width': ['case', ['boolean', ['feature-state', 'sel'], false], 2, 0],
    },
  });
  map.addLayer({
    id: 'ubm-points', type: 'symbol', source: 'ubm', filter: ['==', ['geometry-type'], 'Point'],
    layout: {
      'icon-image': ['get', 'icon'], 'icon-anchor': 'bottom', 'icon-allow-overlap': true, 'icon-size': ['interpolate', ['linear'], ['zoom'], 10, .6, 15, .95],
      'text-field': ['step', ['zoom'], '', 15, ['get', 'name']], 'text-font': FONT_B, 'text-size': 11.5, 'text-anchor': 'top', 'text-offset': [0, .3], 'text-optional': true, 'text-max-width': 9,
    },
    paint: { 'text-color': '#0f172a', 'text-halo-color': '#fff', 'text-halo-width': 1.8 },
  });
  map.moveLayer('ubm-stop-circle');
  map.moveLayer('ubm-stop-num');
};

UBM.setData = (map, data) => {
  map.getSource('ubm')?.setData(data.shapes);
  map.getSource('ubm-rdir')?.setData(UBM.routeDir ? UBM.routeDir(map, data.shapes) : data.shapes);
  map.getSource('ubm-labels')?.setData(data.labels);
  map.getSource('ubm-stops')?.setData(data.stops);
};

UBM.set3D = (map, on, v3in = {}) => {
  const v3 = { ...UBM.V3_DEFAULT, ...v3in };
  const vis = (id, v) => map.getLayer(id) && map.setLayoutProperty(id, 'visibility', v ? 'visible' : 'none');
  vis('ubm-buildings-3d', on && v3.buildings);
  vis('ubm-area-3d', on);
  vis('ubm-area-fill', !on);
  vis('ubm-hillshade', on && v3.shade);
  if (map.getLayer('ubm-buildings-3d')) {
    map.setPaintProperty('ubm-buildings-3d', 'fill-extrusion-color', BLD_PALETTES[v3.palette] || BLD_PALETTES.altura);
    map.setPaintProperty('ubm-buildings-3d', 'fill-extrusion-height', ['interpolate', ['linear'], ['zoom'], 13, 0, 14.2, ['*', ['coalesce', ['get', 'render_height'], 6], v3.bScale]]);
    map.setPaintProperty('ubm-buildings-3d', 'fill-extrusion-base', ['*', ['coalesce', ['get', 'render_min_height'], 0], v3.bScale]);
  }
  if (map.getLayer('ubm-area-3d')) map.setPaintProperty('ubm-area-3d', 'fill-extrusion-height', ['*', ['get', 'h'], v3.zScale]);
  try {
    const cur = map.getTerrain && map.getTerrain();
    if (on && v3.exag > 0) { if (!cur || cur.exaggeration !== v3.exag) map.setTerrain({ source: 'ubm-dem', exaggeration: v3.exag }); }
    else if (cur) map.setTerrain(null);
  } catch (e) { /* sin terreno */ }
  try { map.setLight({ anchor: 'map', color: '#ffffff', intensity: on ? .42 : .3, position: [1.4, v3.light, on ? 38 : 60] }); } catch (e) { /* sin luz */ }
  try {
    if (map.setSky) map.setSky(on && v3.sky
      ? { 'sky-color': '#5d9cf5', 'horizon-color': '#dce9ff', 'fog-color': '#f3f6fb', 'sky-horizon-blend': .5, 'horizon-fog-blend': .55, 'fog-ground-blend': .45, 'atmosphere-blend': ['interpolate', ['linear'], ['zoom'], 0, 1, 12, 0] }
      : {});
  } catch (e) { /* sin cielo */ }
};

/* Elevación del terreno en metros (sin exageración) */
UBM.elevation = (map, lngLat) => {
  try {
    const t = map.getTerrain && map.getTerrain();
    const z = map.queryTerrainElevation && map.queryTerrainElevation(lngLat);
    return t && z != null ? z / (t.exaggeration || 1) : null;
  } catch (e) { return null; }
};

UBM.setHeat = (map, on) => {
  if (map.getLayer('ubm-heat')) map.setLayoutProperty('ubm-heat', 'visibility', on ? 'visible' : 'none');
};

UBM.setRoads = (map, on) => {
  for (const id of ['ubm-roads-casing', 'ubm-roads', 'ubm-roads-label']) map.getLayer(id) && map.setLayoutProperty(id, 'visibility', on ? 'visible' : 'none');
};

/* Escala gráfica: metros por píxel a una latitud y zoom */
UBM.metersPerPixel = (lat, zoom) => (156543.03392 * Math.cos((lat * Math.PI) / 180)) / 2 ** zoom;
