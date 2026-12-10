/* Utilidades compartidas: API, toasts, modales, iconos */
const API = {
  async req(method, url, body) {
    const res = await fetch('/api' + url, {
      method,
      headers: body !== undefined ? { 'Content-Type': 'application/json' } : {},
      body: body !== undefined ? JSON.stringify(body) : undefined,
      credentials: 'same-origin',
    });
    if (res.status === 401 && !url.startsWith('/auth/login')) {
      location.href = '/login';
      throw new Error('Sesión expirada');
    }
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || `Error ${res.status}`);
    return data;
  },
  get: (u) => API.req('GET', u),
  post: (u, b) => API.req('POST', u, b ?? {}),
  put: (u, b) => API.req('PUT', u, b ?? {}),
  del: (u) => API.req('DELETE', u),
};

function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function icons(root) {
  if (window.lucide) lucide.createIcons({ icons: lucide.icons, root: root || document });
}

function toast(msg, type = 'info', ms = 3200) {
  let box = document.getElementById('toasts');
  if (!box) { box = document.createElement('div'); box.id = 'toasts'; document.body.appendChild(box); }
  const ic = { success: 'circle-check', error: 'circle-alert', info: 'info' }[type] || 'info';
  const el = document.createElement('div');
  el.className = `toast ${type}`;
  el.innerHTML = `<i data-lucide="${ic}"></i><span>${esc(msg)}</span>`;
  box.appendChild(el);
  icons(el);
  setTimeout(() => { el.style.transition = 'opacity .22s ease, transform .22s ease'; el.style.opacity = '0'; el.style.transform = 'translateY(6px)'; setTimeout(() => el.remove(), 240); }, ms);
}

/* Modal simple: devuelve { el, close } */
function openModal({ title, subtitle = '', body = '', foot = '', size = '' , onClose }) {
  const bd = document.createElement('div');
  bd.className = 'modal-backdrop';
  bd.innerHTML = `
    <div class="modal ${size}" role="dialog" aria-modal="true">
      <div class="modal-head">
        <div><h3>${esc(title)}</h3>${subtitle ? `<p>${esc(subtitle)}</p>` : ''}</div>
        <button class="btn btn-ghost btn-sm btn-icon" data-close aria-label="Cerrar"><i data-lucide="x"></i></button>
      </div>
      <div class="modal-body">${body}</div>
      ${foot ? `<div class="modal-foot">${foot}</div>` : ''}
    </div>`;
  document.body.appendChild(bd);
  icons(bd);
  const close = () => { bd.remove(); document.removeEventListener('keydown', onKey); onClose && onClose(); };
  const onKey = (e) => { if (e.key === 'Escape' && [...document.querySelectorAll('.modal-backdrop')].pop() === bd) close(); };
  document.addEventListener('keydown', onKey);
  bd.addEventListener('mousedown', (e) => { if (e.target === bd) close(); });
  bd.querySelectorAll('[data-close]').forEach((b) => b.addEventListener('click', close));
  const first = bd.querySelector('input, textarea, select');
  if (first) setTimeout(() => first.focus(), 50);
  return { el: bd, close };
}

function confirmDialog(title, message, okLabel = 'Eliminar') {
  return new Promise((resolve) => {
    let done = false;
    const m = openModal({
      title, body: `<p class="muted" style="margin:0">${esc(message)}</p>`,
      foot: `<button class="btn" data-close>Cancelar</button><button class="btn btn-primary" data-ok style="background:var(--danger);border-color:var(--danger)">${esc(okLabel)}</button>`,
      onClose: () => { if (!done) resolve(false); },
    });
    m.el.querySelector('[data-ok]').onclick = () => { done = true; m.close(); resolve(true); };
  });
}

function fmtDate(d) {
  return new Date(d).toLocaleDateString('es-PE', { day: '2-digit', month: 'short', year: 'numeric' });
}
function fmtDateTime(d) {
  return new Date(d).toLocaleString('es-PE', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });
}
function fmtDist(m) {
  return m >= 1000 ? `${(m / 1000).toLocaleString('es-PE', { maximumFractionDigits: 2 })} km` : `${Math.round(m)} m`;
}
function fmtArea(m2) {
  if (m2 >= 1e6) return `${(m2 / 1e6).toLocaleString('es-PE', { maximumFractionDigits: 2 })} km²`;
  if (m2 >= 1e4) return `${(m2 / 1e4).toLocaleString('es-PE', { maximumFractionDigits: 2 })} ha`;
  return `${Math.round(m2).toLocaleString('es-PE')} m²`;
}

/* Búsqueda de direcciones (OpenStreetMap Nominatim) */
async function geocode(q) {
  const url = `https://nominatim.openstreetmap.org/search?format=jsonv2&limit=6&accept-language=es&q=${encodeURIComponent(q)}`;
  const r = await fetch(url);
  if (!r.ok) throw new Error('No se pudo buscar la dirección');
  return r.json();
}
async function reverseGeocode(lng, lat) {
  try {
    const r = await fetch(`https://nominatim.openstreetmap.org/reverse?format=jsonv2&accept-language=es&lat=${lat}&lon=${lng}&zoom=18`);
    if (!r.ok) return null;
    return r.json();
  } catch { return null; }
}

function debounce(fn, ms) {
  let t;
  return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); };
}

/* Estilos base reutilizables (mapa de selección del dashboard y editor) */
const GLYPHS = 'https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf';
function rasterStyle(tiles, attribution, maxzoom = 19, extra = []) {
  return {
    version: 8,
    glyphs: GLYPHS,
    sources: {
      base: { type: 'raster', tiles, tileSize: 256, attribution, maxzoom },
      ...Object.fromEntries(extra.map((e, i) => [`extra${i}`, { type: 'raster', tiles: e, tileSize: 256, maxzoom }])),
    },
    layers: [
      { id: 'base', type: 'raster', source: 'base' },
      ...extra.map((e, i) => ({ id: `extra${i}`, type: 'raster', source: `extra${i}` })),
    ],
  };
}
