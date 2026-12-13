/* =========================================================
   UBIMAP — Costos de envío por zona
   - Tienda: un punto marcado como tienda (properties.es_tienda)
   - Tarifas: zonas o radios con properties.costo_envio (+ tiempo, pedido mínimo)
   - Anillos por distancia desde la tienda (0–1 km, 1–2 km…)
   - Consulta: clic en el mapa → zona, costo y distancia a la tienda
   ========================================================= */
const SHP = { m: null };
const SHP_RINGS_DEF = [[1, 3, '20–30 min'], [2, 5, '30–40 min'], [3, 7, '40–50 min'], [5, 10, '50–70 min']];
const SHP_COLORS = ['#16a34a', '#65a30d', '#ca8a04', '#ea580c', '#dc2626', '#be123c', '#7c3aed', '#475569'];

const shpZones = () => S.features.filter((f) => (f.kind === 'zone' || f.kind === 'radius') && UBM.shipCost(f) != null)
  .sort((a, b) => UBM.shipCost(a) - UBM.shipCost(b) || a.name.localeCompare(b.name));
const shpStores = () => S.features.filter((f) => f.kind === 'poi' && f.properties?.es_tienda);
const shpStore = () => shpStores()[0] || null;
const shpNum = (v) => (v === '' || v == null || isNaN(Number(v)) ? null : Math.round(Number(v) * 100) / 100);

/* Zona con tarifa que contiene un punto (si hay varias, la más pequeña: la más específica) */
function shpFind(pt) {
  const hits = shpZones().filter((f) => { try { return turf.booleanPointInPolygon(pt, f.geometry); } catch (e) { return false; } });
  return hits.sort((a, b) => turf.area(a.geometry) - turf.area(b.geometry))[0] || null;
}

/* ¿Mostrar costos? En proyectos de envíos o si ya hay alguna tarifa */
const shpActive = () => S.project?.purpose === 'envios' || shpZones().length > 0;
/* Costo de envío hasta un punto: zona con tarifa que lo contiene y distancia a la tienda */
function shpQuote(pt) {
  const zone = shpFind(pt), store = shpStore();
  return { zone, cost: zone ? UBM.shipCost(zone) : null, store, dist: store ? turf.distance(store.geometry.coordinates, pt, { units: 'meters' }) : null };
}
/* Recuadro "Envío" en la ficha de un punto */
function shpPoiHTML(f) {
  if (!shpActive() || f.geometry?.type !== 'Point') return '';
  if (f.properties?.es_tienda) return `<div class="d-ship store"><i data-lucide="store"></i><div><b>Esta es la tienda</b><span>Los costos y distancias de envío se calculan desde aquí.</span></div><button class="btn btn-sm" data-shipcfg>Tarifas</button></div>`;
  if (!shpZones().length) return `<div class="d-ship warn"><i data-lucide="truck"></i><div><b>Aún no hay tarifas de envío</b><span>Genera anillos desde la tienda o ponle precio a tus zonas para ver aquí el costo de envío.</span></div><button class="btn btn-sm btn-primary" data-shipcfg>Configurar</button></div>`;
  const q = shpQuote(f.geometry.coordinates), p = q.zone?.properties || {};
  return `<div class="d-ship ${q.zone ? '' : 'out'}"><i data-lucide="${q.zone ? 'truck' : 'circle-off'}"></i><div>
    ${q.zone ? `<b class="d-ship-cost">${UBM.money(q.cost)}</b><span>${esc(q.zone.name)}${p.tiempo_entrega ? ` · ${esc(p.tiempo_entrega)}` : ''}${p.pedido_minimo != null ? ` · mín. S/ ${Number(p.pedido_minimo).toFixed(2)}` : ''}</span>` : '<b>Fuera de las zonas de envío</b><span>Este punto no está dentro de ninguna zona con tarifa.</span>'}
    ${q.dist != null ? `<span>A ${fmtDist(q.dist)} de ${esc(q.store.name)} (línea recta)</span>` : '<span>Marca la tienda en Envíos para ver la distancia.</span>'}
  </div><button class="btn btn-sm" data-shipcfg>Tarifas</button></div>`;
}

