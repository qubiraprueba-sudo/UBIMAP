/* =========================================================
   UBIMAP — Calculadora de costo de envío por ruta real
   Distancia por pista (OSRM), vehículo (moto lineal, mototaxi, auto, furgón),
   combustible (precio por galón y rendimiento km/gal), desgaste por km,
   pago del repartidor por tiempo, costo fijo, margen, mínimo y redondeo.
   Los parámetros se guardan en los ajustes del proyecto (settings.costo_envio).
   (Usa el estado S y funciones del editor / shipping.js.)
   ========================================================= */
const CST_DEF = {
  fuel: {
    g90: { name: 'Gasohol 90', price: 16.5 },
    g84: { name: 'Gasohol 84', price: 15.5 },
    d5: { name: 'Diésel B5 (petróleo)', price: 16.0 },
    glp: { name: 'GLP (precio por galón)', price: 7.0 },
  },
  veh: [
    { id: 'moto', name: 'Moto lineal', icon: 'bike', perfil: 'car', fuel: 'g90', kmgal: 90, vel: 28, desg: 0.10, maxkm: 0 },
    { id: 'mototaxi', name: 'Mototaxi', icon: 'caravan', perfil: 'bike', fuel: 'g84', kmgal: 60, vel: 18, desg: 0.15, maxkm: 6 },
    { id: 'auto', name: 'Auto', icon: 'car', perfil: 'car', fuel: 'g90', kmgal: 40, vel: 25, desg: 0.25, maxkm: 0 },
    { id: 'furgon', name: 'Camioneta / furgón', icon: 'truck', perfil: 'car', fuel: 'd5', kmgal: 28, vel: 22, desg: 0.35, maxkm: 0 },
  ],
  vuelta: true,   // se cobra también el regreso a la tienda
  pagoHora: 10,   // S/ por hora del repartidor
  espera: 5,      // minutos para entregar (estacionar, llamar, cobrar)
  fijo: 0,        // S/ por pedido (empaque, comisión de pago…)
  margen: 20,     // % de ganancia sobre el costo
  minimo: 3,      // S/ precio mínimo de envío
  redondeo: 0.5,  // redondear hacia arriba a múltiplos de S/
  defVeh: 'moto',
};
const CST = { m: null, tab: 'calc', from: null, to: null, toPt: null, res: null, veh: null, list: null, busy: false, t: null };
const CST_PERFIL = { car: 'Por pistas y avenidas (incluye vía expresa)', bike: 'Por calles locales (evita vía expresa)' };

function cstCfg() {
  const s = S.project?.settings?.costo_envio;
  if (!s) return JSON.parse(JSON.stringify(CST_DEF));
  // completa con valores por defecto lo que falte
  const c = { ...JSON.parse(JSON.stringify(CST_DEF)), ...s };
  c.fuel = { ...CST_DEF.fuel, ...(s.fuel || {}) };
  c.veh = (s.veh && s.veh.length ? s.veh : CST_DEF.veh).map((v) => ({ ...(CST_DEF.veh.find((d) => d.id === v.id) || {}), ...v }));
  return c;
}
function cstSave(c) {
  S.project.settings = { ...(S.project.settings || {}), costo_envio: c };
  clearTimeout(CST.t);
  CST.t = setTimeout(async () => {
    try { await API.put(`/projects/${PID}/settings`, { key: 'costo_envio', value: c }); } catch (e) { toast('No se pudieron guardar los costos: ' + e.message, 'error'); }
  }, 600);
}

