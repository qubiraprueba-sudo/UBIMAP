/* =========================================================
   UBIMAP — Herramientas de planificación
   Reparto optimizado, alcance por tiempo, sectorización, corredores,
   puntos cercanos, enlaces a Google Maps e importación de clientes.
   (Usa el estado S y funciones del editor.)
   ========================================================= */
const OSRM = (profile) => `https://routing.openstreetmap.de/${PROFILES[profile][1]}`;
const MAX_STOPS = 99;

async function osrmTable(profile, pts, { sources } = {}) {
  const coords = pts.map((p) => `${p[0].toFixed(6)},${p[1].toFixed(6)}`).join(';');
  const q = `annotations=duration,distance${sources != null ? `&sources=${sources}` : ''}`;
  const r = await fetch(`${OSRM(profile)}/table/v1/driving/${coords}?${q}`);
  const j = await r.json();
  if (j.code !== 'Ok') throw new Error('El servicio de rutas no pudo calcular los tiempos');
  return j;
}

async function osrmRoute(profile, pts) {
  // El servicio público acepta muchos puntos, pero se divide en tramos por seguridad
  const CH = 50;
  let coords = [], legs = [], distance = 0, duration = 0;
  for (let i = 0; i < pts.length - 1; i += CH - 1) {
    const part = pts.slice(i, i + CH);
    const q = part.map((p) => `${p[0].toFixed(6)},${p[1].toFixed(6)}`).join(';');
    const r = await fetch(`${OSRM(profile)}/route/v1/driving/${q}?overview=full&geometries=geojson`);
    const j = await r.json();
    if (j.code !== 'Ok' || !j.routes?.length) throw new Error('No se encontró una ruta entre las paradas');
    const rt = j.routes[0];
    coords = coords.concat(coords.length ? rt.geometry.coordinates.slice(1) : rt.geometry.coordinates);
    legs = legs.concat(rt.legs.map((l) => ({ distance: l.distance, duration: l.duration })));
    distance += rt.distance; duration += rt.duration;
  }
  return { geometry: { type: 'LineString', coordinates: coords }, legs, distance, duration };
}

/* Problema del viajante: vecino más cercano + mejora 2-opt (origen fijo en 0) */
function solveTSP(M, roundtrip) {
  const n = M.length;
  if (n <= 2) return [...Array(n).keys()];
  const c = (a, b) => (M[a][b] == null ? 1e9 : M[a][b]);
  const order = [0], used = new Set([0]);
  while (order.length < n) {
    const last = order[order.length - 1];
    let best = -1, bd = Infinity;
    for (let j = 1; j < n; j++) if (!used.has(j) && c(last, j) < bd) { bd = c(last, j); best = j; }
    order.push(best); used.add(best);
  }
  const cost = (o) => { let s = 0; for (let i = 0; i < o.length - 1; i++) s += c(o[i], o[i + 1]); return s + (roundtrip ? c(o[o.length - 1], o[0]) : 0); };
  let improved = true, best = cost(order), guard = 0;
  while (improved && guard++ < 60) {
    improved = false;
    for (let i = 1; i < n - 1; i++) {
      for (let k = i + 1; k < n; k++) {
        const cand = order.slice(0, i).concat(order.slice(i, k + 1).reverse(), order.slice(k + 1));
        const cc = cost(cand);
        if (cc + 0.01 < best) { order.splice(0, n, ...cand); best = cc; improved = true; }
      }
    }
  }
  return order;
}
function pathCost(M, o, roundtrip) {
  let s = 0; for (let i = 0; i < o.length - 1; i++) s += M[o[i]][o[i + 1]] || 0;
  return s + (roundtrip ? M[o[o.length - 1]][o[0]] || 0 : 0);
}

