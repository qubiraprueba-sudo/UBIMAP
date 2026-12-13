/* =========================================================
   UBIMAP — Leyenda del mapa
   Muestra solo lo que está visible ahora: rutas y sus flechas,
   nodos de unión, zonas, radios, puntos, tránsito, clasificación
   de vías y mapa de calor. Se actualiza sola al cambiar el mapa.
   ========================================================= */
const LG = { open: localStorage.getItem('ubm-legend') !== '0', html: '', img: {} };
S.lgSel = new Set(); // categorías filtradas desde la leyenda ("tipo:categoría")

/* Imagen de las flechas/vértices que dibuja core.js (makeImage) como dataURL */
function lgImg(id) {
  if (LG.img[id]) return LG.img[id];
  const im = makeImage(id);
  if (!im) return '';
  const c = document.createElement('canvas'); c.width = im.width; c.height = im.height;
  c.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(im.data), im.width, im.height), 0, 0);
  return (LG.img[id] = c.toDataURL());
}
const lgRow = (sym, label, title = '', key = '') => {
  const on = key && S.lgSel.has(key), dim = key && S.lgSel.size && !on && [...S.lgSel].some((k) => k.startsWith(key.split(':')[0] + ':'));
  return `<div class="lg-row${key ? ' lg-pick' : ''}${on ? ' on' : ''}${dim ? ' dim' : ''}"${key ? ` data-lk="${esc(key)}"` : ''} title="${esc(title || (key ? (on ? 'Clic para quitar del filtro' : 'Clic para mostrar solo esto (puedes elegir varios)') : ''))}"><span class="lg-sym">${sym}</span><span class="lg-tx">${label}</span>${on ? svgIcon('Check', 13) : ''}</div>`;
};
const lgLine = (color, dash) => `<i class="lg-line${dash ? ' dash' : ''}" style="--c:${color}"></i>`;
const lgArea = (color, dashed) => `<i class="lg-area${dashed ? ' dashed' : ''}" style="--c:${color}"></i>`;
const lgIcon = (src, w = 22) => `<img src="${src}" alt="" style="width:${w}px">`;
const lgSec = (title, rows) => rows.length ? `<section><h5>${title}</h5>${rows.join('')}</section>` : '';

function lgVisible() {
  const hidden = new Set(S.hiddenKinds);
  return S.features.filter((f) => f.visible !== false && !hidden.has(f.kind) && !hidden.has(`${f.kind}:${f.category}`) && !(S.hideLinked && isLinked(f)));
}
function lgCats(list, kind) {
  const m = new Map();
  for (const f of list) if (f.kind === kind) { const k = f.category; m.set(k, (m.get(k) || 0) + 1); }
  return [...m.entries()].map(([id, n]) => ({ cat: UBM.cat(kind, id), n })).sort((a, b) => b.n - a.n);
}

function lgBuild() {
  const vis = lgVisible(), z = S.map?.getZoom() || 0, out = [];
  // Rutas
  const routes = lgCats(vis, 'route');
  if (routes.length) {
    const rows = routes.map(({ cat, n }) => lgRow(lgLine(cat.color, cat.dash), `${esc(cat.name)} <b>${n}</b>`, '', `route:${cat.id}`));
    if (z >= 13) {
      rows.push(lgRow(lgIcon(lgImg('arrow2|w'), 26), 'Doble sentido (ida y vuelta)', 'Flecha verde sobre la ruta'));
      rows.push(lgRow(`<span class="lg-dark">${lgIcon(lgImg('arrow|w'), 14)}</span>`, 'Un solo sentido', 'Flecha blanca: sentido de circulación de la ruta'));
      rows.push(lgRow(lgIcon(lgImg('arrow|r'), 14), 'Contramano (va contra el sentido de la calle)', 'Flecha roja'));
    }
    if (z >= 14) rows.push(lgRow('<i class="lg-node"></i>', 'Nodo de unión (cruce entre rutas)'));
    out.push(lgSec('Rutas', rows));
  }
  // Zonas y radios
  const zones = lgCats(vis, 'zone').map(({ cat, n }) => lgRow(lgArea(cat.color), `${esc(cat.name)} <b>${n}</b>`, '', `zone:${cat.id}`));
  const radios = lgCats(vis, 'radius').map(({ cat, n }) => lgRow(lgArea(cat.color, true), `${esc(cat.name)} <b>${n}</b>`, '', `radius:${cat.id}`));
  out.push(lgSec('Zonas', zones.concat(radios)));
  // Puntos y notas
  const pois = lgCats(vis, 'poi').map(({ cat, n }) => lgRow(`<span class="lg-pin" style="background:${cat.color}">${svgIcon(cat.icon || KIND_SVG.poi, 11)}</span>`, `${esc(cat.name)} <b>${n}</b>`, '', `poi:${cat.id}`));
  const notes = vis.filter((f) => f.kind === 'note').length;
  if (notes) pois.push(lgRow(`<span class="lg-pin sq" style="background:#f59e0b">${svgIcon('StickyNote', 11)}</span>`, `Nota de campo <b>${notes}</b>`));
  out.push(lgSec('Puntos', pois));
  // Tránsito
  if (typeof TRF !== 'undefined' && TRF.active) {
    const rows = [];
    if (TRF.on.oneway) {
      rows.push(lgRow(lgIcon(trfIconURL('arrow'), 24), 'Calle de un solo sentido'));
      rows.push(lgRow(lgIcon(trfIconURL('arrow2'), 26), 'Calle de doble sentido'));
    }
    for (const i of TRF_ITEMS) {
      if (i.id === 'oneway' || i.id === 'mly' || !TRF.on[i.id] || !TRF_ICONS[i.id]) continue;
      rows.push(lgRow(lgIcon(trfIconURL(i.id), 18), esc(i.name), i.desc));
    }
    if (z < TRF_MINZ && rows.length) rows.push(`<p class="lg-note">Acércate para ver las señales (zoom ${TRF_MINZ}+)</p>`);
    out.push(lgSec('Tránsito', rows));
  }
  // Clasificación de vías
  if (S.roads) out.push(lgSec('Clasificación de vías', UBM.ROAD_CLASSES.map((r) => lgRow(lgLine(r.color), esc(r.name)))));
  // Calor
  if (S.heat) out.push(lgSec('Densidad de puntos', [`<div class="lg-heat"></div><div class="lg-heat-l"><span>Baja</span><span>Alta</span></div>`]));
  const ship = lgVisible().filter((f) => (f.kind === 'zone' || f.kind === 'radius') && UBM.shipCost(f) != null).sort((a, b) => UBM.shipCost(a) - UBM.shipCost(b));
  if (ship.length) out.push(lgSec('Costos de envío', ship.slice(0, 14).map((f) => lgRow(lgArea(f.color), `${esc(f.name)} <b>${UBM.money(UBM.shipCost(f))}</b>`, f.properties?.tiempo_entrega ? `Entrega: ${f.properties.tiempo_entrega}` : ''))
    .concat(ship.length > 14 ? [`<p class="lg-note">… y ${ship.length - 14} zonas más</p>`] : [])));
  if (typeof FF !== 'undefined' && FF.active && FF.data) out.push(lgSec('Afluencia estimada de personas', [
    `<div class="lg-heat lg-foot"></div><div class="lg-heat-l"><span>Poca gente</span><span>Mucha gente</span></div>`,
    `<p class="lg-note">Estimación con ${FF.n} lugares de OpenStreetMap que atraen gente: mercados, paraderos, colegios, comercios, parques… No es un conteo real.</p>`,
  ]));
  return out.join('');
}