/* Costo de un viaje de `distM` metros por vía con el vehículo `v` */
function cstCalc(v, distM, c = cstCfg()) {
  const km = distM / 1000;
  const kmTot = c.vuelta ? km * 2 : km;
  const f = c.fuel[v.fuel] || { price: 0, name: '—' };
  const gal = v.kmgal > 0 ? kmTot / v.kmgal : 0;
  const comb = gal * f.price;
  const desg = kmTot * (v.desg || 0);
  const min = (v.vel > 0 ? (kmTot / v.vel) * 60 : 0) + (c.espera || 0);
  const pago = (min / 60) * (c.pagoHora || 0);
  const costo = comb + desg + pago + (c.fijo || 0);
  let precio = Math.max(c.minimo || 0, costo * (1 + (c.margen || 0) / 100));
  if (c.redondeo > 0) precio = Math.ceil(precio / c.redondeo - 1e-9) * c.redondeo;
  const fuera = v.maxkm > 0 && km > v.maxkm;
  return { km, kmTot, gal, comb, desg, min, minIda: v.vel > 0 ? (km / v.vel) * 60 : 0, pago, costo, precio, ganancia: precio - costo, fuel: f, fuera };
}
const cstS = (n) => `S/ ${(Math.round(n * 100) / 100).toFixed(2)}`;
const cstMin = (m) => (m >= 60 ? `${Math.floor(m / 60)} h ${Math.round(m % 60)} min` : `${Math.round(m)} min`);

/* Distancias por vía con OSRM */
async function cstRoute(perfil, a, b) {
  const r = await fetch(`https://routing.openstreetmap.de/${PROFILES[perfil][1]}/route/v1/driving/${a[0].toFixed(6)},${a[1].toFixed(6)};${b[0].toFixed(6)},${b[1].toFixed(6)}?overview=full&geometries=geojson`);
  const j = await r.json();
  if (j.code !== 'Ok' || !j.routes?.length) throw new Error('No se encontró una ruta por vía hasta ese punto');
  return { distance: j.routes[0].distance, geometry: j.routes[0].geometry };
}
async function cstTable(perfil, origin, dests) {
  const out = [];
  for (let i = 0; i < dests.length; i += 80) {
    const part = dests.slice(i, i + 80);
    const j = await osrmTable(perfil, [origin, ...part], { sources: 0 });
    const row = j.distances?.[0] || [];
    part.forEach((_, k) => out.push(row[k + 1] ?? null));
  }
  return out;
}

const cstPois = () => S.features.filter((f) => f.kind === 'poi' && f.geometry?.type === 'Point');
const cstStores = () => { const st = cstPois().filter((f) => f.properties?.es_tienda); return st.length ? st : []; };
function cstOrigin() {
  const pois = cstPois();
  return pois.find((f) => f.id === CST.from) || cstStores()[0] || null;
}

/* ---------------- Panel ---------------- */
function costPanel(tab) {
  if (CST.m) { if (tab) { CST.tab = tab; cstRender(); } return; }
  if (tab) CST.tab = tab;
  const m = openModal({
    title: 'Costo de envío por ruta', subtitle: 'Según distancia por pista, vehículo y combustible',
    size: 'cst', body: `<div class="cst-tabs" id="cstTabs"></div><div id="cstBody"></div>`,
    onClose: () => { CST.m = null; if (S.tool === 'cst_pick') setTool('select'); setTemp([]); },
  });
  m.el.classList.add('mfloat');
  CST.m = m;
  cstRender();
}

function cstRender() {
  const m = CST.m;
  if (!m) return;
  const T = [['calc', 'calculator', 'Calcular'], ['all', 'list', 'Todos los clientes'], ['cfg', 'settings-2', 'Costos y vehículos']];
  m.el.querySelector('#cstTabs').innerHTML = T.map(([k, ic, l]) => `<button class="${CST.tab === k ? 'on' : ''}" data-ct="${k}"><i data-lucide="${ic}"></i> ${l}</button>`).join('');
  m.el.querySelector('.modal').classList.toggle('cst-narrow', CST.tab === 'calc');
  m.el.querySelectorAll('[data-ct]').forEach((b) => b.onclick = () => { CST.tab = b.dataset.ct; cstRender(); });
  const box = m.el.querySelector('#cstBody');
  if (CST.tab === 'calc') cstRenderCalc(box);
  else if (CST.tab === 'all') cstRenderAll(box);
  else cstRenderCfg(box);
  icons(m.el);
}

