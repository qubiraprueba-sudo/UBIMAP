/* =========================================================
   UBIMAP — Panel de vista 3D
   Ejes X (Este), Y (Norte), Z (Altura), vistas rápidas, rotación,
   inclinación, órbita automática y ajustes de detalle.
   ========================================================= */
const V3 = {
  cfg: { ...UBM.V3_DEFAULT, ...JSON.parse(localStorage.getItem('ubm-v3') || '{}') },
  orbit: null,
  open: true,
};
const AX = { x: '#e5484d', y: '#30a46c', z: '#3e63dd' };

function v3Save() { localStorage.setItem('ubm-v3', JSON.stringify(V3.cfg)); }
function v3Apply() { if (S.is3d) UBM.set3D(S.map, true, V3.cfg); v3Save(); }

/* Vistas: cámara mirando a lo largo de un eje */
const VIEWS = {
  z: { bearing: 0, pitch: 0, label: 'Planta (eje Z)' },
  y: { bearing: 0, pitch: 78, label: 'Frente: mirando al Norte (eje Y)' },
  '-y': { bearing: 180, pitch: 78, label: 'Posterior: mirando al Sur (−Y)' },
  x: { bearing: 90, pitch: 78, label: 'Lateral: mirando al Este (eje X)' },
  '-x': { bearing: -90, pitch: 78, label: 'Lateral: mirando al Oeste (−X)' },
  iso: { bearing: -45, pitch: 60, label: 'Isométrica' },
};
function v3View(k) {
  v3StopOrbit();
  const v = VIEWS[k];
  S.map.easeTo({ bearing: v.bearing, pitch: v.pitch, duration: 1100 });
}

