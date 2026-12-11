/* =========================================================
   UBIMAP — Unión automática de rutas
   · Al trazar una ruta, cada clic cerca de otra ruta se "pega" a ella
     (a su vértice o a la línea), con un indicador mientras mueves el mouse.
   · Al guardar (crear o editar forma), los vértices cercanos se ajustan,
     se agregan puntos de unión donde la ruta cruza a otra, y ese mismo
     punto se inserta en la otra ruta: ambas quedan unidas en un nodo común.
   · Los nodos compartidos se marcan en el mapa (círculo blanco).
   ========================================================= */
const RS = { tolPx: 14, hover: null };

function rsTolM() {
  const m = S.map, c = m.getCenter(), p = m.project(c), q = m.unproject([p.x + RS.tolPx, p.y]);
  return Math.min(35, Math.max(1.5, rdMeters([c.lng, c.lat], [q.lng, q.lat])));
}
const rsLines = (g) => g.type === 'LineString' ? [g.coordinates] : g.type === 'MultiLineString' ? g.coordinates : [];
function rsRoutes(exclude) {
  const hidden = new Set(S.hiddenKinds || []);
  return S.features.filter((f) => f.kind === 'route' && f.id !== exclude && f.visible !== false && !hidden.has('route') && /LineString/.test(f.geometry?.type));
}
/* Proyección de p sobre el tramo a-b (metros, plano local) */
function rsProj(p, a, b) {
  const k = Math.cos(p[1] * Math.PI / 180), X = (q) => [(q[0] - p[0]) * 111320 * k, (q[1] - p[1]) * 110540];
  const A = X(a), B = X(b), dx = B[0] - A[0], dy = B[1] - A[1], L = dx * dx + dy * dy;
  const t = L ? Math.max(0, Math.min(1, -(A[0] * dx + A[1] * dy) / L)) : 0;
  return { t, d: Math.hypot(A[0] + t * dx, A[1] + t * dy), pt: [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t] };
}
/* Punto de otra ruta más cercano a p (prefiere un vértice existente) */
function rsNearest(p, routes, tol) {
  let best = null;
  for (const f of routes) rsLines(f.geometry).forEach((c) => {
    for (let i = 0; i < c.length - 1; i++) {
      const r = rsProj(p, c[i], c[i + 1]);
      if (r.d < (best ? best.d : tol)) best = { f, c, i, ...r };
    }
  });
  if (!best) return null;
  for (const v of [best.c[best.i], best.c[best.i + 1]]) {
    if (rdMeters(p, v) <= tol) { best.pt = v; best.vertex = true; break; }
  }
  return best;
}
/* Inserta pt en una lista de coordenadas, en el tramo donde cae (si no existe ya) */
function rsInsert(c, pt) {
  let bi = -1, bd = Infinity;
  for (let i = 0; i < c.length - 1; i++) { const r = rsProj(pt, c[i], c[i + 1]); if (r.d < bd) { bd = r.d; bi = i; } }
  if (bi < 0 || bd > 1.5) return false;
  if (rdMeters(pt, c[bi]) < .3 || rdMeters(pt, c[bi + 1]) < .3) return false;
  c.splice(bi + 1, 0, pt);
  return true;
}

/* Ajusta una geometría de ruta a las demás. Devuelve { geom, links: [{ f, pt }], n } */
function rsSnapGeometry(geom, selfId) {
  if (geom?.type !== 'LineString') return { geom, links: [], n: 0 };
  const routes = rsRoutes(selfId);
  if (!routes.length) return { geom, links: [], n: 0 };
  const tol = rsTolM();
  const c = geom.coordinates.map((p) => [...p]);
  const links = [];
  let n = 0;
  // 1) Vértices cercanos a otra ruta → se pegan a ella
  for (let i = 0; i < c.length; i++) {
    const r = rsNearest(c[i], routes, tol);
    if (!r) continue;
    if (rdMeters(c[i], r.pt) > .05) n++;
    c[i] = [...r.pt];
    if (!r.vertex) links.push({ f: r.f, pt: c[i] });
  }
  // 2) Cruces con otras rutas → nodo de unión en ambas
  const line = { type: 'Feature', geometry: { type: 'LineString', coordinates: c } };
  for (const f of routes) {
    let hits = [];
    try { hits = turf.lineIntersect(line, { type: 'Feature', geometry: f.geometry }).features; } catch { /* geometría rara */ }
    for (const h of hits) {
      const pt = h.geometry.coordinates;
      if (rsInsert(c, pt)) n++;
      links.push({ f, pt });
    }
  }
  // quita vértices duplicados consecutivos
  const out = c.filter((p, i) => i === 0 || rdMeters(p, c[i - 1]) > .05);
  return { geom: { type: 'LineString', coordinates: out.length > 1 ? out : c }, links, n };
}
/* Inserta los nodos de unión en las otras rutas y las guarda */
async function rsApplyLinks(links) {
  const by = new Map();
  for (const l of links) (by.get(l.f.id) || by.set(l.f.id, []).get(l.f.id)).push(l.pt);
  let touched = 0;
  for (const [id, pts] of by) {
    const f = S.features.find((x) => x.id === id);
    if (!f) continue;
    const g = JSON.parse(JSON.stringify(f.geometry));
    let changed = false;
    for (const pt of pts) for (const c of rsLines(g)) if (rsInsert(c, pt)) { changed = true; break; }
    if (!changed) continue;
    touched++;
    await updateFeature(f, { geometry: g, properties: { ...f.properties, length_m: Math.round(UBM.metrics({ geometry: g }).length) } }, true);
  }
  return touched;
}
/* Mensaje tras unir */
function rsToast(res) {
  const names = [...new Set(res.links.map((l) => l.f.name))];
  if (!names.length) return;
  toast(`Ruta unida a: ${names.slice(0, 3).join(', ')}${names.length > 3 ? ` y ${names.length - 3} más` : ''}`, 'success', 3500);
}

