/* =========================================================
   UBIMAP — Afluencia estimada de personas
   Mapa de calor con los lugares que atraen gente según
   OpenStreetMap (mercados, paraderos, colegios, comercios…),
   cada uno con un peso según cuánta gente suele mover.
   Es una estimación, no un conteo real.
   ========================================================= */
const FF = { active: false, data: null, pts: new Map(), n: 0, t: null, warned: false };

/* Peso de cada lugar según cuánta gente suele mover (0 = no suma).
   Fuente: capa "poi" de OpenMapTiles (datos de OpenStreetMap), que ya usa el mapa. */
const FF_SUB = {
  marketplace: 10, mall: 9, station: 9, bus_station: 9, university: 8, supermarket: 7, department_store: 7,
  kindergarten: 4, clinic: 4, convenience: 3, stadium: 6, cinema: 5, theatre: 4, food_court: 5,
};
const FF_CLS = {
  railway: 9, bus: 4, school: 7, college: 7, hospital: 7, town_hall: 4, attraction: 3,
  shop: 2, grocery: 3, bakery: 3, butcher: 2, clothing_store: 2, alcohol_shop: 2, restaurant: 3, fast_food: 3,
  cafe: 3, bar: 2, beer: 2, ice_cream: 2, pharmacy: 3, bank: 3, place_of_worship: 3, library: 3, police: 2,
  post: 2, fuel: 2, doctors: 2, dentist: 2, hairdresser: 1, laundry: 1, lodging: 1, office: 1, cinema: 5, theatre: 4,
  park: 4, playground: 2, pitch: 2, sports_centre: 4, stadium: 6, swimming_pool: 2, music: 2, entertainment: 3,
};
const ffWeight = (p) => FF_SUB[p.subclass] ?? FF_CLS[p.class] ?? 0;

/* Capa invisible para que el mapa cargue los lugares (POI) de las teselas */
function ffEnsureSrc(map) {
  if (!map.getSource('ubm-omt') || map.getLayer('ubm-foot-src')) return;
  map.addLayer({ id: 'ubm-foot-src', type: 'circle', source: 'ubm-omt', 'source-layer': 'poi', minzoom: 13, paint: { 'circle-radius': 1, 'circle-opacity': 0 } });
}

/* Junta los lugares de las teselas cargadas (se acumulan al moverse por el mapa) */
function ffCollect(quiet) {
  const map = S.map;
  if (!FF.active) return;
  ffEnsureSrc(map);
  if (map.getZoom() < 13) {
    if (!FF.warned && !quiet) { toast('Acércate un poco al mapa (zoom 13 o más) para calcular la afluencia', 'info'); FF.warned = true; }
    return;
  }
  let feats = [];
  try { feats = map.querySourceFeatures('ubm-omt', { sourceLayer: 'poi' }); } catch (e) { /* */ }
  const before = FF.pts.size;
  for (const f of feats) {
    const w = ffWeight(f.properties || {});
    if (!w || f.geometry.type !== 'Point') continue;
    const c = f.geometry.coordinates, k = `${f.id ?? ''}|${c[0].toFixed(5)},${c[1].toFixed(5)}`;
    if (!FF.pts.has(k)) FF.pts.set(k, { type: 'Feature', geometry: { type: 'Point', coordinates: c }, properties: { w } });
  }
  if (FF.pts.size === before && FF.data) return;
  FF.data = { type: 'FeatureCollection', features: [...FF.pts.values()] };
  FF.n = FF.pts.size;
  ffApply(map);
  lgRender(true);
  if (!quiet && !before) toast(FF.n ? `Afluencia estimada con ${FF.n} lugares que atraen gente` : 'No hay lugares registrados en OpenStreetMap en esta vista', FF.n ? 'success' : 'info', 2800);
}

function ffApply(map) {
  if (!map) return;
  if (FF.active) ffEnsureSrc(map);
  if (!FF.data) return;
  if (map.getSource('ubm-foot')) map.getSource('ubm-foot').setData(FF.data);
  else {
    map.addSource('ubm-foot', { type: 'geojson', data: FF.data });
    const before = map.getStyle().layers.find((l) => l.id.startsWith('ubm-') && l.id !== 'ubm-foot')?.id;
    map.addLayer({
      id: 'ubm-foot', type: 'heatmap', source: 'ubm-foot',
      paint: {
        'heatmap-weight': ['/', ['get', 'w'], 10],
        'heatmap-intensity': ['interpolate', ['linear'], ['zoom'], 12, 1, 15, 1.6, 18, 2.4],
        'heatmap-radius': ['interpolate', ['linear'], ['zoom'], 12, 18, 14, 34, 15, 48, 17, 85, 19, 140],
        'heatmap-opacity': .8,
        'heatmap-color': ['interpolate', ['linear'], ['heatmap-density'], 0, 'rgba(22,163,74,0)', .12, 'rgba(34,197,94,.55)', .3, '#a3e635', .5, '#facc15', .7, '#f97316', .88, '#ef4444', 1, '#b91c1c'],
      },
    }, before);
  }
  map.setLayoutProperty('ubm-foot', 'visibility', FF.active ? 'visible' : 'none');
}

function ffBtn() {
  const b = $('#btnFoot');
  if (b) b.classList.toggle('on', FF.active);
}

function ffToggle() {
  FF.active = !FF.active;
  ffBtn();
  if (FF.active) {
    FF.warned = false;
    ffEnsureSrc(S.map);
    ffApply(S.map);
    ffCollect();
    if (!FF.data) S.map.once('idle', () => ffCollect()); // primera carga de teselas
  } else if (S.map.getLayer('ubm-foot')) S.map.setLayoutProperty('ubm-foot', 'visibility', 'none');
  lgRender(true);
}

function ffInit() {
  if (!S.map) return setTimeout(ffInit, 300);
  const b = $('#btnFoot');
  if (b) b.onclick = ffToggle;
  // Al moverse por el mapa se suman los lugares de las nuevas zonas
  S.map.on('idle', () => {
    if (!FF.active) return;
    clearTimeout(FF.t);
    FF.t = setTimeout(() => ffCollect(true), 200);
  });
}
document.addEventListener('DOMContentLoaded', () => setTimeout(ffInit, 500));