function shpBtn() {
  const b = $('#btnShip');
  if (!b) return;
  b.classList.toggle('hidden', !(S.project?.purpose === 'envios' || shpZones().length));
  b.classList.toggle('on', !!SHP.m || S.tool === 'ship_query');
}

/* ---------------- Panel ---------------- */
function shipPanel() {
  if (SHP.m) { SHP.m.close(); }
  if (S.tool !== 'select') setTool('select');
  const m = openModal({
    title: 'Costos de envío por zona',
    subtitle: 'Tarifas de delivery desde la tienda. El precio se muestra en cada zona del mapa.',
    size: 'ship',
    body: '<div id="shpBody"></div>',
    foot: '<button class="btn" id="shpQuery"><i data-lucide="mouse-pointer-click"></i> Consultar costo en el mapa</button><button class="btn btn-primary" data-close>Listo</button>',
    onClose: () => { SHP.m = null; setTemp([]); shpBtn(); },
  });
  m.el.classList.add('mfloat');
  SHP.m = m;
  m.el.querySelector('#shpQuery').onclick = () => { m.close(); shpQueryStart(); };
  shpRender();
  shpBtn();
}

function shpRender() {
  const m = SHP.m;
  if (!m) return;
  const box = m.el.querySelector('#shpBody');
  const pois = S.features.filter((f) => f.kind === 'poi');
  const store = shpStore();
  const zones = shpZones();
  const free = S.features.filter((f) => (f.kind === 'zone' || f.kind === 'radius') && UBM.shipCost(f) == null);
  const rings = SHP.rings || (SHP.rings = SHP_RINGS_DEF.map((r) => r.slice()));
  box.innerHTML = `
    <div class="shp-sec">
      <h5><i data-lucide="store"></i> Tienda</h5>
      ${pois.length ? `<div class="shp-row">
        <select class="input" id="shpStore">${pois.map((p) => `<option value="${p.id}" ${store?.id === p.id ? 'selected' : ''}>${esc(p.name)}${p.properties?.es_tienda ? ' · tienda' : ''}</option>`).join('')}</select>
        <button class="btn btn-sm ${store ? '' : 'btn-primary'}" id="shpSetStore"><i data-lucide="badge-check"></i> Marcar como tienda</button>
      </div>
      <p class="shp-hint">${store ? `Tienda actual: <b>${esc(store.name)}</b>. Los anillos y las distancias se calculan desde aquí.` : 'Elige el punto de la tienda y márcalo.'}</p>`
      : '<p class="shp-hint">Primero marca la tienda en el mapa con la herramienta <b>Punto</b> (tecla P) y vuelve aquí.</p>'}
    </div>

    <div class="shp-sec">
      <h5><i data-lucide="receipt"></i> Tarifas por zona <span class="shp-n">${zones.length}</span></h5>
      ${zones.length ? `<div class="shp-table"><div class="shp-th"><span></span><span>Zona</span><span>Costo S/</span><span>Tiempo</span><span>Mín. S/</span><span></span></div>
        ${zones.map((f) => `<div class="shp-tr" data-id="${f.id}">
          <i class="shp-sw" style="background:${f.color}"></i>
          <input class="input" data-k="name" value="${esc(f.name)}" maxlength="200">
          <input class="input" data-k="costo_envio" type="number" min="0" step="0.5" value="${UBM.shipCost(f)}">
          <input class="input" data-k="tiempo_entrega" value="${esc(f.properties?.tiempo_entrega || '')}" placeholder="30 min">
          <input class="input" data-k="pedido_minimo" type="number" min="0" step="1" value="${f.properties?.pedido_minimo ?? ''}" placeholder="—">
          <span class="shp-act"><button class="btn btn-ghost btn-sm btn-icon" data-go title="Ver en el mapa"><i data-lucide="crosshair"></i></button><button class="btn btn-ghost btn-sm btn-icon" data-rm title="Quitar la tarifa (la zona se conserva)"><i data-lucide="x"></i></button></span>
        </div>`).join('')}</div>
        <p class="shp-hint">Los cambios se guardan solos al salir de cada casilla. Pon <b>0</b> para envío gratis.</p>`
      : '<p class="shp-hint">Aún no hay tarifas. Genera anillos desde la tienda, dibuja zonas con la herramienta <b>Zona</b> o asigna una tarifa a una zona existente.</p>'}
      ${free.length ? `<div class="shp-row" style="margin-top:8px">
        <select class="input" id="shpFree">${free.map((f) => `<option value="${f.id}">${esc(f.name)}</option>`).join('')}</select>
        <input class="input" id="shpFreeCost" type="number" min="0" step="0.5" value="5" style="max-width:90px" title="Costo S/">
        <button class="btn btn-sm" id="shpAssign"><i data-lucide="plus"></i> Asignar tarifa</button>
      </div>` : ''}
    </div>

    <div class="shp-sec">
      <h5><i data-lucide="circle-dot"></i> Anillos por distancia desde la tienda</h5>
      <div class="shp-rings">${rings.map((r, i) => `<div class="shp-ring" data-i="${i}">
        <span class="shp-from">${i ? rings[i - 1][0] : 0} –</span>
        <input class="input" data-r="0" type="number" min="0.1" step="0.5" value="${r[0]}"><span>km</span>
        <input class="input" data-r="1" type="number" min="0" step="0.5" value="${r[1]}"><span>S/</span>
        <input class="input" data-r="2" value="${esc(r[2] || '')}" placeholder="Tiempo">
        <button class="btn btn-ghost btn-sm btn-icon" data-rdel title="Quitar anillo"><i data-lucide="trash-2"></i></button>
      </div>`).join('')}</div>
      <div class="shp-row" style="margin-top:6px">
        <button class="btn btn-sm" id="shpRingAdd"><i data-lucide="plus"></i> Anillo</button>
        <label class="shp-chk"><input type="checkbox" id="shpReplace" checked> Reemplazar anillos anteriores</label>
        <button class="btn btn-sm btn-primary" id="shpGen" ${store ? '' : 'disabled title="Marca primero la tienda"'}><i data-lucide="wand-sparkles"></i> Generar anillos</button>
      </div>
      <p class="shp-hint">Distancia en línea recta desde la tienda. Luego puedes editar la forma de cada anillo o su precio.</p>
    </div>`;
  icons(box);
  shpBind(box);
}

