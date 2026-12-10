/* =========================================================
   UBIMAP — Capas de entorno y clima en tiempo real
   NASA GIBS (GOES, VIIRS, IMERG, luces nocturnas), RainViewer (radar),
   USGS (sismos) y Open-Meteo (clima y calidad del aire). Sin claves.
   ========================================================= */
const GIBS = 'https://gibs.earthdata.nasa.gov/wmts/epsg3857/best';
const ymd = (d) => d.toISOString().slice(0, 10);
const ENV = { on: JSON.parse(localStorage.getItem('ubm-ov') || '{}'), op: JSON.parse(localStorage.getItem('ubm-ov-op') || '{}'), radar: null, quakes: null, wx: null, wxAt: null, timer: null };

const OVERLAYS = [
  { id: 'goes', group: 'Clima en vivo', icon: 'cloud-sun', name: 'Nubes en vivo', desc: 'Satélite GOES-16 (NASA/NOAA), se actualiza cada 10 min', op: .8, maxzoom: 7,
    tiles: () => [`${GIBS}/GOES-East_ABI_GeoColor/default/default/GoogleMapsCompatible_Level7/{z}/{y}/{x}.png?t=${Math.floor(Date.now() / 6e5)}`] },
  { id: 'radar', group: 'Clima en vivo', icon: 'cloud-rain', name: 'Radar de lluvia', desc: 'RainViewer, últimos 10 min (cobertura según país)', op: .75, maxzoom: 7,
    tiles: async () => {
      const j = await (await fetch('https://api.rainviewer.com/public/weather-maps.json')).json();
      const last = j.radar.past[j.radar.past.length - 1];
      ENV.radar = last.time;
      return [`${j.host}${last.path}/256/{z}/{x}/{y}/4/1_1.png`];
    }, info: () => ENV.radar ? `Imagen de las ${new Date(ENV.radar * 1000).toLocaleTimeString('es-PE', { hour: '2-digit', minute: '2-digit' })}` : '' },
  { id: 'imerg', group: 'Clima en vivo', icon: 'droplets', name: 'Lluvia del último día', desc: 'NASA IMERG, intensidad de precipitación', op: .7, maxzoom: 6,
    tiles: () => [`${GIBS}/IMERG_Precipitation_Rate/default/default/GoogleMapsCompatible_Level6/{z}/{y}/{x}.png`] },
  { id: 'viirs', group: 'NASA', icon: 'satellite', name: 'Satélite NASA de ayer', desc: 'VIIRS color real (resolución regional, ~375 m)', op: 1, maxzoom: 9,
    tiles: () => [`${GIBS}/VIIRS_NOAA20_CorrectedReflectance_TrueColor/default/${ymd(new Date(Date.now() - 864e5))}/GoogleMapsCompatible_Level9/{z}/{y}/{x}.jpg`] },
  { id: 'lights', group: 'NASA', icon: 'lightbulb', name: 'Luces nocturnas', desc: 'NASA Black Marble: dónde hay más actividad urbana y comercial', op: .85, maxzoom: 8,
    tiles: () => [`${GIBS}/VIIRS_Black_Marble/default/2016-01-01/GoogleMapsCompatible_Level8/{z}/{y}/{x}.png`] },
  { id: 'quakes', group: 'Riesgos', icon: 'activity', name: 'Sismos de los últimos 7 días', desc: 'USGS, magnitud 2.5 o más (clic para ver detalle)', op: 1, geojson: true },
];