/* ================= Ruta de reparto ================= */
const DLV = {
  start() { S.temp = { stops: [], profile: S.temp?.profile || 'car', roundtrip: true, result: null }; DLV.draw(); },
  addStop(lng, lat, name, poiId) {
    const t = S.temp;
    if (t.stops.length > MAX_STOPS) return toast(`Máximo ${MAX_STOPS} paradas más el origen`, 'error');
    if (poiId && t.stops.some((s) => s.poiId === poiId)) return;
    t.stops.push({ lng, lat, name: name || (t.stops.length ? `Parada ${t.stops.length}` : 'Origen / almacén'), poiId: poiId || null });
    t.result = null; DLV.draw();
  },
  click(e) {
    const hit = S.map.queryRenderedFeatures(e.point, { layers: ['ubm-points'].filter((l) => S.map.getLayer(l)) })
      .find((f) => f.properties.kind === 'poi');
    if (hit) {
      const f = S.features.find((x) => x.id === hit.properties.id);
      DLV.addStop(...f.geometry.coordinates, f.name, f.id);
    } else DLV.addStop(e.lngLat.lng, e.lngLat.lat);
  },
  draw() {
    const t = S.temp;
    const order = t.result ? t.result.order : t.stops.map((_, i) => i);
    const feats = [];
    if (t.result) feats.push(turf.feature(t.result.geometry));
    order.forEach((idx, pos) => {
      const s = t.stops[idx];
      feats.push(turf.point([s.lng, s.lat], { label: idx === 0 ? 'Origen' : String(t.result ? pos : idx) }));
    });
    setTemp(feats);
    DLV.hint();
  },
  hint() {
    const t = S.temp, h = $('#hint');
    const n = Math.max(0, t.stops.length - 1);
    const info = t.result
      ? `<b>${fmtDist(t.result.distance)}</b> · ${fmtMin(t.result.duration)}${t.result.saving > 1 ? ` · <span style="color:#4ade80">ahorro ${Math.round(t.result.saving)}%</span>` : ''}`
      : t.stops.length ? `${n} parada(s). Clic en el mapa o en un punto para agregar.` : 'Clic para fijar el <b>origen / almacén</b>.';
    h.innerHTML = `<i data-lucide="truck"></i><span>${info}</span>
      <button class="btn btn-sm" id="dPick"><i data-lucide="list-plus"></i> Puntos del proyecto</button>
      <select id="dProf">${Object.entries(PROFILES).map(([k, [l]]) => `<option value="${k}" ${t.profile === k ? 'selected' : ''}>${l}</option>`).join('')}</select>
      <label style="display:flex;gap:5px;align-items:center;font-size:12px;white-space:nowrap"><input type="checkbox" id="dRound" ${t.roundtrip ? 'checked' : ''}> Volver al origen</label>
      <button class="btn btn-sm" id="dUndo" ${t.stops.length ? '' : 'disabled'} title="Quitar última parada"><i data-lucide="undo-2"></i></button>
      <button class="btn btn-sm btn-primary" id="dOpt" ${t.stops.length >= 2 ? '' : 'disabled'}><i data-lucide="sparkles"></i> Optimizar</button>
      <button class="btn btn-sm btn-primary" id="dSave" ${t.result ? '' : 'disabled'}>Guardar</button>
      <button class="btn btn-sm" id="hintCancel">Cancelar</button>`;
    h.classList.remove('hidden'); icons(h);
    $('#hintCancel').onclick = () => setTool('select');
    $('#dProf').onchange = (e) => { t.profile = e.target.value; t.result = null; DLV.draw(); };
    $('#dRound').onchange = (e) => { t.roundtrip = e.target.checked; t.result = null; DLV.draw(); };
    $('#dUndo').onclick = () => { t.stops.pop(); t.result = null; DLV.draw(); };
    $('#dPick').onclick = DLV.pickDialog;
    $('#dOpt').onclick = DLV.optimize;
    $('#dSave').onclick = DLV.save;
  },
  pickDialog() {
    const pois = S.features.filter((f) => f.kind === 'poi');
    if (!pois.length) return toast('El proyecto aún no tiene puntos', 'info');
    const cats = UBM.CATS.poi.filter((c) => pois.some((p) => p.category === c.id));
    const estados = [...new Set(pois.map((p) => p.properties?.estado).filter(Boolean))];
    const zones = S.features.filter((f) => f.kind === 'zone' || f.kind === 'radius');
    const m = openModal({
      title: 'Agregar paradas desde el proyecto', subtitle: 'Filtra los puntos que formarán parte del reparto.',
      body: `
        <div class="field"><label>Categorías</label>${cats.map((c) => `<label style="display:flex;gap:8px;align-items:center;padding:3px 0;font-weight:500;color:var(--text)"><input type="checkbox" data-c="${c.id}" checked><i class="dot" style="color:${c.color}"></i>${esc(c.name)}<span class="subtle" style="margin-left:auto">${pois.filter((p) => p.category === c.id).length}</span></label>`).join('')}</div>
        ${estados.length ? `<div class="field"><label>Estado de visita</label><select class="input" id="pEstado"><option value="">Todos</option>${estados.map((e) => `<option>${esc(e)}</option>`).join('')}</select></div>` : ''}
        ${zones.length ? `<div class="field"><label>Solo dentro de la zona</label><select class="input" id="pZone"><option value="">Todo el proyecto</option>${zones.map((z) => `<option value="${z.id}">${esc(z.name)}</option>`).join('')}</select></div>` : ''}
        <p class="subtle" id="pCount" style="margin:0"></p>`,
      foot: '<button class="btn" data-close>Cancelar</button><button class="btn btn-primary" id="ok">Agregar paradas</button>',
    });
    const pick = () => {
      const on = new Set([...m.el.querySelectorAll('[data-c]:checked')].map((c) => c.dataset.c));
      const est = m.el.querySelector('#pEstado')?.value;
      const zid = Number(m.el.querySelector('#pZone')?.value || 0);
      const z = zid && S.features.find((f) => f.id === zid);
      return pois.filter((p) => on.has(p.category) && (!est || p.properties?.estado === est) && (!z || turf.booleanPointInPolygon(p.geometry.coordinates, z.geometry)));
    };
    const upd = () => { m.el.querySelector('#pCount').textContent = `${pick().length} punto(s) seleccionados`; };
    m.el.querySelectorAll('input,select').forEach((i) => i.onchange = upd); upd();
    m.el.querySelector('#ok').onclick = () => {
      const list = pick();
      if (!S.temp.stops.length && list.length) toast('No había origen: el primer punto se usará como origen. Puedes deshacer y fijarlo en el mapa.', 'info', 5000);
      list.slice(0, MAX_STOPS + 1 - S.temp.stops.length).forEach((p) => DLV.addStop(...p.geometry.coordinates, p.name, p.id));
      if (list.length > MAX_STOPS) toast(`Solo se agregaron las primeras ${MAX_STOPS} paradas`, 'info');
      m.close();
    };
  },
  async optimize() {
    const t = S.temp;
    const btn = $('#dOpt'); btn.disabled = true; btn.innerHTML = '<span class="spinner" style="width:13px;height:13px"></span> Calculando…';
    try {
      const pts = t.stops.map((s) => [s.lng, s.lat]);
      const tb = await osrmTable(t.profile, pts);
      const M = tb.durations;
      const order = solveTSP(M, t.roundtrip);
      const before = pathCost(M, pts.map((_, i) => i), t.roundtrip);
      const after = pathCost(M, order, t.roundtrip);
      const seq = order.map((i) => pts[i]);
      if (t.roundtrip) seq.push(pts[0]);
      const rt = await osrmRoute(t.profile, seq);
      if (S.temp !== t) return;
      t.result = { ...rt, order, saving: before ? ((before - after) / before) * 100 : 0 };
      DLV.draw();
      S.map.fitBounds(turf.bbox(rt.geometry), { padding: 80, maxZoom: 17 });
    } catch (e) { toast(e.message || 'Servicio de rutas no disponible', 'error'); DLV.hint(); }
  },
  save() {
    const t = S.temp, r = t.result;
    let accD = 0, accT = 0;
    const paradas = r.order.map((idx, pos) => {
      if (pos > 0) { accD += r.legs[pos - 1].distance; accT += r.legs[pos - 1].duration; }
      const s = t.stops[idx];
      return { n: pos, name: s.name, lng: +s.lng.toFixed(6), lat: +s.lat.toFixed(6), poiId: s.poiId, dist_m: Math.round(accD), eta_s: Math.round(accT) };
    });
    const props = {
      paradas, retorno: t.roundtrip, profile: t.profile,
      length_m: Math.round(r.distance), duration_s: Math.round(r.duration),
      modo: { car: 'Vehicular', foot: 'Peatonal', bike: 'Bicicleta' }[t.profile],
    };
    setTool('select');
    createDialog('route', r.geometry, props, null, { cat: 'reparto', name: `Reparto ${new Date().toLocaleDateString('es-PE')} · ${paradas.length - 1} paradas` });
  },
};
const fmtMin = (s) => (s >= 3600 ? `${Math.floor(s / 3600)} h ${Math.round((s % 3600) / 60)} min` : `${Math.round(s / 60)} min`);