function cstOriginSel(id) {
  const pois = cstPois(), o = cstOrigin();
  if (!pois.length) return '<p class="subtle">Primero marca en el mapa tu tienda o negocio (herramienta Punto).</p>';
  const sorted = [...pois].sort((a, b) => (b.properties?.es_tienda ? 1 : 0) - (a.properties?.es_tienda ? 1 : 0) || a.name.localeCompare(b.name, 'es', { numeric: true }));
  return `<select class="input sm" id="${id}">${sorted.map((p) => `<option value="${p.id}" ${o?.id === p.id ? 'selected' : ''}>${p.properties?.es_tienda ? '🏪 ' : ''}${esc(p.name)}</option>`).join('')}</select>`;
}

/* ---- Pestaña Calcular ---- */
function cstRenderCalc(box) {
  const c = cstCfg(), o = cstOrigin();
  const pois = cstPois().filter((p) => p.id !== o?.id);
  const to = CST.to ? S.features.find((f) => f.id === CST.to) : null;
  const R = CST.res;
  box.innerHTML = `
    <div class="cst-od2">
      <div class="cst-odr"><i data-lucide="store" title="Sale desde (tienda / negocio)"></i>${cstOriginSel('cstFrom')}</div>
      <div class="cst-odr"><i data-lucide="map-pin" title="Entrega en (cliente)"></i>
        <select class="input sm" id="cstTo"><option value="">Elige el cliente…</option>${pois.map((p) => `<option value="${p.id}" ${to?.id === p.id ? 'selected' : ''}>${esc(p.name)}</option>`).join('')}</select>
        <button class="btn btn-sm btn-icon ${S.tool === 'cst_pick' ? 'btn-primary' : ''}" id="cstPick" title="Elegir en el mapa: haz clic en la dirección del cliente"><i data-lucide="mouse-pointer-click"></i></button>
      </div>
    </div>
    ${CST.busy ? '<div class="cst-wait"><span class="spin"></span> Calculando rutas por vía…</div>' : ''}
    ${R ? cstResultHTML(R, c) : (CST.busy ? '' : `<div class="cst-empty"><i data-lucide="route"></i><p>Elige el cliente o haz clic en el mapa para calcular el costo con cada vehículo.</p></div>`)}`;
  box.querySelector('#cstFrom')?.addEventListener('change', (e) => { CST.from = Number(e.target.value); cstRun(); });
  box.querySelector('#cstTo').onchange = (e) => {
    CST.to = e.target.value ? Number(e.target.value) : null;
    const f = S.features.find((x) => x.id === CST.to);
    CST.toPt = f ? f.geometry.coordinates : null;
    cstRun();
  };
  box.querySelector('#cstPick').onclick = () => cstPickStart();
  box.querySelectorAll('[data-cv]').forEach((tr) => tr.onclick = () => { CST.veh = tr.dataset.cv; cstShowRoute(); cstRender(); });
  if (box.querySelector('#cstSave')) box.querySelector('#cstSave').onclick = cstSaveToClient;
  const brk = box.querySelector('.cst-brk');
  if (brk) brk.ontoggle = () => { CST.brk = brk.open; };
  if (box.querySelector('#cstGo')) box.querySelector('#cstGo').onclick = () => { const o2 = cstOrigin(); window.open(`https://www.google.com/maps/dir/?api=1&origin=${o2.geometry.coordinates[1]},${o2.geometry.coordinates[0]}&destination=${CST.toPt[1]},${CST.toPt[0]}&travelmode=driving`, '_blank'); };
}