function envBefore(map) { return map.getStyle().layers.find((l) => l.id.startsWith('ubm-'))?.id; }
async function envAddLayer(map, o) {
  const id = `ubm-ov-${o.id}`;
  if (map.getLayer(id)) return;
  const op = ENV.op[o.id] ?? o.op;
  if (o.geojson) {
    if (!ENV.quakes) {
      ENV.quakes = await (await fetch('https://earthquake.usgs.gov/earthquakes/feed/v1.0/summary/2.5_week.geojson')).json();
      for (const q of ENV.quakes.features) { q.properties.depth = q.geometry.coordinates[2] ?? 0; q.geometry.coordinates = q.geometry.coordinates.slice(0, 2); }
    }
    if (map.getLayer(id) || !ENV.on[o.id]) return;
    map.addSource(id, { type: 'geojson', data: ENV.quakes });
    map.addLayer({ id, type: 'circle', source: id, paint: {
      'circle-radius': ['interpolate', ['linear'], ['get', 'mag'], 2.5, 5, 5, 12, 7, 26],
      'circle-color': ['interpolate', ['linear'], ['get', 'depth'], 0, '#ef4444', 70, '#f97316', 300, '#eab308', 600, '#22c55e'],
      'circle-opacity': .55 * op, 'circle-stroke-color': '#7f1d1d', 'circle-stroke-width': 1.2,
    } });
    map.addLayer({ id: `${id}-lbl`, type: 'symbol', source: id, layout: { 'text-field': ['number-format', ['get', 'mag'], { 'max-fraction-digits': 1 }], 'text-font': ['Noto Sans Bold'], 'text-size': 11 }, paint: { 'text-color': '#fff', 'text-halo-color': '#7f1d1d', 'text-halo-width': 1.4 } });
    return;
  }
  let tiles;
  try { tiles = await o.tiles(); } catch { toast(`No se pudo cargar “${o.name}”`, 'error'); return; }
  if (map.getLayer(id) || !ENV.on[o.id]) return;
  map.addSource(id, { type: 'raster', tiles, tileSize: 256, maxzoom: o.maxzoom, attribution: o.group === 'NASA' || o.id === 'goes' || o.id === 'imerg' ? 'NASA GIBS' : 'RainViewer' });
  map.addLayer({ id, type: 'raster', source: id, paint: { 'raster-opacity': op, 'raster-fade-duration': 0 } }, envBefore(map));
}
function envRemoveLayer(map, o) {
  const id = `ubm-ov-${o.id}`;
  for (const l of [`${id}-lbl`, id]) if (map.getLayer(l)) map.removeLayer(l);
  if (map.getSource(id)) map.removeSource(id);
}
/* Se llama al cargar cada estilo (los mapas base borran las capas propias) */
function envApply(map) {
  for (const o of OVERLAYS) if (ENV.on[o.id]) envAddLayer(map, o);
}
function envToggle(id, on) {
  const o = OVERLAYS.find((x) => x.id === id);
  ENV.on[id] = on; localStorage.setItem('ubm-ov', JSON.stringify(ENV.on));
  if (on) {
    envAddLayer(S.map, o).then(() => envRenderLayers());
    if (o.maxzoom && S.map.getZoom() > o.maxzoom + 4) toast(`“${o.name}” es una capa regional: aleja el mapa para verla mejor.`, 'info', 4500);
  } else envRemoveLayer(S.map, o);
  $('#btnLayers').classList.toggle('on', OVERLAYS.some((x) => ENV.on[x.id]));
  envRenderLayers();
}
function envSetOpacity(id, v) {
  ENV.op[id] = v; localStorage.setItem('ubm-ov-op', JSON.stringify(ENV.op));
  const l = `ubm-ov-${id}`;
  if (!S.map.getLayer(l)) return;
  if (id === 'quakes') S.map.setPaintProperty(l, 'circle-opacity', .55 * v);
  else S.map.setPaintProperty(l, 'raster-opacity', v);
}
/* Refresca las capas en vivo cada 10 minutos */
function envRefreshLive() {
  for (const id of ['goes', 'radar']) if (ENV.on[id]) { envRemoveLayer(S.map, OVERLAYS.find((x) => x.id === id)); envAddLayer(S.map, OVERLAYS.find((x) => x.id === id)); }
  if (ENV.on.quakes) { ENV.quakes = null; const o = OVERLAYS.find((x) => x.id === 'quakes'); envRemoveLayer(S.map, o); envAddLayer(S.map, o); }
  envWeather(true).catch(() => {});
}

/* ---------------- Panel de capas ---------------- */
function envPop(id, html) {
  document.querySelectorAll('.env-pop').forEach((p) => { if (p.id !== id) p.remove(); });
  let el = $(`#${id}`);
  if (el) { el.remove(); return null; }
  el = document.createElement('div');
  el.id = id; el.className = 'env-pop';
  el.innerHTML = html;
  document.querySelector('.map-wrap').appendChild(el);
  return el;
}
function envRenderLayers() {
  const el = $('#envLayers'); if (!el) return;
  const groups = [...new Set(OVERLAYS.map((o) => o.group))];
  el.querySelector('.env-body').innerHTML = groups.map((g) => `
    <div class="env-grp">${g}</div>
    ${OVERLAYS.filter((o) => o.group === g).map((o) => `
      <div class="env-ov ${ENV.on[o.id] ? 'on' : ''}">
        <label class="env-row"><i data-lucide="${o.icon}"></i><div><b>${o.name}</b><span>${o.desc}${ENV.on[o.id] && o.info ? ` · ${o.info()}` : ''}</span></div>
          <input type="checkbox" class="switch" data-ov="${o.id}" ${ENV.on[o.id] ? 'checked' : ''}></label>
        ${ENV.on[o.id] ? `<label class="env-op">Opacidad <input type="range" min="0.1" max="1" step="0.05" value="${ENV.op[o.id] ?? o.op}" data-op="${o.id}"></label>` : ''}
      </div>`).join('')}`).join('') + '<p class="env-foot">Las capas satelitales y de clima son regionales: se ven mejor con el mapa alejado (zoom 5–10). Se actualizan solas cada 10 min.</p>';
  icons(el);
  el.querySelectorAll('[data-ov]').forEach((c) => c.onchange = () => envToggle(c.dataset.ov, c.checked));
  el.querySelectorAll('[data-op]').forEach((r) => r.oninput = () => envSetOpacity(r.dataset.op, +r.value));
}
function envLayersPanel() {
  const el = envPop('envLayers', '<div class="env-head"><i data-lucide="layers"></i><b>Capas de entorno</b><button class="v3-ic" data-x><i data-lucide="x"></i></button></div><div class="env-body"></div>');
  if (!el) return;
  el.querySelector('[data-x]').onclick = () => el.remove();
  envRenderLayers();
}