/* Hoja de ruta (detalle de una ruta de reparto) */
function routeSheetHTML(f) {
  const p = f.properties;
  if (!Array.isArray(p.paradas)) return '';
  return `
    <div style="margin-top:16px;border-top:1px solid var(--border);padding-top:14px">
      <h4 style="font-size:12px;text-transform:uppercase;letter-spacing:.05em;color:var(--text-3);margin-bottom:8px">Hoja de ruta · ${p.paradas.length - 1} paradas${p.retorno ? ' · con retorno' : ''}</h4>
      <div style="max-height:260px;overflow:auto;border:1px solid var(--border);border-radius:8px">
        ${p.paradas.map((s) => `<div class="act" style="padding:7px 10px;align-items:center;cursor:pointer" data-goto="${s.lng},${s.lat}">
          <span style="width:22px;height:22px;border-radius:50%;background:${s.n === 0 ? '#0b1424' : f.color};color:#fff;display:grid;place-items:center;font-size:11px;font-weight:700;flex-shrink:0">${s.n === 0 ? 'A' : s.n}</span>
          <div style="flex:1;min-width:0"><b style="display:block;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(s.name)}</b></div>
          <span class="when">${s.n === 0 ? 'Salida' : `${fmtDist(s.dist_m)} · ${fmtMin(s.eta_s)}`}</span></div>`).join('')}
      </div>
      <div class="btn-col" style="margin-top:10px">
        <button class="btn btn-sm" id="rsMaps"><i data-lucide="navigation"></i> Navegar en Google Maps</button>
        <button class="btn btn-sm" id="rsCsv"><i data-lucide="sheet"></i> Descargar hoja de ruta (CSV)</button>
      </div>
    </div>`;
}
function bindRouteSheet(f) {
  document.querySelectorAll('[data-goto]').forEach((el) => el.onclick = () => {
    const [lng, lat] = el.dataset.goto.split(',').map(Number);
    S.map.flyTo({ center: [lng, lat], zoom: 18 });
  });
  if ($('#rsMaps')) $('#rsMaps').onclick = () => googleRouteLinks(f);
  if ($('#rsCsv')) $('#rsCsv').onclick = () => {
    const q = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const rows = f.properties.paradas.map((s) => {
      const poi = s.poiId && S.features.find((x) => x.id === s.poiId);
      return [s.n === 0 ? 'Origen' : s.n, s.name, poi?.properties?.direccion || '', poi?.properties?.contacto || '', (s.dist_m / 1000).toFixed(2), Math.round(s.eta_s / 60), s.lat, s.lng,
        `https://www.google.com/maps/dir/?api=1&destination=${s.lat},${s.lng}`].map(q).join(';');
    });
    const head = ['Orden', 'Nombre', 'Dirección', 'Contacto', 'Km acumulado', 'Min acumulado', 'Latitud', 'Longitud', 'Navegar'].map(q).join(';');
    downloadText('﻿' + [head, ...rows].join('\r\n'), `${fileBase()}_hoja_de_ruta.csv`, 'text/csv;charset=utf-8');
  };
}
function googleRouteLinks(f) {
  const st = f.properties.paradas.map((s) => `${s.lat},${s.lng}`);
  if (f.properties.retorno) st.push(st[0]);
  const mode = { car: 'driving', foot: 'walking', bike: 'bicycling' }[f.properties.profile] || 'driving';
  // Google Maps admite origen + 9 paradas intermedias + destino por enlace
  const links = [];
  for (let i = 0; i < st.length - 1; i += 10) {
    const seg = st.slice(i, i + 11);
    links.push(`https://www.google.com/maps/dir/?api=1&travelmode=${mode}&origin=${seg[0]}&destination=${seg[seg.length - 1]}${seg.length > 2 ? `&waypoints=${encodeURIComponent(seg.slice(1, -1).join('|'))}` : ''}`);
  }
  if (links.length === 1) return window.open(links[0], '_blank');
  openModal({
    title: 'Navegar en Google Maps', subtitle: 'Google Maps acepta hasta 10 paradas por enlace; la ruta se dividió en tramos.',
    body: `<div class="btn-col">${links.map((l, i) => `<a class="btn" href="${l}" target="_blank" rel="noopener"><i data-lucide="navigation"></i> Tramo ${i + 1}</a>`).join('')}</div>`,
  });
}