function cstResultHTML(R, c) {
  const vs = c.veh.filter((v) => R.byPerfil[v.perfil]);
  const rows = vs.map((v) => ({ v, r: cstCalc(v, R.byPerfil[v.perfil].distance, c) }));
  const ok = rows.filter((x) => !x.r.fuera);
  const best = ok.length ? ok.reduce((a, b) => (b.r.precio < a.r.precio ? b : a)) : null;
  const sel = rows.find((x) => x.v.id === CST.veh) || best || rows[0];
  const to = CST.to ? S.features.find((f) => f.id === CST.to) : null;
  const r = sel.r;
  return `
    <div class="cst-vs">${rows.map(({ v, r: x }) => `<button type="button" data-cv="${v.id}" class="cst-v ${sel.v.id === v.id ? 'on' : ''} ${x.fuera ? 'off' : ''}" title="${x.fuera ? `Fuera de alcance (máx. ${v.maxkm} km)` : `Combustible ${x.gal.toFixed(2)} gal · ${cstS(x.comb)} · costo ${cstS(x.costo)}`}">
        <span class="cst-vn"><i data-lucide="${v.icon || 'truck'}"></i><span>${esc(v.name)}</span></span>
        <b>${x.fuera ? '—' : cstS(x.precio)}</b>
        <small>${x.fuera ? `<span class="cst-out">fuera de alcance</span>` : `${x.km.toFixed(2)} km · ${cstMin(x.minIda)}${best?.v.id === v.id ? ' <em class="cst-best">más barato</em>' : ` · costo ${cstS(x.costo)}`}`}</small>
      </button>`).join('')}</div>
    <div class="cst-big">
      <div><span>Cobrar al cliente · ${esc(sel.v.name)}</span><b>${cstS(r.precio)}</b></div>
      <small>Ganancia <b>${cstS(r.ganancia)}</b><br>${r.km.toFixed(2)} km por vía${to ? `<br>hasta ${esc(to.name)}` : ''}</small>
    </div>
    <details class="cst-brk" ${CST.brk ? 'open' : ''}><summary>Desglose del costo <span>${cstS(r.costo)}</span></summary>
      <dl>
        <dt>Recorrido ${c.vuelta ? '(ida y vuelta)' : '(solo ida)'}</dt><dd>${r.kmTot.toFixed(2)} km <span>· ${sel.v.perfil === 'car' ? 'pistas y avenidas' : 'calles locales'}</span></dd>
        <dt>Combustible · ${esc(r.fuel.name)}</dt><dd>${r.gal.toFixed(3)} gal × ${cstS(r.fuel.price)} = <b>${cstS(r.comb)}</b></dd>
        <dt>Desgaste</dt><dd>${r.kmTot.toFixed(2)} km × ${cstS(sel.v.desg)} = <b>${cstS(r.desg)}</b></dd>
        <dt>Repartidor <span>(+${c.espera} min entrega)</span></dt><dd>${cstMin(r.min)} × ${cstS(c.pagoHora)}/h = <b>${cstS(r.pago)}</b></dd>
        ${c.fijo ? `<dt>Costo fijo por pedido</dt><dd><b>${cstS(c.fijo)}</b></dd>` : ''}
        <dt class="tot">Costo total</dt><dd class="tot"><b>${cstS(r.costo)}</b></dd>
        <dt>Margen ${c.margen}% · mín. ${cstS(c.minimo)}${c.redondeo ? ` · redondeo ${cstS(c.redondeo)}` : ''}</dt><dd><b>${cstS(r.precio)}</b></dd>
      </dl>
    </details>
    <div class="cst-act">
      ${to ? `<button class="btn btn-sm btn-primary" id="cstSave"><i data-lucide="save"></i> Guardar en ${esc(to.name)}</button>` : '<span class="subtle cst-hint">Elige un cliente del mapa para guardarlo.</span>'}
      <button class="btn btn-sm" id="cstGo" title="Ver en Google Maps"><i data-lucide="external-link"></i> Google Maps</button>
    </div>`;
}

async function cstRun() {
  const o = cstOrigin();
  CST.res = null;
  if (!o || !CST.toPt) { setTemp([]); return cstRender(); }
  CST.busy = true; cstRender();
  try {
    const c = cstCfg();
    const perfiles = [...new Set(c.veh.map((v) => v.perfil))];
    const byPerfil = {};
    await Promise.all(perfiles.map(async (p) => { byPerfil[p] = await cstRoute(p, o.geometry.coordinates, CST.toPt); }));
    CST.res = { byPerfil };
    if (!CST.veh) CST.veh = c.defVeh;
    cstShowRoute();
  } catch (e) { toast(e.message, 'error'); setTemp([]); } finally { CST.busy = false; cstRender(); }
}

