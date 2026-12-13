/* =========================================================
   UBIMAP — Dividir una ruta en tramos
   Clic sobre la ruta: se parte en dos tramos que comparten el punto
   de corte (siguen unidos por un nodo). Cada tramo puede tener su
   categoría, p. ej. "Calle sin asfaltar" (arena) y la pista asfaltada.
   ========================================================= */
const SPL = { f: null, near: null };

const splLines = (g) => g.type === 'LineString' ? [g.coordinates] : g.type === 'MultiLineString' ? g.coordinates : [];

/* Punto de la ruta más cercano al cursor: { li, idx, pt, d (m) } */
function splNearest(f, lngLat) {
  let best = null;
  splLines(f.geometry).forEach((c, li) => {
    if (c.length < 2) return;
    const n = turf.nearestPointOnLine(turf.lineString(c), [lngLat.lng, lngLat.lat], { units: 'meters' });
    if (!best || n.properties.dist < best.d) best = { li, idx: n.properties.index, pt: n.geometry.coordinates.map((v) => +v.toFixed(7)), d: n.properties.dist };
  });
  return best;
}

/* Parte la geometría en dos en el punto dado */
function splCut(f, n) {
  const lines = splLines(f.geometry);
  const c = lines[n.li];
  const same = (a, b) => Math.abs(a[0] - b[0]) < 1e-7 && Math.abs(a[1] - b[1]) < 1e-7;
  const head = c.slice(0, n.idx + 1), tail = c.slice(n.idx + 1);
  const A = same(head[head.length - 1], n.pt) ? head : head.concat([n.pt]);
  const B = tail.length && same(tail[0], n.pt) ? tail : [n.pt].concat(tail);
  const partA = lines.slice(0, n.li).concat([A]).filter((l) => l.length > 1);
  const partB = [B].concat(lines.slice(n.li + 1)).filter((l) => l.length > 1);
  const geom = (ls) => ls.length === 1 ? { type: 'LineString', coordinates: ls[0] } : { type: 'MultiLineString', coordinates: ls };
  if (!partA.length || !partB.length) return null;
  const gA = geom(partA), gB = geom(partB);
  if (turf.length(gA, { units: 'meters' }) < 2 || turf.length(gB, { units: 'meters' }) < 2) return null;
  return [gA, gB];
}

function splStart(f) {
  if (!f || f.kind !== 'route') return;
  setTool('split');
  SPL.f = f; SPL.near = null;
  zoomTo(f);
  renderHint(`<i data-lucide="scissors"></i><span>Haz clic sobre <b>${esc(f.name)}</b> donde cambia la pista (p. ej. donde termina la arena). Los dos tramos quedan unidos.</span><kbd>Esc</kbd><button class="btn btn-sm" id="hintCancel">Cancelar</button>`);
  $('#hintCancel').onclick = () => setTool('select');
}

function splMove(e) {
  if (S.tool !== 'split' || !SPL.f) return;
  const n = splNearest(SPL.f, e.lngLat);
  const px = n && S.map.project(n.pt), ok = n && Math.hypot(px.x - e.point.x, px.y - e.point.y) < 40;
  SPL.near = ok ? n : null;
  setTemp([{ type: 'Feature', geometry: SPL.f.geometry, properties: { color: '#f97316' } }]
    .concat(ok ? [{ type: 'Feature', geometry: { type: 'Point', coordinates: n.pt }, properties: { label: '✂ Cortar aquí' } }] : []));
  S.map.getCanvas().style.cursor = ok ? 'copy' : 'crosshair';
}

async function splClick(e) {
  if (S.tool !== 'split' || !SPL.f) return;
  splMove(e);
  if (!SPL.near) return toast('Haz clic más cerca de la ruta resaltada', 'info');
  const f = SPL.f, parts = splCut(f, SPL.near);
  if (!parts) return toast('Ese punto está en el extremo de la ruta. Elige un punto más adentro.', 'info');
  splDialog(f, parts, SPL.near.pt);
}