function lgRender(force) {
  const box = $('#mapLegend');
  if (!box || !S.map) return;
  box.classList.toggle('open', LG.open);
  if (!LG.open) { if (force || !box.querySelector('.lg-head')) { box.innerHTML = lgHead(); lgBind(box); } LG.html = ''; return; }
  const body = lgBuild();
  if (!force && body === LG.html) return;
  LG.html = body;
  box.innerHTML = lgHead() + `<div class="lg-body">${body || '<p class="lg-note">Aún no hay elementos visibles en el mapa.</p>'}</div>`;
  lgBind(box);
}
function lgApply() { refreshMap(); renderList(); lgRender(true); }
/* El botón de la cabecera abre y cierra la leyenda (en ambos estados) */
function lgBind(box) {
  icons(box);
  box.querySelectorAll('[data-lk]').forEach((r) => r.onclick = (e) => {
    e.stopPropagation();
    const k = r.dataset.lk;
    S.lgSel.has(k) ? S.lgSel.delete(k) : S.lgSel.add(k);
    lgApply();
  });
  const clr = box.querySelector('.lg-clear');
  if (clr) clr.onclick = (e) => { e.stopPropagation(); S.lgSel.clear(); lgApply(); };
  box.querySelector('.lg-head').onclick = (e) => { e.stopPropagation(); LG.open = !LG.open; localStorage.setItem('ubm-legend', LG.open ? '1' : '0'); lgRender(true); };
}
const lgHead = () => `<button class="lg-head" title="${LG.open ? 'Ocultar' : 'Mostrar'} la leyenda"><i data-lucide="list"></i><span>Leyenda</span>${S.lgSel.size ? `<em class="lg-cnt" title="Categorías filtradas">${S.lgSel.size}</em>` : ''}<i data-lucide="${LG.open ? 'chevron-down' : 'chevron-up'}" class="lg-chev"></i></button>`
  + (LG.open && S.lgSel.size ? `<div class="lg-filter"><i data-lucide="filter"></i><span>Mostrando solo lo marcado</span><button class="lg-clear">Mostrar todo</button></div>` : '');

function lgInit() {
  if (!S.map) return setTimeout(lgInit, 300);
  const wrap = document.querySelector('.map-wrap');
  if (!$('#mapLegend')) wrap.insertAdjacentHTML('beforeend', '<div class="map-legend" id="mapLegend"></div>');
  // La leyenda de clasificación vial queda integrada aquí
  const old = $('#roadLegend'); if (old) old.style.display = 'none';
  let t = null;
  const later = () => { clearTimeout(t); t = setTimeout(() => lgRender(), 150); };
  S.map.on('idle', later);
  S.map.on('zoomend', later);
  document.addEventListener('click', later, true);
  lgRender(true);
}
document.addEventListener('DOMContentLoaded', () => setTimeout(lgInit, 500));