function shpBind(box) {
  const store = shpStore();
  if (box.querySelector('#shpSetStore')) box.querySelector('#shpSetStore').onclick = async () => {
    const id = +box.querySelector('#shpStore').value;
    const f = S.features.find((x) => x.id === id);
    for (const o of shpStores()) if (o.id !== id) await updateFeature(o, { properties: { ...o.properties, es_tienda: false } }, true);
    if (f) await updateFeature(f, { properties: { ...f.properties, es_tienda: true } }, true);
    toast(`${f.name} es la tienda`, 'success');
    shpRender();
  };
  // Tabla de tarifas: guardar al cambiar
  box.querySelectorAll('.shp-tr').forEach((tr) => {
    const f = S.features.find((x) => x.id === +tr.dataset.id);
    tr.querySelectorAll('input').forEach((inp) => inp.onchange = async () => {
      const k = inp.dataset.k, props = { ...(f.properties || {}) };
      if (k === 'name') { if (inp.value.trim()) await updateFeature(f, { name: inp.value.trim() }, true); return; }
      if (k === 'costo_envio') { const v = shpNum(inp.value); if (v == null || v < 0) { inp.value = UBM.shipCost(f); return toast('Escribe un costo válido', 'info'); } props.costo_envio = v; }
      else if (k === 'pedido_minimo') { const v = shpNum(inp.value); if (v == null) delete props.pedido_minimo; else props.pedido_minimo = v; }
      else { const v = inp.value.trim(); if (v) props[k] = v; else delete props[k]; }
      if (await updateFeature(f, { properties: props }, true)) { lgRender(true); if (k === 'costo_envio') shpRender(); }
    });
    tr.querySelector('[data-go]').onclick = () => { zoomTo(f); setTemp([{ type: 'Feature', geometry: f.geometry, properties: { color: '#f97316' } }]); };
    tr.querySelector('[data-rm]').onclick = async () => {
      if (!(await confirmDialog('Quitar tarifa', `¿Quitar la tarifa de "${f.name}"? La zona se conserva en el mapa.`, 'Quitar tarifa'))) return;
      const props = { ...(f.properties || {}) };
      delete props.costo_envio; delete props.tiempo_entrega; delete props.pedido_minimo;
      await updateFeature(f, { properties: props }, true);
      lgRender(true); shpRender(); shpBtn();
    };
  });
  if (box.querySelector('#shpAssign')) box.querySelector('#shpAssign').onclick = async () => {
    const f = S.features.find((x) => x.id === +box.querySelector('#shpFree').value);
    const v = shpNum(box.querySelector('#shpFreeCost').value);
    if (!f || v == null || v < 0) return toast('Escribe un costo válido', 'info');
    await updateFeature(f, { properties: { ...(f.properties || {}), costo_envio: v } }, true);
    lgRender(true); shpRender(); shpBtn();
  };
  // Anillos
  const readRings = () => [...box.querySelectorAll('.shp-ring')].map((r) => [shpNum(r.querySelector('[data-r="0"]').value), shpNum(r.querySelector('[data-r="1"]').value), r.querySelector('[data-r="2"]').value.trim()]);
  box.querySelectorAll('.shp-ring input').forEach((i) => i.onchange = () => { SHP.rings = readRings(); shpRender(); shpPreview(); });
  box.querySelectorAll('[data-rdel]').forEach((b) => b.onclick = () => { SHP.rings = readRings(); SHP.rings.splice(+b.closest('.shp-ring').dataset.i, 1); shpRender(); shpPreview(); });
  box.querySelector('#shpRingAdd').onclick = () => {
    SHP.rings = readRings();
    const last = SHP.rings[SHP.rings.length - 1] || [0, 0, ''];
    SHP.rings.push([(last[0] || 0) + 1, (last[1] || 0) + 2, '']);
    shpRender(); shpPreview();
  };
  box.querySelector('#shpGen').onclick = () => { SHP.rings = readRings(); shpGenerate(box.querySelector('#shpReplace').checked); };
  if (store) shpPreview();
}