/* ---------------- Ajuste en vivo al trazar ---------------- */
function rsSnapEvent(e) {
  if (!S.map) return null;
  const r = rsNearest([e.lngLat.lng, e.lngLat.lat], rsRoutes(S.editing?.id), rsTolM());
  if (r) { e.lngLat = { lng: r.pt[0], lat: r.pt[1] }; e.point = S.map.project(r.pt); }
  return r;
}
function rsLineMode() {
  const base = MapboxDraw.modes.draw_line_string;
  return {
    ...base,
    onClick(state, e) { if (S.tool === 'route' || S.tool === 'measure_line') rsSnapEvent(e); return base.onClick.call(this, state, e); },
    onTap(state, e) { if (S.tool === 'route') rsSnapEvent(e); return base.onTap ? base.onTap.call(this, state, e) : base.onClick.call(this, state, e); },
    onMouseMove(state, e) {
      const r = S.tool === 'route' || S.tool === 'measure_line' ? rsSnapEvent(e) : null;
      rsHover(r);
      return base.onMouseMove.call(this, state, e);
    },
    onStop(state) { rsHover(null); return base.onStop.call(this, state); },
  };
}
function rsHover(r) {
  const src = S.map?.getSource('ubm-snap'); if (!src) return;
  const key = r ? r.pt.join(',') : '';
  if (key === RS.hover) return;
  RS.hover = key;
  src.setData({ type: 'FeatureCollection', features: r ? [{ type: 'Feature', properties: { name: r.f.name, v: r.vertex ? 1 : 0 }, geometry: { type: 'Point', coordinates: r.pt } }] : [] });
}
function rsAddLayers(map) {
  if (map.getSource('ubm-snap')) return;
  map.addSource('ubm-snap', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
  map.addLayer({ id: 'ubm-snap', type: 'circle', source: 'ubm-snap', paint: { 'circle-radius': 9, 'circle-color': 'rgba(249,115,22,.25)', 'circle-stroke-color': '#f97316', 'circle-stroke-width': 2.5 } });
  map.addLayer({ id: 'ubm-snap-lbl', type: 'symbol', source: 'ubm-snap', layout: { 'text-field': ['concat', 'Unir a ', ['get', 'name']], 'text-font': ['Noto Sans Bold'], 'text-size': 11, 'text-offset': [0, -1.6], 'text-allow-overlap': true },
    paint: { 'text-color': '#c2410c', 'text-halo-color': '#fff', 'text-halo-width': 2 } });
}

/* Nodos compartidos entre rutas (para marcarlos en el mapa) */
UBM.routeJunctions = (shapes) => {
  const seen = new Map();
  for (const f of shapes?.features || []) {
    if (f.properties.kind !== 'route') continue;
    for (const c of rsLines(f.geometry)) for (const p of c) {
      const k = `${p[0].toFixed(6)},${p[1].toFixed(6)}`;
      const s = seen.get(k) || seen.set(k, { p, ids: new Set() }).get(k);
      s.ids.add(f.properties.id);
    }
  }
  return [...seen.values()].filter((s) => s.ids.size > 1).map((s) => ({ type: 'Feature', properties: { jn: s.ids.size }, geometry: { type: 'Point', coordinates: s.p } }));
};