/* ---------------- Clima (Open-Meteo) ---------------- */
const WMO = {
  0: ['Despejado', 'sun'], 1: ['Mayormente despejado', 'sun'], 2: ['Parcialmente nublado', 'cloud-sun'], 3: ['Nublado', 'cloud'],
  45: ['Neblina', 'cloud-fog'], 48: ['Neblina con escarcha', 'cloud-fog'], 51: ['Garúa ligera', 'cloud-drizzle'], 53: ['Garúa', 'cloud-drizzle'], 55: ['Garúa intensa', 'cloud-drizzle'],
  56: ['Garúa helada', 'cloud-drizzle'], 57: ['Garúa helada', 'cloud-drizzle'], 61: ['Lluvia ligera', 'cloud-rain'], 63: ['Lluvia', 'cloud-rain'], 65: ['Lluvia fuerte', 'cloud-rain'],
  66: ['Lluvia helada', 'cloud-rain'], 67: ['Lluvia helada', 'cloud-rain'], 71: ['Nevada ligera', 'cloud-snow'], 73: ['Nevada', 'cloud-snow'], 75: ['Nevada fuerte', 'cloud-snow'], 77: ['Granizo fino', 'cloud-hail'],
  80: ['Chubascos', 'cloud-rain'], 81: ['Chubascos', 'cloud-rain'], 82: ['Chubascos fuertes', 'cloud-rain'], 85: ['Chubascos de nieve', 'cloud-snow'], 86: ['Chubascos de nieve', 'cloud-snow'],
  95: ['Tormenta', 'cloud-lightning'], 96: ['Tormenta con granizo', 'cloud-lightning'], 99: ['Tormenta con granizo', 'cloud-lightning'],
};
const wmo = (c, day = 1) => { const w = WMO[c] || ['—', 'cloud']; return [w[0], !day && w[1] === 'sun' ? 'moon' : !day && w[1] === 'cloud-sun' ? 'cloud-moon' : w[1]]; };
const AQI = (v) => v == null ? ['—', '#94a3b8'] : v <= 50 ? ['Buena', '#16a34a'] : v <= 100 ? ['Moderada', '#ca8a04'] : v <= 150 ? ['Dañina para sensibles', '#ea580c'] : v <= 200 ? ['Dañina', '#dc2626'] : ['Muy dañina', '#7c3aed'];
const dirTxt = (d) => ['N', 'NE', 'E', 'SE', 'S', 'SO', 'O', 'NO'][Math.round(d / 45) % 8];
const hhmm = (s) => s.slice(11, 16);