/* Polígonos de los anillos (dona entre radios consecutivos) */
function shpRingGeoms(store, rings) {
  const c = store.geometry.coordinates, out = [];
  let prev = null, from = 0;
  for (const [km, cost, time] of rings) {
    if (!(km > from)) continue;
    const circle = turf.circle(c, km, { units: 'kilometers', steps: 96 });
    let g = circle.geometry;
    if (prev) { try { g = turf.difference(turf.featureCollection([circle, prev])).geometry; } catch (e) { try { g = turf.difference(circle, prev).geometry; } catch (e2) { /* */ } } }
    out.push({ from, km, cost, time, geometry: g });
    prev = circle; from = km;
  }
  return out;
}
function shpPreview() {
  const store = shpStore();
  if (!store || !SHP.m) return;
  const rs = shpRingGeoms(store, SHP.rings || []);
  setTemp(rs.map((r, i) => ({ type: 'Feature', geometry: r.geometry, properties: { color: SHP_COLORS[i % SHP_COLORS.length] } })));
}

async function shpGenerate(replace) {
  const store = shpStore();
  if (!store) return toast('Marca primero la tienda', 'info');
  const rs = shpRingGeoms(store, SHP.rings || []).filter((r) => r.cost != null && r.cost >= 0);
  if (!rs.length) return toast('Revisa los anillos: cada uno necesita distancia y costo', 'info');
  const old = S.features.filter((f) => f.kind === 'zone' && f.properties?.anillo_envio && f.properties?.tienda_id === store.id);
  if (replace && old.length && !(await confirmDialog('Reemplazar anillos', `Se eliminarán ${old.length} anillo(s) de envío anteriores de "${store.name}" y se crearán ${rs.length} nuevos.`, 'Reemplazar'))) return;
  try {
    saving(true);
    if (replace && old.length) {
      await API.post(`/projects/${PID}/features/bulk-delete`, { ids: old.map((f) => f.id) });
      const ids = new Set(old.map((f) => f.id));
      S.features = S.features.filter((f) => !ids.has(f.id));
    }
    for (const [i, r] of rs.entries()) {
      const props = { costo_envio: r.cost, anillo_envio: true, tienda_id: store.id, desde_km: r.from, hasta_km: r.km, area_m2: Math.round(turf.area(r.geometry)) };
      if (r.time) props.tiempo_entrega = r.time;
      const f = await API.post(`/projects/${PID}/features`, {
        kind: 'zone', category: 'envio', name: `Envío ${String(r.from).replace('.', ',')}–${String(r.km).replace('.', ',')} km`,
        description: `Anillo de envío desde ${store.name}`, color: SHP_COLORS[i % SHP_COLORS.length], geometry: r.geometry, properties: props,
      });
      S.features.push(f);
    }
    refreshMap(); renderList(); renderAnalysis(); lgRender(true);
    toast(`${rs.length} anillos de envío creados`, 'success');
    shpRender(); shpBtn();
    setTemp([]);
  } catch (e) { toast(e.message, 'error'); } finally { saving(false); }
}