function cstShowRoute() {
  const R = CST.res, o = cstOrigin();
  if (!R || !o) return setTemp([]);
  const c = cstCfg();
  const v = c.veh.find((x) => x.id === CST.veh) || c.veh[0];
  const rt = R.byPerfil[v.perfil];
  if (!rt) return;
  const r = cstCalc(v, rt.distance, c);
  setTemp([
    { type: 'Feature', geometry: rt.geometry, properties: { color: '#059669' } },
    { type: 'Feature', geometry: { type: 'Point', coordinates: CST.toPt }, properties: { label: `${cstS(r.precio)} · ${r.km.toFixed(1)} km` } },
  ]);
}

function cstPickStart() {
  setTool('cst_pick');
  renderHint(`<i data-lucide="mouse-pointer-click"></i><span>Haz clic en la dirección del cliente para calcular el <b>costo de envío por ruta</b>.</span><kbd>Esc</kbd><button class="btn btn-sm" id="hintCancel">Terminar</button>`);
  $('#hintCancel').onclick = () => setTool('select');
  cstRender();
}
function cstMapClick(e) {
  if (S.tool !== 'cst_pick') return;
  CST.toPt = [e.lngLat.lng, e.lngLat.lat];
  // si se hizo clic sobre un punto del mapa, se toma ese cliente
  const hit = cstPois().find((p) => { const q = S.map.project(p.geometry.coordinates); return Math.hypot(q.x - e.point.x, q.y - e.point.y) < 14; });
  CST.to = hit ? hit.id : null;
  if (hit) CST.toPt = hit.geometry.coordinates;
  if (!CST.m) costPanel('calc'); else { CST.tab = 'calc'; }
  cstRun();
}

async function cstSaveToClient() {
  const f = S.features.find((x) => x.id === CST.to);
  const c = cstCfg(), o = cstOrigin();
  const v = c.veh.find((x) => x.id === CST.veh) || c.veh[0];
  const rt = CST.res?.byPerfil[v.perfil];
  if (!f || !rt) return;
  const r = cstCalc(v, rt.distance, c);
  await updateFeature(f, { properties: { ...f.properties, envio_ruta: cstRecord(o, v, r) } }, true);
  toast(`Envío guardado en "${f.name}": ${cstS(r.precio)} (${v.name})`, 'success');
  refreshMap(); renderList();
}
const cstRecord = (o, v, r) => ({ precio: Math.round(r.precio * 100) / 100, costo: Math.round(r.costo * 100) / 100, km: Math.round(r.km * 100) / 100, min: Math.round(r.minIda), vehiculo: v.name, veh: v.id, desde: o?.name || '', desde_id: o?.id || null, fecha: new Date().toISOString().slice(0, 10) });