/* ================= Alcance por tiempo (isócronas) ================= */
const REACH = {
  click(e) {
    const center = [e.lngLat.lng, e.lngLat.lat];
    setTool('select');
    const m = openModal({
      title: 'Alcance por tiempo', subtitle: 'Calcula hasta dónde se llega desde este punto por las vías (aproximado).',
      body: `
        <div class="field"><label>Modo</label><select class="input" id="rMode">${Object.entries(PROFILES).map(([k, [l]]) => `<option value="${k}">${l}</option>`).join('')}</select></div>
        <div class="field"><label>Tiempos (minutos)</label><div style="display:flex;gap:14px;flex-wrap:wrap">${[5, 10, 15, 20, 30].map((t) => `<label style="display:flex;gap:6px;align-items:center;font-weight:500;color:var(--text)"><input type="checkbox" data-t="${t}" ${t <= 15 ? 'checked' : ''}>${t} min</label>`).join('')}</div></div>
        <div class="field"><label>Nombre</label><input class="input" id="rName" placeholder="Ej. Alcance desde almacén"></div>`,
      foot: '<button class="btn" data-close>Cancelar</button><button class="btn btn-primary" id="ok"><i data-lucide="timer"></i> Calcular</button>',
    });
    m.el.querySelector('#ok').onclick = async () => {
      const mode = m.el.querySelector('#rMode').value;
      const times = [...m.el.querySelectorAll('[data-t]:checked')].map((c) => +c.dataset.t).sort((a, b) => b - a);
      const base = m.el.querySelector('#rName').value.trim() || 'Alcance';
      if (!times.length) return toast('Elige al menos un tiempo', 'error');
      const btn = m.el.querySelector('#ok'); btn.disabled = true; btn.innerHTML = '<span class="spinner" style="width:14px;height:14px"></span> Calculando…';
      try {
        const polys = await REACH.compute(center, mode, times);
        const colors = { 5: '#16a34a', 10: '#84cc16', 15: '#eab308', 20: '#f97316', 30: '#dc2626' };
        const label = PROFILES[mode][0].toLowerCase();
        const list = polys.map(({ t, geom }) => ({
          kind: 'zone', category: 'alcance', name: `${base} · ${t} min ${label}`, color: colors[t], geometry: geom,
          properties: { minutos: t, modo: PROFILES[mode][0], center, area_m2: Math.round(turf.area(geom)), fuente: 'Cálculo aproximado por vías (OSRM)' },
        }));
        saving(true);
        const created = await API.post(`/projects/${PID}/features`, list);
        S.features.push(...created);
        refreshMap(); renderList(); renderAnalysis();
        m.close();
        S.map.fitBounds(turf.bbox(polys[0].geom), { padding: 60 });
        toast(`${created.length} áreas de alcance creadas`, 'success');
      } catch (ex) { toast(ex.message, 'error'); btn.disabled = false; btn.textContent = 'Calcular'; } finally { saving(false); }
    };
  },
  async compute(center, mode, times) {
    const speed = { car: 9, foot: 1.4, bike: 4.2 }[mode]; // m/s aproximados en ciudad
    const maxR = Math.max(...times) * 60 * speed * 1.25;
    const RINGS = 6, ANG = 16;
    const pts = [center];
    for (let a = 0; a < ANG; a++) for (let r = 1; r <= RINGS; r++) {
      pts.push(turf.destination(center, (maxR * r) / RINGS, (360 * a) / ANG, { units: 'meters' }).geometry.coordinates);
    }
    const tb = await osrmTable(mode, pts, { sources: 0 });
    const D = tb.durations[0];
    // Distancia de "acercamiento" a la vía (a pie) para no sobreestimar
    const snapPen = (i) => (tb.destinations[i]?.distance || 0) / 1.3;
    const out = [];
    for (const t of times) {
      const lim = t * 60, ring = [];
      for (let a = 0; a < ANG; a++) {
        let reach = 0;
        for (let r = 1; r <= RINGS; r++) {
          const idx = 1 + a * RINGS + (r - 1);
          // Puntos lejos de toda vía (mar, cerros, terrenos vacíos) se consideran inalcanzables
          const far = (i) => (tb.destinations[i]?.distance || 0) > (maxR / RINGS) * 0.55;
          const d = D[idx] == null || far(idx) ? Infinity : D[idx] + snapPen(idx);
          const prevD = r === 1 ? 0 : (D[idx - 1] == null || far(idx - 1) ? Infinity : D[idx - 1] + snapPen(idx - 1));
          if (d <= lim) { reach = r; continue; }
          if (prevD <= lim && d > prevD) reach = r - 1 + (lim - prevD) / (d - prevD);
          break;
        }
        const dist = Math.max(reach, 0.15) * (maxR / RINGS);
        ring.push(turf.destination(center, dist, (360 * a) / ANG, { units: 'meters' }).geometry.coordinates);
      }
      ring.push(ring[0]);
      let poly = turf.polygon([ring]);
      try { poly = turf.polygonSmooth(poly, { iterations: 2 }).features[0]; } catch (e) { /* sin suavizado */ }
      out.push({ t, geom: poly.geometry });
    }
    return out;
  },
};

