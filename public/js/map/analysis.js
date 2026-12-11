/* =========================================================
   UBIMAP — Estudio de zona (vías, negocios y edificaciones)
   Fuente: OpenStreetMap vía Overpass API
   ========================================================= */
const UBMA = {};

UBMA.POI_GROUPS = [
  { id: 'bodegas', name: 'Bodegas / minimarkets', color: '#0891b2', cat: 'bodega', test: (t) => ['convenience', 'supermarket', 'kiosk', 'greengrocer', 'butcher', 'bakery'].includes(t.shop) },
  { id: 'mercados', name: 'Mercados / centros comerciales', color: '#ca8a04', cat: 'mercado', test: (t) => t.amenity === 'marketplace' || ['mall', 'department_store', 'wholesale'].includes(t.shop) },
  { id: 'comercio', name: 'Comercio y tiendas', color: '#2563eb', cat: 'negocio', test: (t) => !!t.shop },
  { id: 'comida', name: 'Restaurantes y comida', color: '#ea580c', cat: 'restaurante', test: (t) => ['restaurant', 'cafe', 'fast_food', 'bar', 'pub', 'food_court', 'ice_cream', 'biergarten'].includes(t.amenity) },
  { id: 'finanzas', name: 'Bancos y agentes', color: '#0f766e', cat: 'banco', test: (t) => ['bank', 'atm', 'bureau_de_change', 'money_transfer', 'payment_centre'].includes(t.amenity) },
  { id: 'educacion', name: 'Educación', color: '#7c3aed', cat: 'colegio', test: (t) => ['school', 'kindergarten', 'college', 'university', 'language_school', 'driving_school', 'library', 'training'].includes(t.amenity) },
  { id: 'salud', name: 'Salud', color: '#e11d48', cat: 'salud', test: (t) => ['hospital', 'clinic', 'doctors', 'dentist', 'pharmacy', 'veterinary'].includes(t.amenity) || !!t.healthcare },
  { id: 'seguridad', name: 'Seguridad', color: '#1e3a8a', cat: 'seguridad', test: (t) => ['police', 'fire_station'].includes(t.amenity) },
  { id: 'grifos', name: 'Grifos / estaciones', color: '#b45309', cat: 'grifo', test: (t) => t.amenity === 'fuel' },
  { id: 'transporte', name: 'Transporte', color: '#9333ea', cat: 'transporte', test: (t) => ['bus_station', 'taxi', 'car_rental', 'car_wash', 'ferry_terminal'].includes(t.amenity) },
  { id: 'hospedaje', name: 'Hospedaje', color: '#db2777', cat: 'negocio', test: (t) => ['hotel', 'hostel', 'guest_house', 'motel'].includes(t.tourism) },
  { id: 'oficinas', name: 'Oficinas y talleres', color: '#475569', cat: 'negocio', test: (t) => !!t.office || !!t.craft },
  { id: 'culto', name: 'Templos / iglesias', color: '#78716c', cat: 'otro', test: (t) => t.amenity === 'place_of_worship' },
  { id: 'otros', name: 'Otros servicios', color: '#94a3b8', cat: 'otro', test: () => true },
];
const IGNORE_AMENITY = new Set(['bench', 'waste_basket', 'parking_space', 'bicycle_parking', 'vending_machine', 'recycling', 'drinking_water',
  'toilets', 'shelter', 'waste_disposal', 'post_box', 'telephone', 'clock', 'fountain', 'parking_entrance', 'motorcycle_parking', 'parking',
  'grit_bin', 'hunting_stand', 'loading_dock', 'watering_place', 'water_point', 'bbq', 'charging_station']);