function v3Panel() {
  let el = $('#v3');
  if (!el) {
    el = document.createElement('div');
    el.id = 'v3'; el.className = 'v3';
    document.querySelector('.map-wrap').appendChild(el);
  }
  const c = V3.cfg;
  el.innerHTML = `
    <div class="v3-head">
      <i data-lucide="box"></i><b>Vista 3D</b>
      <button class="v3-ic" id="v3Min" title="${V3.open ? 'Minimizar' : 'Mostrar'}"><i data-lucide="${V3.open ? 'chevron-up' : 'chevron-down'}"></i></button>
    </div>
    <div class="v3-body" ${V3.open ? '' : 'hidden'}>
      <div class="v3-gizmo-row">
        <svg id="v3Gizmo" viewBox="-60 -60 120 120" width="118" height="118" aria-label="Ejes X Y Z"></svg>
        <div class="v3-read">
          <div><span>Rotación</span><b id="v3B">0°</b></div>
          <div><span>Inclinación</span><b id="v3P">0°</b></div>
          <div><span>Mira hacia</span><b id="v3Dir">N</b></div>
          <div><span>Altitud</span><b id="v3E">—</b></div>
        </div>
      </div>
      <div class="v3-views">
        <button data-v="z" title="${VIEWS.z.label}"><b style="color:${AX.z}">Z</b>Planta</button>
        <button data-v="y" title="${VIEWS.y.label}"><b style="color:${AX.y}">Y</b>Frente</button>
        <button data-v="x" title="${VIEWS.x.label}"><b style="color:${AX.x}">X</b>Lateral</button>
        <button data-v="-y" title="${VIEWS['-y'].label}"><b style="color:${AX.y}">−Y</b>Posterior</button>
        <button data-v="-x" title="${VIEWS['-x'].label}"><b style="color:${AX.x}">−X</b>Lateral</button>
        <button data-v="iso" title="${VIEWS.iso.label}"><i data-lucide="box"></i>Iso</button>
      </div>
      <div class="v3-rot">
        <button class="v3-ic" id="v3L" title="Girar a la izquierda 15° (Q)"><i data-lucide="rotate-ccw"></i></button>
        <button class="v3-ic" id="v3Orbit" title="Orbitar automáticamente alrededor del centro"><i data-lucide="${V3.orbit ? 'pause' : 'orbit'}"></i></button>
        <button class="v3-ic" id="v3R" title="Girar a la derecha 15° (E)"><i data-lucide="rotate-cw"></i></button>
        <button class="v3-ic" id="v3Up" title="Más inclinación (W)"><i data-lucide="arrow-up-from-line"></i></button>
        <button class="v3-ic" id="v3Dn" title="Menos inclinación (S)"><i data-lucide="arrow-down-to-line"></i></button>
        <button class="v3-ic" id="v3N" title="Norte arriba"><i data-lucide="compass"></i></button>
      </div>
      <label class="v3-sl"><span>Rotación (eje Z)</span><input type="range" id="v3sB" min="-180" max="180" step="1"></label>
      <label class="v3-sl"><span>Inclinación (eje X)</span><input type="range" id="v3sP" min="0" max="85" step="1"></label>
      <div class="v3-sep">Detalle</div>
      <label class="v3-sl"><span>Relieve ×<b id="v3vE">${c.exag}</b></span><input type="range" id="v3sE" min="0" max="4" step="0.1" value="${c.exag}"></label>
      <label class="v3-sl"><span>Altura edificios ×<b id="v3vH">${c.bScale}</b></span><input type="range" id="v3sH" min="0.5" max="4" step="0.1" value="${c.bScale}"></label>
      <label class="v3-sl"><span>Altura zonas ×<b id="v3vZ">${c.zScale}</b></span><input type="range" id="v3sZ" min="0" max="6" step="0.25" value="${c.zScale}"></label>
      <label class="v3-sl"><span>Dirección del sol <b id="v3vL">${c.light}°</b></span><input type="range" id="v3sL" min="0" max="359" step="1" value="${c.light}"></label>
      <div class="v3-tg">
        <label><input type="checkbox" id="v3tB" ${c.buildings ? 'checked' : ''}> Edificios</label>
        <label><input type="checkbox" id="v3tS" ${c.shade ? 'checked' : ''}> Sombreado</label>
        <label><input type="checkbox" id="v3tK" ${c.sky ? 'checked' : ''}> Cielo</label>
      </div>
      <label class="v3-sl"><span>Color de edificios</span>
        <select id="v3Pal"><option value="altura">Por altura</option><option value="tipo">Por tipo de uso</option><option value="neutro">Neutro</option></select></label>
      <p class="v3-help"><kbd>Clic der.</kbd> + arrastrar: rotar e inclinar · <kbd>Ctrl</kbd> + arrastrar también · <kbd>Q</kbd>/<kbd>E</kbd> girar · <kbd>W</kbd>/<kbd>S</kbd> inclinar</p>
    </div>`;
  icons(el);
  el.querySelector('#v3Pal').value = c.palette;
  el.querySelector('#v3Min').onclick = () => { V3.open = !V3.open; v3Panel(); };
  el.querySelectorAll('[data-v]').forEach((b) => b.onclick = () => v3View(b.dataset.v));
  const rot = (d) => { v3StopOrbit(); S.map.easeTo({ bearing: S.map.getBearing() + d, duration: 400 }); };
  const tilt = (d) => { v3StopOrbit(); S.map.easeTo({ pitch: Math.max(0, Math.min(85, S.map.getPitch() + d)), duration: 400 }); };
  V3.rot = rot; V3.tilt = tilt;
  el.querySelector('#v3L').onclick = () => rot(-15);
  el.querySelector('#v3R').onclick = () => rot(15);
  el.querySelector('#v3Up').onclick = () => tilt(10);
  el.querySelector('#v3Dn').onclick = () => tilt(-10);
  el.querySelector('#v3N').onclick = () => { v3StopOrbit(); S.map.easeTo({ bearing: 0, duration: 600 }); };
  el.querySelector('#v3Orbit').onclick = () => (V3.orbit ? v3StopOrbit() : v3StartOrbit());
  el.querySelector('#v3sB').oninput = (e) => { v3StopOrbit(); S.map.setBearing(+e.target.value); };
  el.querySelector('#v3sP').oninput = (e) => { v3StopOrbit(); S.map.setPitch(+e.target.value); };
  const num = (id, key, lbl, suffix = '') => el.querySelector(id).oninput = (e) => {
    c[key] = +e.target.value; el.querySelector(lbl).textContent = c[key] + suffix; v3Apply();
  };
  num('#v3sE', 'exag', '#v3vE'); num('#v3sH', 'bScale', '#v3vH'); num('#v3sZ', 'zScale', '#v3vZ'); num('#v3sL', 'light', '#v3vL', '°');
  const tog = (id, key) => el.querySelector(id).onchange = (e) => { c[key] = e.target.checked; v3Apply(); };
  tog('#v3tB', 'buildings'); tog('#v3tS', 'shade'); tog('#v3tK', 'sky');
  el.querySelector('#v3Pal').onchange = (e) => { c.palette = e.target.value; v3Apply(); };
  el.classList.toggle('hidden', !S.is3d);
  v3Update();
}