/* ================= Sectorizar zona ================= */
function sectorizeDialog(f) {
  const area = turf.area(f.geometry);
  const sug = Math.max(50, Math.round(Math.sqrt(area / 9) / 10) * 10);
  const m = openModal({
    title: 'Sectorizar zona', subtitle: `Divide "${f.name}" en sectores para asignar equipos de campo o reparto.`,
    body: `
      <div class="row">
        <div class="field"><label>Forma</label><select class="input" id="sShape"><option value="square">Cuadrícula</option><option value="hex">Hexágonos</option></select></div>
        <div class="field"><label>Tamaño de celda (m)</label><input class="input" id="sSize" type="number" min="20" value="${sug}"></div>
      </div>
      <div class="field"><label>Prefijo</label><input class="input" id="sPre" value="Sector"></div>
      <p class="subtle" id="sInfo" style="margin:0"></p>`,
    foot: '<button class="btn" data-close>Cancelar</button><button class="btn btn-primary" id="ok"><i data-lucide="grid-3x3"></i> Crear sectores</button>',
  });
  const build = () => {
    const size = Math.max(20, +m.el.querySelector('#sSize').value || sug) / 1000;
    const bbox = turf.bbox(f.geometry);
    const grid = m.el.querySelector('#sShape').value === 'hex' ? turf.hexGrid(bbox, size, { units: 'kilometers' }) : turf.squareGrid(bbox, size, { units: 'kilometers' });
    if (grid.features.length > 600) return { error: 'Demasiadas celdas; aumenta el tamaño' };
    const zone = turf.feature(f.geometry), cells = [];
    for (const c of grid.features) {
      let g = null;
      try { g = turf.intersect(turf.featureCollection([c, zone])); } catch (e) { g = null; }
      if (g && turf.area(g) > turf.area(c) * 0.08) cells.push(g.geometry);
    }
    return { cells };
  };
  const info = () => { const r = build(); m.el.querySelector('#sInfo').textContent = r.error || `Se crearán ${r.cells.length} sectores.`; };
  m.el.querySelectorAll('input,select').forEach((i) => i.oninput = info); info();
  m.el.querySelector('#ok').onclick = async () => {
    const r = build();
    if (r.error || !r.cells.length) return toast(r.error || 'No se generaron sectores', 'error');
    if (r.cells.length > 200) return toast('Máximo 200 sectores; aumenta el tamaño de celda', 'error');
    const pre = m.el.querySelector('#sPre').value.trim() || 'Sector';
    const pois = S.features.filter((x) => x.kind === 'poi');
    const list = r.cells.map((g, i) => ({
      kind: 'zone', category: 'sector', name: `${pre} ${String(i + 1).padStart(2, '0')}`, color: '#4f46e5', geometry: g,
      properties: { zona_padre: f.name, puntos: pois.filter((p) => turf.booleanPointInPolygon(p.geometry.coordinates, g)).length, area_m2: Math.round(turf.area(g)), responsable: '' },
    }));
    try {
      saving(true);
      const created = await API.post(`/projects/${PID}/features`, list);
      S.features.push(...created);
      refreshMap(); renderList(); renderAnalysis();
      m.close(); toast(`${created.length} sectores creados`, 'success');
    } catch (e) { toast(e.message, 'error'); } finally { saving(false); }
  };
}

