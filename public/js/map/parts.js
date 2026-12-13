/* =========================================================
   UBIMAP — Rutas por partes (discontinuas)
   Una misma ruta puede tener varios tramos separados, con huecos
   entre ellos (MultiLineString). Se agregan dibujando y se quitan
   haciendo clic sobre el tramo.
   ========================================================= */
const PRT = { f: null, mode: null, hover: null, parts: [], cut: false, finish: false };
DRAW_MODE.route_part = 'draw_line_string';

const prtLines = (g) => g.type === 'LineString' ? [g.coordinates] : g.type === 'MultiLineString' ? g.coordinates : [];
const prtGeom = (ls) => ls.length === 1 ? { type: 'LineString', coordinates: ls[0] } : { type: 'MultiLineString', coordinates: ls };

function prtHint() {
  const f = PRT.f, n = prtLines(f.geometry).length;
  if (PRT.mode === 'add') {
    renderHint(`<i data-lucide="spline"></i><span>Dibuja otro tramo de <b>${esc(f.name)}</b> (puede estar separado). Doble clic o <kbd>Enter</kbd> para terminar el tramo · <b>${n}</b> tramo${n === 1 ? '' : 's'}</span><button class="btn btn-sm btn-primary" id="prtDone"><i data-lucide="check"></i> Terminar</button>`);
  } else {
    renderHint(`<i data-lucide="eraser"></i><span>Haz clic sobre el tramo de <b>${esc(f.name)}</b> que quieres quitar · <b>${n}</b> tramos</span><button class="btn btn-sm" id="prtDone">Terminar</button>`);
  }
  $('#prtDone').onclick = prtEnd;
}

/* Agregar tramos: entra en modo dibujo y cada línea se suma a la ruta */
function prtStart(f) {
  if (!f || f.kind !== 'route') return;
  setTool('route_part');
  PRT.f = f; PRT.mode = 'add';
  prtHint();
}
async function prtAdd(geom) {
  const f = PRT.f;
  try { S.draw.deleteAll(); } catch (e) { /* */ }
  if (!f || geom.type !== 'LineString' || geom.coordinates.length < 2) return;
  const snap = rsSnapGeometry(geom, f.id);
  const lines = prtLines(f.geometry).concat(prtLines(snap.geom));
  const g = prtGeom(lines);
  const ok = await updateFeature(f, { geometry: g, properties: { ...(f.properties || {}), length_m: Math.round(turf.length(g, { units: 'meters' })) } }, true);
  if (ok) {
    if (snap.links?.length) await rsApplyLinks(snap.links);
    toast(`Tramo agregado · ${lines.length} tramos en "${f.name}"`, 'success', 2500);
  }
  if (S.tool === 'route_part') { try { S.draw.changeMode('draw_line_string'); } catch (e) { /* */ } prtHint(); }
}

/* ---- Cortar el tramo mientras se dibuja una ruta nueva ----
   El tramo en curso se guarda aparte (se ve en naranja) y el dibujo
   sigue: el siguiente clic empieza otro tramo, sin línea de unión. */
function prtShowParts() {
  setTemp(PRT.parts.map((c) => ({ type: 'Feature', geometry: { type: 'LineString', coordinates: c }, properties: { color: '#f97316' } })));
  renderHint();
}
function prtCutDrawing() {
  if (S.tool !== 'route') return;
  const n = PRT.parts.length;
  PRT.cut = true;
  try { S.draw.changeMode('draw_line_string'); } catch (e) { /* */ } // cierra el tramo en curso (dispara draw.create) y empieza otro
  PRT.cut = false;
  if (PRT.parts.length === n) return toast('Primero dibuja al menos 2 puntos del tramo', 'info');
  toast(`Tramo ${PRT.parts.length} listo. Haz clic donde empieza el siguiente tramo`, 'success', 2500);
}
function prtFinishDrawing() {
  if (S.tool !== 'route') return;
  PRT.finish = true;
  try { S.draw.changeMode('simple_select'); } catch (e) { /* */ } // si hay un tramo en curso válido, entra por draw.create
  PRT.finish = false;
  if (PRT.parts.length) prtSaveParts([]); // no había tramo en curso
}
/* Devuelve true si el draw.create lo manejó este módulo */
function prtDrawCreate(f) {
  const c = f.geometry?.coordinates;
  if (PRT.cut) {
    if (c?.length > 1) PRT.parts.push(c);
    setTimeout(() => { try { S.draw.delete(f.id); } catch (e) { /* */ } prtShowParts(); }, 0);
    return true;
  }
  if (!PRT.parts.length) return false;
  setTimeout(() => { try { S.draw.delete(f.id); } catch (e) { /* */ } }, 0);
  prtSaveParts(c?.length > 1 ? [c] : []);
  return true;
}
function prtSaveParts(extra) {
  const lines = PRT.parts.concat(extra);
  PRT.parts = [];
  if (!lines.length) return;
  const geom = prtGeom(lines);
  createDialog('route', geom, {}, () => { try { S.draw.deleteAll(); } catch (e) { /* */ } setTool('select'); });
}