async function envWeather(force) {
  const c = S.map.getCenter();
  if (!force && ENV.wx && ENV.wxAt && svm(ENV.wxAt, [c.lng, c.lat]) < 3000 && Date.now() - ENV.wx.t < 9e5) return ENV.wx;
  const q = `latitude=${c.lat.toFixed(4)}&longitude=${c.lng.toFixed(4)}`;
  const [f, a] = await Promise.all([
    fetch(`https://api.open-meteo.com/v1/forecast?${q}&current=temperature_2m,apparent_temperature,relative_humidity_2m,precipitation,weather_code,cloud_cover,wind_speed_10m,wind_direction_10m,wind_gusts_10m,uv_index,is_day&hourly=temperature_2m,precipitation_probability,weather_code,is_day&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max,sunrise,sunset,uv_index_max&timezone=auto&forecast_days=4`).then((r) => r.json()),
    fetch(`https://air-quality-api.open-meteo.com/v1/air-quality?${q}&current=us_aqi,pm2_5,pm10`).then((r) => r.json()).catch(() => null),
  ]);
  ENV.wx = { f, a, t: Date.now() }; ENV.wxAt = [c.lng, c.lat];
  envWxChip();
  if ($('#envWx')) envRenderWx();
  return ENV.wx;
}
function envWxChip() {
  const b = $('#btnWx'); if (!b || !ENV.wx) return;
  const cur = ENV.wx.f.current;
  const [txt, ic] = wmo(cur.weather_code, cur.is_day);
  b.innerHTML = `<i data-lucide="${ic}"></i> ${Math.round(cur.temperature_2m)}°`;
  b.title = `Clima ahora: ${txt}, ${Math.round(cur.temperature_2m)} °C (clic para ver el pronóstico)`;
  icons(b);
}
function envTips(f, a) {
  const cur = f.current, d = f.daily, tips = [];
  const nowIdx = f.hourly.time.findIndex((t) => t >= cur.time.slice(0, 13));
  const next8 = f.hourly.precipitation_probability.slice(Math.max(0, nowIdx), nowIdx + 8);
  const pmax = Math.max(0, ...next8);
  if (pmax >= 60) tips.push(['umbrella', `Probabilidad de lluvia de ${pmax}% en las próximas horas: lleva paraguas y protege equipos.`, 'warn']);
  else if (pmax >= 30) tips.push(['cloud-drizzle', `Posible garúa o lluvia (${pmax}%).`, '']);
  if ((d.uv_index_max[0] ?? 0) >= 8) tips.push(['sun', `Índice UV muy alto (${Math.round(d.uv_index_max[0])}): usa bloqueador, gorra y agua.`, 'warn']);
  if (cur.wind_gusts_10m >= 40) tips.push(['wind', `Ráfagas de ${Math.round(cur.wind_gusts_10m)} km/h: cuidado con drones y toldos.`, 'warn']);
  if (a?.current?.us_aqi > 100) tips.push(['factory', `Calidad del aire ${AQI(a.current.us_aqi)[0].toLowerCase()}: considera mascarilla.`, 'warn']);
  if (cur.temperature_2m >= 30) tips.push(['thermometer-sun', 'Calor intenso: programa el recorrido temprano o al final de la tarde.', 'warn']);
  const sunset = d.sunset[0] ? hhmm(d.sunset[0]) : null;
  if (sunset) tips.push(['sunset', `Luz natural hasta las ${sunset}. Planifica el recorrido de campo antes de esa hora.`, '']);
  if (!tips.some((t) => t[2] === 'warn')) tips.unshift(['circle-check', 'Buenas condiciones para trabajo de campo.', 'ok']);
  return tips;
}
function envRenderWx() {
  const el = $('#envWx'); if (!el) return;
  const body = el.querySelector('.env-body');
  if (!ENV.wx) { body.innerHTML = '<div class="sv-empty"><span class="spinner"></span> Consultando el clima…</div>'; return; }
  const { f, a } = ENV.wx, cur = f.current, d = f.daily;
  const [txt, ic] = wmo(cur.weather_code, cur.is_day);
  const aq = AQI(a?.current?.us_aqi);
  const i0 = Math.max(0, f.hourly.time.findIndex((t) => t >= cur.time.slice(0, 13)));
  const hours = f.hourly.time.slice(i0, i0 + 12).map((t, k) => ({ t, temp: f.hourly.temperature_2m[i0 + k], p: f.hourly.precipitation_probability[i0 + k], c: f.hourly.weather_code[i0 + k], day: f.hourly.is_day[i0 + k] }));
  const days = d.time.map((t, k) => ({ t, max: d.temperature_2m_max[k], min: d.temperature_2m_min[k], p: d.precipitation_probability_max[k], c: d.weather_code[k] }));
  const dname = (t, k) => k === 0 ? 'Hoy' : k === 1 ? 'Mañana' : new Date(`${t}T12:00`).toLocaleDateString('es-PE', { weekday: 'long' });
  body.innerHTML = `
    <div class="wx-now">
      <i data-lucide="${ic}" class="wx-ic"></i>
      <div><b class="wx-t">${Math.round(cur.temperature_2m)}°</b><span>${txt}<br>Sensación ${Math.round(cur.apparent_temperature)}° · Máx ${Math.round(d.temperature_2m_max[0])}° Mín ${Math.round(d.temperature_2m_min[0])}°</span></div>
    </div>
    <div class="wx-grid">
      <div><i data-lucide="droplet"></i><span>Humedad</span><b>${cur.relative_humidity_2m}%</b></div>
      <div><i data-lucide="wind"></i><span>Viento ${dirTxt(cur.wind_direction_10m)}</span><b>${Math.round(cur.wind_speed_10m)} km/h</b></div>
      <div><i data-lucide="tornado"></i><span>Ráfagas</span><b>${Math.round(cur.wind_gusts_10m)} km/h</b></div>
      <div><i data-lucide="cloud"></i><span>Nubosidad</span><b>${cur.cloud_cover}%</b></div>
      <div><i data-lucide="sun"></i><span>UV ahora / máx</span><b>${Math.round(cur.uv_index ?? 0)} / ${Math.round(d.uv_index_max[0] ?? 0)}</b></div>
      <div><i data-lucide="umbrella"></i><span>Lluvia ahora</span><b>${cur.precipitation} mm</b></div>
      <div><i data-lucide="factory"></i><span>Aire (AQI)</span><b style="color:${aq[1]}">${a?.current?.us_aqi ?? '—'} ${aq[0]}</b></div>
      <div><i data-lucide="sunrise"></i><span>Sol</span><b>${hhmm(d.sunrise[0])} – ${hhmm(d.sunset[0])}</b></div>
    </div>
    <div class="wx-tips">${envTips(f, a).map(([i, t, k]) => `<div class="${k}"><i data-lucide="${i}"></i><span>${t}</span></div>`).join('')}</div>
    <div class="env-grp">Próximas 12 horas</div>
    <div class="wx-hours">${hours.map((h) => `<div><span>${hhmm(h.t)}</span><i data-lucide="${wmo(h.c, h.day)[1]}"></i><b>${Math.round(h.temp)}°</b><small style="opacity:${h.p >= 20 ? 1 : .45}">${h.p}%</small></div>`).join('')}</div>
    <div class="env-grp">Próximos días</div>
    ${days.map((x, k) => `<div class="wx-day"><span>${dname(x.t, k)}</span><i data-lucide="${wmo(x.c)[1]}"></i><small>${x.p}% lluvia</small><b>${Math.round(x.min)}° / ${Math.round(x.max)}°</b></div>`).join('')}
    <p class="env-foot">Pronóstico para el centro del mapa (${S.map.getCenter().lat.toFixed(3)}, ${S.map.getCenter().lng.toFixed(3)}) · Open-Meteo · actualizado ${new Date(ENV.wx.t).toLocaleTimeString('es-PE', { hour: '2-digit', minute: '2-digit' })}</p>`;
  icons(body);
}
function envWxPanel() {
  const el = envPop('envWx', '<div class="env-head"><i data-lucide="cloud-sun"></i><b>Clima en tiempo real</b><button class="v3-ic" data-r title="Actualizar"><i data-lucide="refresh-cw"></i></button><button class="v3-ic" data-x><i data-lucide="x"></i></button></div><div class="env-body"></div>');
  if (!el) return;
  icons(el);
  el.querySelector('[data-x]').onclick = () => el.remove();
  el.querySelector('[data-r]').onclick = () => { ENV.wx = null; envRenderWx(); envWeather(true).catch(() => toast('No se pudo consultar el clima', 'error')); };
  envRenderWx();
  envWeather().then(envRenderWx).catch(() => toast('No se pudo consultar el clima', 'error'));
}