/* Gizmo: proyecta los ejes del mundo según rotación e inclinación de la cámara */
function v3Update() {
  const g = $('#v3Gizmo');
  if (!g || !S.map) return;
  const b = (S.map.getBearing() * Math.PI) / 180, p = (S.map.getPitch() * Math.PI) / 180;
  const proj = ([e, n, u]) => {
    const x = e * Math.cos(b) - n * Math.sin(b);
    const y = e * Math.sin(b) + n * Math.cos(b);
    return { sx: x, sy: -(y * Math.cos(p) + u * Math.sin(p)), depth: y * Math.sin(p) - u * Math.cos(p) };
  };
  const L = 42;
  const axes = [
    { k: 'x', v: [1, 0, 0], c: AX.x, t: 'X', sub: 'E' }, { k: '-x', v: [-1, 0, 0], c: AX.x, t: '', neg: true },
    { k: 'y', v: [0, 1, 0], c: AX.y, t: 'Y', sub: 'N' }, { k: '-y', v: [0, -1, 0], c: AX.y, t: '', neg: true },
    { k: 'z', v: [0, 0, 1], c: AX.z, t: 'Z', sub: '↑' },
  ].map((a) => ({ ...a, ...proj(a.v) })).sort((a, b2) => b2.depth - a.depth);
  g.innerHTML = '<circle r="57" fill="rgba(255,255,255,.04)" stroke="rgba(255,255,255,.12)"/>' + axes.map((a) => {
    const x = a.sx * L, y = a.sy * L;
    if (a.neg) return `<line x1="0" y1="0" x2="${x}" y2="${y}" stroke="${a.c}" stroke-width="2" opacity=".35" stroke-dasharray="3 3"/><circle cx="${x}" cy="${y}" r="5" fill="#0b1424" stroke="${a.c}" stroke-width="1.5" opacity=".7" data-v="${a.k}" style="cursor:pointer"><title>Ver desde ${a.k.toUpperCase()}</title></circle>`;
    return `<line x1="0" y1="0" x2="${x}" y2="${y}" stroke="${a.c}" stroke-width="3" stroke-linecap="round"/>
      <g data-v="${a.k}" style="cursor:pointer"><title>${VIEWS[a.k].label}</title><circle cx="${x}" cy="${y}" r="10" fill="${a.c}"/>
      <text x="${x}" y="${y + 4}" text-anchor="middle" font-size="11" font-weight="700" fill="#fff" font-family="Inter,sans-serif">${a.t}</text></g>`;
  }).join('') + '<circle r="3" fill="#fff"/>';
  g.querySelectorAll('[data-v]').forEach((n) => n.onclick = () => v3View(n.dataset.v));
  const bd = ((S.map.getBearing() % 360) + 360) % 360;
  $('#v3B').textContent = `${Math.round(S.map.getBearing())}°`;
  $('#v3P').textContent = `${Math.round(S.map.getPitch())}°`;
  $('#v3Dir').textContent = ['N', 'NE', 'E', 'SE', 'S', 'SO', 'O', 'NO'][Math.round(bd / 45) % 8];
  const sb = $('#v3sB'), sp = $('#v3sP');
  if (document.activeElement !== sb) sb.value = Math.round(S.map.getBearing());
  if (document.activeElement !== sp) sp.value = Math.round(S.map.getPitch());
}
function v3Elev() {
  const e = $('#v3E'); if (!e) return;
  const z = UBM.elevation(S.map, S.map.getCenter());
  e.textContent = z == null ? '—' : `${Math.round(z)} m`;
}

function v3StartOrbit() {
  V3.orbit = true;
  let last = performance.now();
  const step = (t) => {
    if (!V3.orbit) return;
    S.map.setBearing(S.map.getBearing() + ((t - last) / 1000) * 8);
    last = t; requestAnimationFrame(step);
  };
  if (S.map.getPitch() < 30) S.map.easeTo({ pitch: 60, duration: 600 });
  requestAnimationFrame(step);
  const b = $('#v3Orbit'); if (b) { b.innerHTML = '<i data-lucide="pause"></i>'; b.classList.add('on'); icons(b); }
}
function v3StopOrbit() {
  if (!V3.orbit) return;
  V3.orbit = false;
  const b = $('#v3Orbit'); if (b) { b.innerHTML = '<i data-lucide="orbit"></i>'; b.classList.remove('on'); icons(b); }
}