/* ---- Pestaña Todos los clientes ---- */
function cstRenderAll(box) {
  const c = cstCfg(), o = cstOrigin();
  const vId = CST.allVeh || c.defVeh;
  const v = c.veh.find((x) => x.id === vId) || c.veh[0];
  const L = CST.list && CST.list.from === o?.id && CST.list.perfil === v.perfil ? CST.list : null;
  const rows = L ? L.rows.map((x) => ({ ...x, r: x.d != null ? cstCalc(v, x.d, c) : null })) : [];
  const valid = rows.filter((x) => x.r && !x.r.fuera);
  const sum = valid.reduce((a, x) => a + x.r.precio, 0);
  box.innerHTML = `
    <div class="cst-od">
      <div class="field"><label><i data-lucide="store"></i> Sale desde</label>${cstOriginSel('cstFromAll')}</div>
      <div class="field"><label><i data-lucide="bike"></i> Vehículo</label><select class="input sm" id="cstVehAll">${c.veh.map((x) => `<option value="${x.id}" ${x.id === v.id ? 'selected' : ''}>${esc(x.name)}</option>`).join('')}</select></div>
    </div>
    <div class="cst-act" style="margin:0 0 10px">
      <button class="btn btn-sm btn-primary" id="cstRunAll" ${CST.busy || !o ? 'disabled' : ''}><i data-lucide="calculator"></i> Calcular para todos los puntos</button>
      ${L ? `<button class="btn btn-sm" id="cstSaveAll"><i data-lucide="save"></i> Guardar en el mapa (${valid.length})</button><button class="btn btn-sm" id="cstCsv"><i data-lucide="download"></i> CSV</button>` : ''}
    </div>
    ${CST.busy ? '<div class="cst-wait"><span class="spin"></span> Calculando distancias por vía…</div>' : ''}
    ${L ? `<div class="cst-sum"><span><b>${valid.length}</b> clientes</span><span>Promedio <b>${cstS(valid.length ? sum / valid.length : 0)}</b></span><span>Mín. <b>${cstS(valid.length ? Math.min(...valid.map((x) => x.r.precio)) : 0)}</b></span><span>Máx. <b>${cstS(valid.length ? Math.max(...valid.map((x) => x.r.precio)) : 0)}</b></span></div>
    <div class="cst-scroll"><table class="cst-tbl">
      <thead><tr><th>Cliente</th><th>Por vía</th><th>Tiempo</th><th>Costo</th><th>Cobrar</th></tr></thead>
      <tbody>${rows.sort((a, b) => (a.d ?? 1e12) - (b.d ?? 1e12)).map((x) => `<tr data-fz="${x.id}" class="${!x.r || x.r.fuera ? 'off' : ''}"><td>${esc(x.name)}</td>${x.r
        ? `<td>${x.r.km.toFixed(2)} km</td><td>${cstMin(x.r.minIda)}</td><td>${cstS(x.r.costo)}</td><td><b>${x.r.fuera ? 'fuera de alcance' : cstS(x.r.precio)}</b></td>`
        : '<td colspan="4" class="subtle">sin ruta por vía</td>'}</tr>`).join('')}</tbody>
    </table></div>` : (CST.busy ? '' : `<div class="cst-empty"><i data-lucide="list"></i><p>Calcula de una vez el costo de envío desde la tienda a <b>todos los puntos</b> del mapa (${cstPois().length - (o ? 1 : 0)}).</p></div>`)}`;
  box.querySelector('#cstFromAll')?.addEventListener('change', (e) => { CST.from = Number(e.target.value); CST.list = null; cstRender(); });
  box.querySelector('#cstVehAll').onchange = (e) => { CST.allVeh = e.target.value; cstRender(); };
  box.querySelector('#cstRunAll').onclick = () => cstRunAll(v);
  if (box.querySelector('#cstSaveAll')) box.querySelector('#cstSaveAll').onclick = () => cstSaveAll(v, valid);
  if (box.querySelector('#cstCsv')) box.querySelector('#cstCsv').onclick = () => cstCsv(v, rows);
  box.querySelectorAll('[data-fz]').forEach((tr) => tr.onclick = () => { const f = S.features.find((x) => x.id === Number(tr.dataset.fz)); if (f) zoomTo(f); });
}

async function cstRunAll(v) {
  const o = cstOrigin();
  if (!o) return;
  const dests = cstPois().filter((p) => p.id !== o.id && !p.properties?.es_tienda);
  if (!dests.length) return toast('No hay otros puntos en el mapa', 'info');
  CST.busy = true; cstRender();
  try {
    const d = await cstTable(v.perfil, o.geometry.coordinates, dests.map((p) => p.geometry.coordinates));
    CST.list = { from: o.id, perfil: v.perfil, rows: dests.map((p, i) => ({ id: p.id, name: p.name, d: d[i] })) };
  } catch (e) { toast(e.message, 'error'); } finally { CST.busy = false; cstRender(); }
}