const HW_CLASS = {
  motorway: 'motorway', motorway_link: 'motorway', trunk: 'motorway', trunk_link: 'motorway',
  primary: 'primary', primary_link: 'primary', secondary: 'secondary', secondary_link: 'secondary',
  tertiary: 'tertiary', tertiary_link: 'tertiary',
  residential: 'minor', unclassified: 'minor', living_street: 'minor', road: 'minor',
  service: 'service', track: 'track',
  footway: 'path', path: 'path', pedestrian: 'path', cycleway: 'path', steps: 'path', bridleway: 'path', corridor: 'path',
};
const PAVED = new Set(['asphalt', 'concrete', 'paved', 'paving_stones', 'concrete:plates', 'concrete:lanes', 'sett', 'cobblestone', 'metal', 'wood']);
const UNPAVED = new Set(['unpaved', 'dirt', 'gravel', 'ground', 'sand', 'earth', 'compacted', 'fine_gravel', 'grass', 'mud', 'pebblestone', 'rock']);

function polyString(geom) {
  let poly = turf.feature(geom.type === 'MultiPolygon' ? { type: 'Polygon', coordinates: geom.coordinates[0] } : geom);
  let tol = 0.00002;
  while (poly.geometry.coordinates[0].length > 90 && tol < 0.01) {
    poly = turf.simplify(poly, { tolerance: tol, highQuality: true });
    tol *= 2;
  }
  return poly.geometry.coordinates[0].slice(0, -1).map(([x, y]) => `${y.toFixed(6)} ${x.toFixed(6)}`).join(' ');
}

UBMA.study = async (geom, onProgress = () => {}) => {
  const area = turf.area(geom);
  if (area > 30e6) throw new Error('El área es demasiado grande para el estudio (máx. 30 km²). Acércate o dibuja una zona más pequeña.');
  const ps = polyString(geom);
  const P = `(poly:"${ps}")`;
  const q = `[out:json][timeout:120];
way["highway"]${P};out tags geom;
(node["shop"]${P};way["shop"]${P};node["amenity"]${P};way["amenity"]${P};node["office"]${P};node["craft"]${P};node["healthcare"]${P};node["tourism"~"hotel|hostel|guest_house|motel"]${P};);out center tags;
way["building"]${P};out count;`;
  onProgress('Consultando OpenStreetMap…');
  const servers = ['https://maps.mail.ru/osm/tools/overpass/api/interpreter', 'https://overpass-api.de/api/interpreter', 'https://overpass.kumi.systems/api/interpreter'];
  let json, lastErr;
  for (const url of servers) {
    try {
      const r = await fetch(url, { method: 'POST', body: 'data=' + encodeURIComponent(q), headers: { 'Content-Type': 'application/x-www-form-urlencoded' } });
      if (!r.ok) throw new Error(`Overpass respondió ${r.status}`);
      json = await r.json();
      break;
    } catch (e) { lastErr = e; }
  }
  if (!json) throw new Error('No se pudo consultar el servicio de datos (' + (lastErr?.message || 'sin conexión') + '). Intenta de nuevo en unos segundos.');
  onProgress('Procesando resultados…');

  const poly = turf.feature(geom);
  const roads = { byClass: {}, total_m: 0, surface: { paved: 0, unpaved: 0, unknown: 0 }, named: {}, ways: 0, oneway_m: 0, lit_m: 0 };
  const pois = { byGroup: {}, total: 0, items: [] };
  let buildings = 0;

  for (const el of json.elements) {
    if (el.type === 'count') { buildings = Number(el.tags?.ways || el.tags?.total || 0); continue; }
    const t = el.tags || {};
    if (el.type === 'way' && t.highway && el.geometry) {
      const cls = HW_CLASS[t.highway];
      if (!cls) continue;
      let len = 0;
      for (let i = 1; i < el.geometry.length; i++) {
        const a = [el.geometry[i - 1].lon, el.geometry[i - 1].lat], b = [el.geometry[i].lon, el.geometry[i].lat];
        const mid = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
        if (turf.booleanPointInPolygon(mid, poly)) len += turf.distance(a, b, { units: 'meters' });
      }
      if (!len) continue;
      roads.ways++;
      roads.byClass[cls] = (roads.byClass[cls] || 0) + len;
      roads.total_m += len;
      if (cls !== 'path') {
        const s = t.surface;
        roads.surface[PAVED.has(s) ? 'paved' : UNPAVED.has(s) || cls === 'track' ? 'unpaved' : 'unknown'] += len;
        if (t.oneway === 'yes') roads.oneway_m += len;
        if (t.lit === 'yes') roads.lit_m += len;
      }
      if (t.name && ['motorway', 'primary', 'secondary', 'tertiary'].includes(cls)) {
        const k = t.name;
        roads.named[k] = roads.named[k] || { name: k, cls, m: 0 };
        roads.named[k].m += len;
      }
      continue;
    }
    if (t.amenity && IGNORE_AMENITY.has(t.amenity) && !t.shop) continue;
    if (!(t.shop || t.amenity || t.office || t.craft || t.tourism || t.healthcare)) continue;
    const lng = el.lon ?? el.center?.lon, lat = el.lat ?? el.center?.lat;
    if (lng == null) continue;
    const g = UBMA.POI_GROUPS.find((x) => x.test(t));
    pois.byGroup[g.id] = (pois.byGroup[g.id] || 0) + 1;
    pois.total++;
    pois.items.push({
      osm: `${el.type}/${el.id}`, lng, lat, group: g.id, cat: g.cat,
      name: t.name || t.brand || (t.shop ? (t.shop === 'yes' ? 'Tienda' : `Tienda (${t.shop})`) : [t.amenity, t.office, t.craft, t.tourism].find((v) => v && v !== 'yes') || 'Establecimiento'),
      rubro: [t.shop, t.amenity, t.office, t.craft, t.tourism, t.healthcare].find((v) => v && v !== 'yes') || '',
      direccion: [t['addr:street'], t['addr:housenumber']].filter(Boolean).join(' '),
      contacto: t.phone || t['contact:phone'] || '',
      horario: t.opening_hours || '',
    });
  }
  roads.named = Object.values(roads.named).sort((a, b) => b.m - a.m).slice(0, 10);
  const km2 = area / 1e6;
  return {
    fecha: new Date().toISOString(),
    area_m2: area,
    roads,
    pois,
    buildings,
    densidad_negocios_km2: km2 ? pois.total / km2 : 0,
    densidad_edif_ha: area ? buildings / (area / 1e4) : 0,
    vias_km_km2: km2 ? roads.total_m / 1000 / km2 : 0,
  };
};