/* ================= Corredor de ruta ================= */
function corridorDialog(f) {
  const m = openModal({
    title: 'Corredor de la ruta', subtitle: 'Crea una zona a lo largo de la ruta (p. ej. para estudiar los negocios de una avenida).',
    body: '<div class="field"><label>Ancho a cada lado (metros)</label><input class="input" id="cW" type="number" min="10" value="100"></div>',
    foot: '<button class="btn" data-close>Cancelar</button><button class="btn btn-primary" id="ok">Crear corredor</button>',
  });
  m.el.querySelector('#ok').onclick = () => {
    const w = Math.max(10, +m.el.querySelector('#cW').value || 100);
    const g = turf.buffer(turf.feature(f.geometry), w, { units: 'meters' }).geometry;
    m.close();
    createDialog('zone', g, { ancho_m: w, ruta: f.name }, null, { cat: 'estudio', name: `Corredor ${f.name} (${w} m)` });
  };
}

/* ================= Puntos cercanos y enlaces ================= */
function nearbyHTML(f) {
  const c = f.geometry.coordinates;
  const near = S.features.filter((x) => x.kind === 'poi' && x.id !== f.id)
    .map((x) => ({ x, d: turf.distance(c, x.geometry.coordinates, { units: 'meters' }) }))
    .sort((a, b) => a.d - b.d).slice(0, 6);
  const comp = S.features.filter((x) => x.kind === 'poi' && x.category === 'competencia' && x.id !== f.id)
    .map((x) => turf.distance(c, x.geometry.coordinates, { units: 'meters' }));
  const within = (r) => S.features.filter((x) => x.kind === 'poi' && x.id !== f.id && turf.distance(c, x.geometry.coordinates, { units: 'meters' }) <= r).length;
  const [lng, lat] = c;
  return `
    <div style="margin-top:16px;border-top:1px solid var(--border);padding-top:14px">
      <h4 style="font-size:12px;text-transform:uppercase;letter-spacing:.05em;color:var(--text-3);margin-bottom:8px">Entorno</h4>
      <div class="stat-grid" style="margin-bottom:10px">
        <div class="stat"><b>${within(100)}</b><span>Puntos a 100 m</span></div>
        <div class="stat"><b>${within(300)}</b><span>Puntos a 300 m</span></div>
        ${comp.length ? `<div class="stat" style="grid-column:1/-1"><b>${fmtDist(Math.min(...comp))}</b><span>Competencia más cercana</span></div>` : ''}
      </div>
      ${near.length ? near.map(({ x, d }) => `<div class="act" style="cursor:pointer;align-items:center" data-sel="${x.id}"><i class="dot" style="color:${x.color}"></i><div style="flex:1;min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(x.name)}</div><span class="when">${fmtDist(d)}</span></div>`).join('') : ''}
      <div class="btn-col" style="margin-top:10px">
        <button class="btn btn-sm" data-svlook="${lng},${lat}"><i data-lucide="scan-eye"></i> Ver la fachada (vista de calle)</button>
        <a class="btn btn-sm" target="_blank" rel="noopener" href="https://www.google.com/maps/dir/?api=1&destination=${lat},${lng}"><i data-lucide="navigation"></i> Cómo llegar (Google Maps)</a>
      </div>
    </div>`;
}
function bindNearby() {
  document.querySelectorAll('[data-svlook]').forEach((b) => b.onclick = () => { const c = b.dataset.svlook.split(',').map(Number); svOpen(c, c); });
  document.querySelectorAll('[data-sel]').forEach((el) => el.onclick = () => {
    const f = S.features.find((x) => x.id === Number(el.dataset.sel));
    if (f) { select(f.id); zoomTo(f); }
  });
}

/* ================= Importar clientes / puntos desde CSV ================= */
function parseCSV(text) {
  text = text.replace(/^﻿/, '');
  const first = text.split(/\r?\n/)[0];
  const sep = [';', ',', '\t'].sort((a, b) => first.split(b).length - first.split(a).length)[0];
  const rows = []; let row = [], cur = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (q) { if (ch === '"' && text[i + 1] === '"') { cur += '"'; i++; } else if (ch === '"') q = false; else cur += ch; continue; }
    if (ch === '"') q = true;
    else if (ch === sep) { row.push(cur); cur = ''; }
    else if (ch === '\n' || ch === '\r') { if (ch === '\r' && text[i + 1] === '\n') i++; row.push(cur); rows.push(row); row = []; cur = ''; }
    else cur += ch;
  }
  if (cur || row.length) { row.push(cur); rows.push(row); }
  return rows.filter((r) => r.some((c) => c.trim()));
}
const norm = (s) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').trim();

function importCSVDialog() {
  const inp = document.createElement('input');
  inp.type = 'file'; inp.accept = '.csv,.txt,text/csv';
  inp.onchange = async () => {
    const file = inp.files[0]; if (!file) return;
    const rows = parseCSV(await file.text());
    if (rows.length < 2) return toast('El archivo no tiene filas de datos', 'error');
    const head = rows[0].map(norm);
    const find = (...names) => head.findIndex((h) => names.some((n) => h === n || h.startsWith(n)));
    const col = {
      name: find('nombre', 'name', 'cliente', 'razon social', 'negocio'),
      dir: find('direccion', 'address', 'domicilio'),
      lat: find('lat', 'latitud', 'latitude', 'y'),
      lng: find('lng', 'lon', 'long', 'longitud', 'longitude', 'x'),
      tel: find('telefono', 'celular', 'contacto', 'phone'),
      cat: find('categoria', 'category', 'tipo'),
    };
    const data = rows.slice(1);
    const withCoords = data.filter((r) => col.lat >= 0 && col.lng >= 0 && isFinite(parseFloat(String(r[col.lat]).replace(',', '.'))) && isFinite(parseFloat(String(r[col.lng]).replace(',', '.')))).length;
    const city = (S.project.location_name || '').split(',').slice(-2).join(',').trim();
    const m = openModal({
      title: 'Importar puntos desde CSV', subtitle: `${file.name} · ${data.length} filas`,
      body: `
        <dl class="kv" style="margin-bottom:14px">
          <dt>Columna nombre</dt><dd>${col.name >= 0 ? esc(rows[0][col.name]) : '— (se numeran)'}</dd>
          <dt>Columna dirección</dt><dd>${col.dir >= 0 ? esc(rows[0][col.dir]) : '—'}</dd>
          <dt>Coordenadas</dt><dd>${col.lat >= 0 && col.lng >= 0 ? `${esc(rows[0][col.lat])} / ${esc(rows[0][col.lng])}` : '—'}</dd>
          <dt>Filas con coordenadas</dt><dd>${withCoords} de ${data.length}</dd>
        </dl>
        <div class="field"><label>Categoría para los puntos</label><select class="input" id="iCat">${catSelectOptions('poi', 'cliente')}</select></div>
        ${col.dir >= 0 && withCoords < data.length ? `
          <div class="field"><label style="display:flex;gap:8px;align-items:center;color:var(--text)"><input type="checkbox" id="iGeo" checked> Ubicar en el mapa las filas sin coordenadas usando su dirección</label>
          <input class="input" id="iCity" value="${esc(city)}" placeholder="Distrito, ciudad (se agrega a cada dirección)">
          <span class="hint">Aprox. 1 dirección por segundo (servicio gratuito de OpenStreetMap). Revisa las ubicaciones después.</span></div>` : ''}
        <div class="field"><label>Estado de visita inicial</label><select class="input" id="iEst"><option>Pendiente</option><option value="">—</option><option>Cliente</option><option>Visitado</option></select></div>
        <p class="subtle" style="font-size:12px">Formato sugerido: <span class="mono">nombre;direccion;latitud;longitud;telefono</span>. Desde Excel: <i>Guardar como → CSV</i>. Las demás columnas se guardan como atributos.</p>
        <div id="iProg"></div>`,
      foot: '<button class="btn" data-close>Cancelar</button><button class="btn btn-primary" id="ok"><i data-lucide="upload"></i> Importar</button>',
    });
    bindCatSelect(m.el.querySelector('#iCat'), 'poi');
    m.el.querySelector('#ok').onclick = async () => {
      const btn = m.el.querySelector('#ok'); btn.disabled = true;
      const cat = m.el.querySelector('#iCat').value, est = m.el.querySelector('#iEst').value;
      const geo = m.el.querySelector('#iGeo')?.checked, cityS = m.el.querySelector('#iCity')?.value.trim();
      const prog = m.el.querySelector('#iProg');
      const list = [], failed = [];
      for (let i = 0; i < data.length; i++) {
        const r = data[i];
        let lat = col.lat >= 0 ? parseFloat(String(r[col.lat]).replace(',', '.')) : NaN;
        let lng = col.lng >= 0 ? parseFloat(String(r[col.lng]).replace(',', '.')) : NaN;
        const name = (col.name >= 0 && r[col.name]?.trim()) || `Punto ${i + 1}`;
        const dir = col.dir >= 0 ? (r[col.dir] || '').trim() : '';
        if ((!isFinite(lat) || !isFinite(lng)) && geo && dir) {
          prog.innerHTML = `<div style="display:flex;gap:8px;align-items:center"><span class="spinner"></span><span class="muted">Ubicando ${i + 1} de ${data.length}: ${esc(dir)}</span></div>`;
          try {
            const res = await geocode([dir, cityS].filter(Boolean).join(', '));
            if (res[0]) { lat = +res[0].lat; lng = +res[0].lon; }
          } catch (e) { /* sin resultado */ }
          await new Promise((ok) => setTimeout(ok, 1100));
        }
        if (!isFinite(lat) || !isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) { failed.push(name); continue; }
        const extra = {};
        rows[0].forEach((h, k) => { if (![col.name, col.lat, col.lng, col.dir, col.tel, col.cat].includes(k) && r[k]?.trim()) extra[h.trim().slice(0, 40)] = r[k].trim(); });
        const c = col.cat >= 0 && UBM.CATS.poi.find((x) => norm(x.id) === norm(r[col.cat] || '') || norm(x.name).startsWith(norm(r[col.cat] || '_')));
        const category = c ? c.id : cat;
        list.push({
          kind: 'poi', category, name: name.slice(0, 200), color: UBM.cat('poi', category).color,
          geometry: { type: 'Point', coordinates: [lng, lat] },
          properties: { ...extra, direccion: dir || undefined, contacto: col.tel >= 0 ? r[col.tel]?.trim() || undefined : undefined, estado: est || undefined, fuente: `Importado: ${file.name}`, ubicacion_aprox: geo && !(col.lat >= 0 && isFinite(parseFloat(r[col.lat]))) ? 'sí' : undefined },
        });
      }
      if (!list.length) { btn.disabled = false; prog.textContent = ''; return toast('No se pudo ubicar ninguna fila', 'error'); }
      try {
        saving(true);
        const created = [];
        for (let i = 0; i < list.length; i += 400) created.push(...await API.post(`/projects/${PID}/features`, list.slice(i, i + 400)));
        S.features.push(...created);
        refreshMap(); renderList(); renderAnalysis();
        S.map.fitBounds(turf.bbox(turf.featureCollection(created.map((f) => turf.point(f.geometry.coordinates)))), { padding: 60, maxZoom: 16 });
        m.close();
        toast(`${created.length} puntos importados${failed.length ? ` · ${failed.length} sin ubicar` : ''}`, failed.length ? 'info' : 'success', 6000);
      } catch (e) { toast(e.message, 'error'); btn.disabled = false; } finally { saving(false); }
    };
  };
  inp.click();
}