/* Tras crear una ruta: ofrecer seguir con un tramo separado */
function prtOffer(f) {
  renderHint(`<i data-lucide="check"></i><span><b>${esc(f.name)}</b> guardada. ¿La ruta sigue más allá de un hueco?</span><button class="btn btn-sm btn-primary" id="prtMore"><i data-lucide="spline"></i> Agregar tramo separado</button><button class="btn btn-sm" id="prtNo">Listo</button>`);
  $('#prtMore').onclick = () => prtStart(f);
  $('#prtNo').onclick = () => renderHint();
  clearTimeout(PRT.offerT);
  PRT.offerT = setTimeout(() => { if (S.tool === 'select' && $('#prtMore')) renderHint(); }, 12000);
}

/* Quitar tramos: clic sobre uno de los tramos de la ruta */
function prtRemoveStart(f) {
  if (prtLines(f.geometry).length < 2) return toast('La ruta tiene un solo tramo', 'info');
  setTool('route_part_rm');
  PRT.f = f; PRT.mode = 'rm'; PRT.hover = null;
  zoomTo(f);
  prtHint();
}
function prtPick(e) {
  const f = PRT.f; let best = null;
  prtLines(f.geometry).forEach((c, i) => {
    const n = turf.nearestPointOnLine(turf.lineString(c), [e.lngLat.lng, e.lngLat.lat]);
    const px = S.map.project(n.geometry.coordinates), d = Math.hypot(px.x - e.point.x, px.y - e.point.y);
    if (d < 30 && (!best || d < best.d)) best = { i, d };
  });
  return best;
}
function prtMove(e) {
  if (S.tool !== 'route_part_rm' || !PRT.f) return;
  const b = prtPick(e), lines = prtLines(PRT.f.geometry);
  PRT.hover = b ? b.i : null;
  setTemp(b ? [{ type: 'Feature', geometry: { type: 'LineString', coordinates: lines[b.i] }, properties: { color: '#dc2626' } }] : []);
  S.map.getCanvas().style.cursor = b ? 'pointer' : 'crosshair';
}
async function prtClick(e) {
  if (S.tool !== 'route_part_rm' || !PRT.f) return;
  const b = prtPick(e);
  if (!b) return toast('Haz clic sobre uno de los tramos de la ruta', 'info');
  const f = PRT.f, lines = prtLines(f.geometry);
  const len = turf.length(turf.lineString(lines[b.i]), { units: 'meters' });
  if (!(await confirmDialog('Quitar tramo', `¿Quitar este tramo de ${fmtDist(len)} de "${f.name}"? Los demás tramos se conservan.`, 'Quitar tramo'))) return;
  const rest = lines.filter((_, i) => i !== b.i), g = prtGeom(rest);
  await updateFeature(f, { geometry: g, properties: { ...(f.properties || {}), length_m: Math.round(turf.length(g, { units: 'meters' })) } }, true);
  setTemp([]);
  toast(`Tramo quitado · quedan ${rest.length}`, 'success');
  if (rest.length < 2) prtEnd(); else prtHint();
}

function prtEnd() {
  const id = PRT.f?.id;
  PRT.f = null; PRT.mode = null;
  setTool('select');
  if (id) select(id);
}

function prtInit() {
  if (!S.map) return setTimeout(prtInit, 300);
  S.map.on('mousemove', prtMove);
  S.map.on('click', prtClick);
}
document.addEventListener('DOMContentLoaded', () => setTimeout(prtInit, 500));