/* Resumen sin la lista de establecimientos (para guardar en la zona) */
UBMA.compact = (r) => ({ ...r, pois: { byGroup: r.pois.byGroup, total: r.pois.total } });

const nf = (n, d = 1) => Number(n || 0).toLocaleString('es-PE', { maximumFractionDigits: d });

UBMA.render = (r) => {
  const rc = UBM.ROAD_CLASSES.filter((c) => r.roads.byClass[c.id]);
  const maxR = Math.max(1, ...rc.map((c) => r.roads.byClass[c.id]));
  const groups = UBMA.POI_GROUPS.filter((g) => r.pois.byGroup[g.id]).sort((a, b) => r.pois.byGroup[b.id] - r.pois.byGroup[a.id]);
  const maxP = Math.max(1, ...groups.map((g) => r.pois.byGroup[g.id]));
  const s = r.roads.surface, sT = s.paved + s.unpaved + s.unknown || 1;
  const clsName = (id) => UBM.ROAD_CLASSES.find((c) => c.id === id)?.name || id;
  const clsColor = (id) => UBM.ROAD_CLASSES.find((c) => c.id === id)?.color || '#94a3b8';
  return `
    <div class="stat-grid" style="margin-bottom:12px">
      <div class="stat"><b>${fmtArea(r.area_m2)}</b><span>Área analizada</span></div>
      <div class="stat"><b>${nf(r.roads.total_m / 1000, 2)} km</b><span>Red vial</span></div>
      <div class="stat"><b>${nf(r.pois.total, 0)}</b><span>Negocios y servicios</span></div>
      <div class="stat"><b>${nf(r.buildings, 0)}</b><span>Edificaciones</span></div>
      <div class="stat"><b>${nf(r.densidad_negocios_km2, 0)}</b><span>Negocios / km²</span></div>
      <div class="stat"><b>${nf(r.vias_km_km2, 1)}</b><span>km de vía / km²</span></div>
    </div>
    <h4 style="margin:14px 0 8px">Vías por tipo</h4>
    <div class="bars">${rc.map((c) => `
      <div class="bar"><div class="lb"><span><i class="dot" style="color:${c.color}"></i>${c.name}</span><span>${fmtDist(r.roads.byClass[c.id])}</span></div>
      <div class="track"><div class="fill" style="width:${(r.roads.byClass[c.id] / maxR) * 100}%;background:${c.color}"></div></div></div>`).join('') || '<p class="subtle">Sin vías registradas en el área.</p>'}
    </div>
    <h4 style="margin:14px 0 8px">Estado de las pistas</h4>
    <div class="track" style="display:flex;height:10px;border-radius:99px;overflow:hidden;background:#e2e8f0;gap:1px">
      <div style="width:${(s.paved / sT) * 100}%;background:#334155"></div><div style="width:${(s.unpaved / sT) * 100}%;background:#d97706"></div><div style="width:${(s.unknown / sT) * 100}%;background:#cbd5e1"></div>
    </div>
    <div style="display:flex;gap:12px;font-size:11.5px;margin-top:7px;color:var(--text-2);flex-wrap:wrap">
      <span style="display:inline-flex;align-items:center;gap:5px"><i class="dot" style="color:#334155"></i> Asfaltado <b>${fmtDist(s.paved)}</b></span>
      <span style="display:inline-flex;align-items:center;gap:5px"><i class="dot" style="color:#d97706"></i> Sin asfaltar <b>${fmtDist(s.unpaved)}</b></span>
      <span style="display:inline-flex;align-items:center;gap:5px"><i class="dot" style="color:#94a3b8"></i> Sin dato <b>${fmtDist(s.unknown)}</b></span>
    </div>
    ${r.roads.oneway_m ? `<div class="subtle" style="font-size:11.5px;margin-top:6px">Vías de un solo sentido: ${fmtDist(r.roads.oneway_m)} · Con alumbrado registrado: ${fmtDist(r.roads.lit_m)}</div>` : ''}
    ${r.roads.named?.length ? `<h4 style="margin:14px 0 8px">Avenidas y vías principales</h4>
      <div>${r.roads.named.map((n) => `<div class="act"><i class="dot" style="color:${clsColor(n.cls)};margin-top:5px"></i><div style="flex:1"><b>${esc(n.name)}</b><div class="subtle" style="font-size:11.5px">${clsName(n.cls)}</div></div><span class="when">${fmtDist(n.m)}</span></div>`).join('')}</div>` : ''}
    <h4 style="margin:14px 0 8px">Negocios y servicios</h4>
    <div class="bars">${groups.map((g) => `
      <div class="bar"><div class="lb"><span><i class="dot" style="color:${g.color}"></i>${g.name}</span><span>${r.pois.byGroup[g.id]}</span></div>
      <div class="track"><div class="fill" style="width:${(r.pois.byGroup[g.id] / maxP) * 100}%;background:${g.color}"></div></div></div>`).join('') || '<p class="subtle">No se encontraron establecimientos registrados.</p>'}
    </div>
    <p class="subtle" style="font-size:11px;margin:10px 0 0">Fuente: OpenStreetMap (${new Date(r.fecha).toLocaleString('es-PE')}). Los datos pueden estar incompletos; valida en campo.</p>`;
};