function envInit(map) {
  $('#btnLayers').onclick = envLayersPanel;
  $('#btnWx').onclick = envWxPanel;
  $('#btnLayers').classList.toggle('on', OVERLAYS.some((x) => ENV.on[x.id]));
  map.on('moveend', debounce(() => { if (ENV.wxAt) { const c = map.getCenter(); if (svm(ENV.wxAt, [c.lng, c.lat]) > 3000) envWeather().catch(() => {}); } }, 1500));
  map.on('click', 'ubm-ov-quakes', (e) => {
    const p = e.features[0].properties, z = Number(p.depth) || 0;
    new maplibregl.Popup({ maxWidth: '260px' }).setLngLat(e.lngLat).setHTML(`<b>Sismo M${Number(p.mag).toFixed(1)}</b><br>${esc(p.place || '')}<br>${new Date(p.time).toLocaleString('es-PE')}<br>Profundidad: ${Math.round(z)} km<br><a href="${esc(p.url)}" target="_blank" rel="noopener">Ver en USGS</a>`).addTo(map);
  });
  map.on('mouseenter', 'ubm-ov-quakes', () => { map.getCanvas().style.cursor = 'pointer'; });
  map.on('mouseleave', 'ubm-ov-quakes', () => { map.getCanvas().style.cursor = ''; });
  envWeather().catch(() => {});
  ENV.timer = setInterval(envRefreshLive, 6e5);
}