async function cstSaveAll(v, valid) {
  if (!valid.length) return;
  if (!(await confirmDialog('Guardar costos de envío', `Se guardará el costo de envío en ${valid.length} punto(s) con ${v.name}. Si ya tenían un costo calculado, se reemplaza.`, 'Guardar'))) return;
  const o = cstOrigin();
  saving(true);
  let n = 0;
  try {
    for (const x of valid) {
      const f = S.features.find((y) => y.id === x.id);
      if (!f) continue;
      await updateFeature(f, { properties: { ...f.properties, envio_ruta: cstRecord(o, v, x.r) } }, true);
      n++;
    }
    toast(`Costo de envío guardado en ${n} puntos`, 'success');
  } catch (e) { toast(e.message, 'error'); } finally { saving(false); refreshMap(); renderList(); }
}

function cstCsv(v, rows) {
  const q = (s) => `"${String(s ?? '').replace(/"/g, '""')}"`;
  const lines = [['Cliente', 'Vehículo', 'Km por vía', 'Minutos', 'Combustible gal', 'Combustible S/', 'Desgaste S/', 'Repartidor S/', 'Costo S/', 'Cobrar S/'].join(',')];
  rows.forEach((x) => { const r = x.r; lines.push([q(x.name), q(v.name), r ? r.km.toFixed(2) : '', r ? Math.round(r.minIda) : '', r ? r.gal.toFixed(3) : '', r ? r.comb.toFixed(2) : '', r ? r.desg.toFixed(2) : '', r ? r.pago.toFixed(2) : '', r ? r.costo.toFixed(2) : '', r && !r.fuera ? r.precio.toFixed(2) : ''].join(',')); });
  downloadText('﻿' + lines.join('\n'), `${fileBase()}_costos_envio.csv`, 'text/csv');
}

/* ---- Pestaña Costos y vehículos ---- */
function cstRenderCfg(box) {
  const c = cstCfg();
  const num = (k, v, step = '0.01', w = '') => `<input class="input sm" type="number" min="0" step="${step}" data-k="${k}" value="${v}" ${w ? `style="width:${w}"` : ''}>`;
  box.innerHTML = `
    <div class="cst-sec"><h5><i data-lucide="fuel"></i> Precio del combustible (S/ por galón)</h5>
      <div class="cst-grid">${Object.entries(c.fuel).map(([id, f]) => `<label>${esc(f.name)}${num(`fuel.${id}.price`, f.price)}</label>`).join('')}</div>
      <p class="subtle">Pon el precio de tu grifo. El petróleo es el Diésel B5.</p></div>
    <div class="cst-sec"><h5><i data-lucide="bike"></i> Vehículos</h5>
      <div class="cst-scroll"><table class="cst-tbl cst-edit"><thead><tr><th>Vehículo</th><th>Combustible</th><th>Rinde km/gal</th><th>Velocidad km/h</th><th>Desgaste S/ por km</th><th>Máx. km</th><th>Ruta</th></tr></thead>
      <tbody>${c.veh.map((v, i) => `<tr>
        <td><i data-lucide="${v.icon || 'truck'}"></i> ${esc(v.name)}</td>
        <td><select class="input sm" data-k="veh.${i}.fuel">${Object.entries(c.fuel).map(([id, f]) => `<option value="${id}" ${v.fuel === id ? 'selected' : ''}>${esc(f.name)}</option>`).join('')}</select></td>
        <td>${num(`veh.${i}.kmgal`, v.kmgal, '1')}</td><td>${num(`veh.${i}.vel`, v.vel, '1')}</td><td>${num(`veh.${i}.desg`, v.desg)}</td><td>${num(`veh.${i}.maxkm`, v.maxkm || 0, '0.5')}</td>
        <td><select class="input sm" data-k="veh.${i}.perfil">${Object.entries(CST_PERFIL).map(([id, l]) => `<option value="${id}" ${v.perfil === id ? 'selected' : ''}>${id === 'car' ? 'Pistas y avenidas' : 'Calles locales'}</option>`).join('')}</select></td></tr>`).join('')}</tbody></table></div>
      <p class="subtle">Velocidad promedio en la ciudad. "Máx. km": distancia a la que ya no llega ese vehículo (0 = sin límite). La mototaxi va por calles locales y no usa la vía expresa.</p></div>
    <div class="cst-sec"><h5><i data-lucide="receipt"></i> Cobro</h5>
      <div class="cst-grid">
        <label>Repartidor (S/ por hora)${num('pagoHora', c.pagoHora, '0.5')}</label>
        <label>Tiempo de entrega (min)${num('espera', c.espera, '1')}</label>
        <label>Costo fijo por pedido (S/)${num('fijo', c.fijo, '0.1')}</label>
        <label>Ganancia / margen (%)${num('margen', c.margen, '1')}</label>
        <label>Precio mínimo (S/)${num('minimo', c.minimo, '0.5')}</label>
        <label>Redondear a (S/)<select class="input sm" data-k="redondeo">${[0, 0.1, 0.5, 1].map((x) => `<option value="${x}" ${Number(c.redondeo) === x ? 'selected' : ''}>${x ? cstS(x) : 'Sin redondeo'}</option>`).join('')}</select></label>
        <label>Vehículo por defecto<select class="input sm" data-k="defVeh">${c.veh.map((v) => `<option value="${v.id}" ${c.defVeh === v.id ? 'selected' : ''}>${esc(v.name)}</option>`).join('')}</select></label>
        <label class="cst-chk"><input type="checkbox" data-k="vuelta" ${c.vuelta ? 'checked' : ''}> Cobrar también el regreso a la tienda</label>
      </div></div>
    <div class="cst-act"><button class="btn btn-sm" id="cstReset"><i data-lucide="rotate-ccw"></i> Restaurar valores sugeridos</button><span class="subtle">Los cambios se guardan solos en el proyecto.</span></div>`;
  box.querySelectorAll('[data-k]').forEach((el) => el.onchange = () => {
    const c2 = cstCfg();
    const path = el.dataset.k.split('.');
    let o = c2;
    for (let i = 0; i < path.length - 1; i++) o = o[path[i]];
    const last = path[path.length - 1];
    o[last] = el.type === 'checkbox' ? el.checked : el.tagName === 'SELECT' && !['redondeo'].includes(last) ? el.value : Math.max(0, Number(el.value) || 0);
    cstSave(c2);
    if (CST.res) cstShowRoute();
    refreshMap();
  });
  box.querySelector('#cstReset').onclick = async () => {
    if (!(await confirmDialog('Restaurar valores', 'Se reemplazarán los precios de combustible, vehículos y cobro por los valores sugeridos.', 'Restaurar'))) return;
    cstSave(JSON.parse(JSON.stringify(CST_DEF))); cstRender();
  };
}