/* Diálogo: categoría de cada tramo y guardado */
function splDialog(f, [gA, gB], pt) {
  const cats = UBM.CATS.route;
  const base = f.name.replace(/ \(tramo \d+\)$/, '');
  const used = S.features.filter((x) => x.kind === 'route' && x.name.replace(/ \(tramo \d+\)$/, '') === base)
    .map((x) => +(/ \(tramo (\d+)\)$/.exec(x.name)?.[1] || 0));
  const hasTramo = / \(tramo \d+\)$/.test(f.name);
  const nameA = hasTramo ? f.name : `${base} (tramo 1)`;
  const nameB = `${base} (tramo ${Math.max(1, ...used) + 1})`;
  const lenA = turf.length(gA, { units: 'meters' }), lenB = turf.length(gB, { units: 'meters' });
  const sel = (id, cur) => `<select class="input" id="${id}">${cats.map((c) => `<option value="${c.id}" ${c.id === cur ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}</select>`;
  const mid = (g) => { const L = turf.length(g, { units: 'meters' }); return turf.along(g.type === 'LineString' ? g : turf.lineString(g.coordinates[0]), L / 2, { units: 'meters' }).geometry; };
  const prev = () => setTemp([
    { type: 'Feature', geometry: gA, properties: { color: UBM.cat('route', m.el.querySelector('#spA').value).color } },
    { type: 'Feature', geometry: gB, properties: { color: UBM.cat('route', m.el.querySelector('#spB').value).color } },
    { type: 'Feature', geometry: mid(gA), properties: { label: 'Tramo 1', hide: 1 } },
    { type: 'Feature', geometry: mid(gB), properties: { label: 'Tramo 2', hide: 1 } },
    { type: 'Feature', geometry: { type: 'Point', coordinates: pt }, properties: { label: '✂' } },
  ]);
  const m = openModal({
    title: 'Dividir ruta', subtitle: 'Los dos tramos quedan unidos en el punto de corte. Elige el tipo de pista de cada uno.',
    body: `
      <div class="field"><label>Tramo 1 · ${fmtDist(lenA)} <span class="subtle" style="font-weight:400">(desde el inicio de la ruta)</span></label>
        <input class="input" id="spNA" maxlength="200" value="${esc(nameA)}" style="margin-bottom:6px">${sel('spA', f.category)}</div>
      <div class="field"><label>Tramo 2 · ${fmtDist(lenB)} <span class="subtle" style="font-weight:400">(hasta el final)</span></label>
        <input class="input" id="spNB" maxlength="200" value="${esc(nameB)}" style="margin-bottom:6px">${sel('spB', f.category === 'sinasfaltar' ? 'recorrido' : 'sinasfaltar')}</div>
      <p class="subtle" style="font-size:12px;margin:0">Consejo: usa <b>Calle sin asfaltar</b> para la arena o tierra y otra categoría para la pista asfaltada.</p>`,
    foot: '<button class="btn" data-close>Cancelar</button><button class="btn btn-primary" id="spOk"><i data-lucide="scissors"></i> Dividir</button>',
    onClose: () => { if (S.tool === 'split') splMoveReset(); },
  });
  // Panel flotante sin fondo oscuro: el mapa queda visible para ver cómo quedarán los tramos
  m.el.classList.add('mfloat');
  try { S.map.fitBounds(turf.bbox(f.geometry), { padding: { top: 90, bottom: 90, left: 90, right: 440 }, maxZoom: 18.5 }); } catch (e) { /* */ }
  m.el.querySelectorAll('select').forEach((s) => s.onchange = prev);
  prev();
  m.el.querySelector('#spOk').onclick = async () => {
    const cA = m.el.querySelector('#spA').value, cB = m.el.querySelector('#spB').value;
    const props = (g) => ({ ...(f.properties || {}), length_m: Math.round(turf.length(g, { units: 'meters' })) });
    m.el.querySelector('#spOk').disabled = true;
    try {
      saving(true);
      const nb = await API.post(`/projects/${PID}/features`, {
        kind: 'route', category: cB, name: m.el.querySelector('#spNB').value.trim() || nameB, description: f.description || '',
        color: UBM.cat('route', cB).color, geometry: gB, properties: props(gB), visible: f.visible !== false,
      });
      const upd = await API.put(`/projects/${PID}/features/${f.id}`, {
        name: m.el.querySelector('#spNA').value.trim() || nameA, category: cA, color: UBM.cat('route', cA).color, geometry: gA, properties: props(gA),
      });
      Object.assign(f, upd);
      S.features.push(nb);
      m.close();
      setTool('select');
      refreshMap(); renderList(); renderAnalysis();
      select(nb.id);
      toast('Ruta dividida en 2 tramos unidos', 'success');
    } catch (e) { toast(e.message, 'error'); m.el.querySelector('#spOk').disabled = false; } finally { saving(false); }
  };
}
function splMoveReset() { SPL.near = null; if (SPL.f) setTemp([{ type: 'Feature', geometry: SPL.f.geometry, properties: { color: '#f97316' } }]); }

function splInit() {
  if (!S.map) return setTimeout(splInit, 300);
  S.map.on('mousemove', splMove);
  S.map.on('click', splClick);
}
document.addEventListener('DOMContentLoaded', () => setTimeout(splInit, 500));