/* ---------- Rotación en 2D: dial que se arrastra, botones y deslizador ---------- */
function r2Panel() {
  let el = $('#r2');
  if (!el) {
    el = document.createElement('div');
    el.id = 'r2'; el.className = 'r2';
    document.querySelector('.map-wrap').appendChild(el);
  }
  el.innerHTML = `
    <div class="r2-dial" id="r2Dial" title="Arrastra en círculo para rotar el mapa · doble clic: norte arriba">
      <svg viewBox="-50 -50 100 100" width="84" height="84">
        <circle r="46" fill="rgba(255,255,255,.05)" stroke="rgba(255,255,255,.18)"/>
        <g id="r2Ticks"></g>
        <g id="r2Needle"><path d="M0 -36 L7 0 L0 -6 L-7 0 Z" fill="#e5484d"/><path d="M0 36 L7 0 L0 6 L-7 0 Z" fill="#c4d1e6"/></g>
        <circle r="3" fill="#fff"/>
      </svg>
    </div>
    <div class="r2-side">
      <div class="r2-deg"><span>Rotación</span><b id="r2B">0°</b></div>
      <div class="r2-btns">
        <button class="v3-ic" id="r2L" title="Girar a la izquierda 15° (Q)"><i data-lucide="rotate-ccw"></i></button>
        <button class="v3-ic" id="r2N" title="Norte arriba"><i data-lucide="compass"></i></button>
        <button class="v3-ic" id="r2R" title="Girar a la derecha 15° (E)"><i data-lucide="rotate-cw"></i></button>
      </div>
      <input type="range" id="r2s" min="-180" max="180" step="1" title="Rotación">
    </div>`;
  icons(el);
  el.querySelector('#r2Ticks').innerHTML = ['N', 'E', 'S', 'O'].map((t, i) => {
    const a = (i * 90 * Math.PI) / 180, x = Math.sin(a) * 40, y = -Math.cos(a) * 40;
    return `<text x="${x}" y="${y + 3.5}" text-anchor="middle" font-size="10" font-weight="700" fill="${t === 'N' ? '#ff8a8e' : '#93a3bd'}" font-family="Inter,sans-serif">${t}</text>`;
  }).join('');
  const rot = (d) => S.map.easeTo({ bearing: S.map.getBearing() + d, duration: 400 });
  el.querySelector('#r2L').onclick = () => rot(-15);
  el.querySelector('#r2R').onclick = () => rot(15);
  el.querySelector('#r2N').onclick = () => S.map.easeTo({ bearing: 0, duration: 600 });
  el.querySelector('#r2s').oninput = (e) => S.map.setBearing(+e.target.value);
  // Arrastrar el dial: el ángulo del puntero define la rotación
  const dial = el.querySelector('#r2Dial');
  let drag = null;
  const ang = (e) => { const r = dial.getBoundingClientRect(); return (Math.atan2(e.clientX - (r.left + r.width / 2), -(e.clientY - (r.top + r.height / 2))) * 180) / Math.PI; };
  dial.onpointerdown = (e) => { drag = { a0: ang(e), b0: S.map.getBearing() }; dial.setPointerCapture(e.pointerId); dial.classList.add('drag'); };
  dial.onpointermove = (e) => { if (drag) S.map.setBearing(drag.b0 - (ang(e) - drag.a0)); };
  dial.onpointerup = dial.onpointercancel = () => { drag = null; dial.classList.remove('drag'); };
  dial.ondblclick = () => S.map.easeTo({ bearing: 0, duration: 600 });
  el.classList.toggle('hidden', !!S.is3d);
  r2Update();
}
function r2Update() {
  const n = $('#r2Needle'); if (!n) return;
  const b = S.map.getBearing();
  n.setAttribute('transform', `rotate(${-b})`);
  $('#r2Ticks').setAttribute('transform', `rotate(${-b})`);
  $('#r2B').textContent = `${Math.round(b)}°`;
  const s = $('#r2s'); if (document.activeElement !== s) s.value = Math.round(b);
}
/* En 2D se puede rotar pero no inclinar */
function v3Mode2D(on) {
  S.map.setMaxPitch(on ? 0 : 85);
  $('#r2')?.classList.toggle('hidden', !on);
}

function v3Init() {
  const map = S.map;
  map.on('rotate', v3Update);
  map.on('rotate', r2Update);
  map.on('pitch', v3Update);
  map.on('moveend', v3Elev);
  map.on('idle', v3Elev);
  map.on('mousedown', (e) => { if (e.originalEvent.button === 0 || e.originalEvent.button === 2) v3StopOrbit(); });
  map.on('touchstart', v3StopOrbit);
  map.on('wheel', () => {});
  // Altitud bajo el cursor
  map.on('mousemove', (e) => {
    if (!S.is3d) return;
    const z = UBM.elevation(map, e.lngLat);
    if (z != null) $('#coords').textContent += `  ·  ${Math.round(z)} m s.n.m.`;
  });
  document.addEventListener('keydown', (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey || e.target.closest('input, textarea, select') || document.querySelector('.modal-backdrop')) return;
    const k = e.key.toLowerCase();
    if (k === 'q') V3.rot(-15); else if (k === 'e') V3.rot(15);
    else if (S.is3d && k === 'w') V3.tilt(10); else if (S.is3d && k === 's') V3.tilt(-10);
    else return;
    e.preventDefault();
  });
  v3Panel();
  r2Panel();
  if (!S.is3d) v3Mode2D(true);
}