/* ---------------- Ficha del punto ---------------- */
function cstPoiHTML(f) {
  const e = f.properties?.envio_ruta;
  if (!e || f.properties?.es_tienda) return '';
  return `<div class="d-ship route"><i data-lucide="route"></i><div><b class="d-ship-cost">${cstS(e.precio)}</b>
    <span>Envío por ruta en ${esc(e.vehiculo || '')} · ${Number(e.km).toFixed(2)} km por vía · ${cstMin(e.min || 0)}</span>
    <span>Desde ${esc(e.desde || 'la tienda')} · costo ${cstS(e.costo || 0)}${e.fecha ? ` · ${esc(e.fecha)}` : ''}</span></div>
    <button class="btn btn-sm" data-cstcalc="${f.id}">Recalcular</button></div>`;
}
function cstCalcFor(id) {
  const f = S.features.find((x) => x.id === Number(id));
  if (!f) return;
  CST.to = f.id; CST.toPt = f.geometry.coordinates; CST.tab = 'calc';
  if (f.properties?.envio_ruta?.desde_id) CST.from = f.properties.envio_ruta.desde_id;
  if (f.properties?.envio_ruta?.veh) CST.veh = f.properties.envio_ruta.veh;
  if (!CST.m) costPanel('calc');
  cstRun();
}

function cstInit() {
  if (!S.map || !S.project) return setTimeout(cstInit, 300);
  const b = $('#btnCost');
  if (b) b.onclick = () => (CST.m ? CST.m.close() : costPanel());
  S.map.on('click', cstMapClick);
}
document.addEventListener('DOMContentLoaded', () => setTimeout(cstInit, 650));