/* ---------------- Consulta de costo con clic ---------------- */
function shpQueryStart() {
  setTool('ship_query');
  renderHint(`<i data-lucide="mouse-pointer-click"></i><span>Haz clic en el mapa (o busca una dirección y haz clic) para ver el <b>costo de envío</b>.</span><kbd>Esc</kbd><button class="btn btn-sm" id="hintCancel">Terminar</button>`);
  $('#hintCancel').onclick = () => setTool('select');
  shpBtn();
}
function shpQueryClick(e) {
  if (S.tool !== 'ship_query') return;
  const pt = [e.lngLat.lng, e.lngLat.lat];
  const z = shpFind(pt), store = shpStore();
  const dist = store ? turf.distance(store.geometry.coordinates, pt, { units: 'meters' }) : null;
  const feats = [{ type: 'Feature', geometry: { type: 'Point', coordinates: pt }, properties: { label: z ? UBM.money(UBM.shipCost(z)) : 'Sin cobertura' } }];
  if (store) feats.push({ type: 'Feature', geometry: { type: 'LineString', coordinates: [store.geometry.coordinates, pt] }, properties: { color: '#64748b' } });
  if (z) feats.unshift({ type: 'Feature', geometry: z.geometry, properties: { color: z.color } });
  setTemp(feats);
  const p = z?.properties || {};
  renderHint(`<i data-lucide="${z ? 'truck' : 'circle-off'}"></i><span>${z
    ? `<b>${esc(z.name)}</b> · <b>${UBM.money(UBM.shipCost(z))}</b>${p.tiempo_entrega ? ` · ${esc(p.tiempo_entrega)}` : ''}${p.pedido_minimo != null ? ` · pedido mín. S/ ${Number(p.pedido_minimo).toFixed(2)}` : ''}`
    : '<b>Fuera de las zonas de envío</b>'}${dist != null ? ` · a ${fmtDist(dist)} de ${esc(store.name)} (línea recta)` : ''}</span><kbd>Esc</kbd><button class="btn btn-sm" id="hintCancel">Terminar</button>`);
  $('#hintCancel').onclick = () => setTool('select');
}

function shpInit() {
  if (!S.map || !S.project) return setTimeout(shpInit, 300);
  const b = $('#btnShip');
  if (b) b.onclick = () => (SHP.m ? SHP.m.close() : shipPanel());
  S.map.on('click', shpQueryClick);
  S.map.on('idle', shpBtn);
  shpBtn();
  // Proyecto nuevo de envíos sin tarifas: abrir el panel una vez para empezar
  const k = `ubm-ship-intro-${PID}`;
  if (S.project.purpose === 'envios' && !shpZones().length && !sessionStorage.getItem(k)) {
    sessionStorage.setItem(k, '1');
    const go = () => (S.styleReady ? shipPanel() : setTimeout(go, 400));
    setTimeout(go, 800);
  }
}
document.addEventListener('DOMContentLoaded', () => setTimeout(shpInit, 600));
