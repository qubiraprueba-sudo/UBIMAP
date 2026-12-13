let ME = null;
let PROJECTS = [];
let statusFilter = '';
let sortMode = 'updated';

const STATUS = {
  activo: ['Activo', 'green'],
  en_revision: ['En revisión', 'amber'],
  cerrado: ['Cerrado', 'gray'],
};
const PURPOSES = [
  { id: 'sondeo_comercial', icon: 'store', name: 'Sondeo comercial', desc: 'Negocios, competencia y potencial de mercado' },
  { id: 'estudio_zona', icon: 'scan-search', name: 'Estudio de zona', desc: 'Vías, avenidas, servicios y entorno' },
  { id: 'seguridad', icon: 'shield-alert', name: 'Seguridad', desc: 'Zonas rojas, amarillas y verdes' },
  { id: 'rutas', icon: 'route', name: 'Rutas y logística', desc: 'Recorridos, reparto y accesos' },
  { id: 'inmobiliario', icon: 'building-2', name: 'Inmobiliario', desc: 'Viviendas, lotes y edificaciones' },
  { id: 'envios', icon: 'truck', name: 'Costos de envío', desc: 'Tarifas de delivery por zona desde la tienda' },
  { id: 'otro', icon: 'layers', name: 'Otro', desc: 'Proyecto de mapeo general' },
];

function tileThumb(lng, lat, z = 15) {
  const n = 2 ** z;
  const x = Math.floor(((lng + 180) / 360) * n);
  const r = (lat * Math.PI) / 180;
  const y = Math.floor(((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * n);
  return `https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/${z}/${y}/${x}`;
}

function toggleMobileNav(open) {
  const side = document.getElementById('sidebar');
  const bd = document.getElementById('sideBackdrop');
  if (!side || !bd) return;
  const next = open ?? !side.classList.contains('open');
  side.classList.toggle('open', next);
  bd.classList.toggle('on', next);
}

async function init() {
  icons();
  ME = await API.get('/auth/me');
  document.getElementById('meName').textContent = ME.name;
  document.getElementById('meRole').textContent = ME.role;
  document.getElementById('meAvatar').textContent = ME.name.split(/\s+/).map((w) => w[0]).slice(0, 2).join('').toUpperCase();
  if (ME.role === 'admin') document.getElementById('navUsers').classList.remove('hidden');

  document.getElementById('logout').onclick = async () => { await API.post('/auth/logout'); location.href = '/login'; };
  document.getElementById('newProject').onclick = newProjectWizard;
  document.getElementById('mobNewProject')?.addEventListener('click', newProjectWizard);
  document.getElementById('menuToggle')?.addEventListener('click', () => toggleMobileNav());
  document.getElementById('sideBackdrop')?.addEventListener('click', () => toggleMobileNav(false));

  document.getElementById('filter').oninput = render;
  document.getElementById('sortBy').onchange = (e) => { sortMode = e.target.value; render(); };
  document.querySelectorAll('#statusSeg button').forEach((b) => b.onclick = () => {
    document.querySelectorAll('#statusSeg button').forEach((x) => x.classList.toggle('on', x === b));
    statusFilter = b.dataset.s; render();
  });
  document.querySelectorAll('.nav a[data-view]').forEach((a) => a.onclick = () => { showView(a.dataset.view); toggleMobileNav(false); });
  document.getElementById('navPassword').onclick = () => { toggleMobileNav(false); changePassword(); };
  document.getElementById('newUser').onclick = newUser;

  await loadProjects();
  if (location.hash === '#nuevo') newProjectWizard();
}

function showView(v) {
  document.querySelectorAll('.nav a[data-view]').forEach((a) => a.classList.toggle('active', a.dataset.view === v));
  document.getElementById('viewProjects').classList.toggle('hidden', v !== 'projects');
  document.getElementById('viewUsers').classList.toggle('hidden', v !== 'users');
  if (v === 'users') loadUsers();
}

async function loadProjects() {
  PROJECTS = await API.get('/projects');
  const sum = (k) => PROJECTS.reduce((a, p) => a + (p[k] || 0), 0);
  document.getElementById('navCount').textContent = PROJECTS.length;
  document.getElementById('kProjects').textContent = PROJECTS.filter((p) => p.status === 'activo').length;
  document.getElementById('kPois').textContent = sum('poi_count').toLocaleString('es-PE');
  document.getElementById('kZones').textContent = sum('zone_count').toLocaleString('es-PE');
  document.getElementById('kRoutes').textContent = sum('route_count').toLocaleString('es-PE');
  render();
}

function render() {
  const q = document.getElementById('filter').value.trim().toLowerCase();
  const list = PROJECTS.filter((p) =>
    (!statusFilter || p.status === statusFilter) &&
    (!q || [p.name, p.code, p.client, p.location_name].some((v) => (v || '').toLowerCase().includes(q))));

  list.sort((a, b) => {
    if (sortMode === 'name') return (a.name || '').localeCompare(b.name || '', 'es');
    if (sortMode === 'features') return (b.feature_count || 0) - (a.feature_count || 0);
    return new Date(b.updated_at) - new Date(a.updated_at);
  });

  const grid = document.getElementById('grid');
  const cards = list.map((p) => {
    const [st, cls] = STATUS[p.status] || STATUS.activo;
    const purpose = PURPOSES.find((x) => x.id === p.purpose);
    return `
    <article class="card pcard" data-id="${p.id}">
      <div class="thumb">
        <div class="thumb-bg" style="background-image:url('${tileThumb(p.center_lng, p.center_lat)}')"></div>
        <span class="badge ${cls}"><span class="dot"></span>${st}</span>
        <span class="open-pill">Abrir mapa <i data-lucide="arrow-up-right"></i></span>
        ${p.code ? `<span class="code">${esc(p.code)}</span>` : ''}
        ${purpose ? `<span class="purpose-tag"><i data-lucide="${purpose.icon}"></i>${esc(purpose.name)}</span>` : ''}
      </div>
      <div class="body">
        <h3>${esc(p.name)}</h3>
        <div class="loc"><i data-lucide="map-pin"></i>${esc(p.location_name || `${p.center_lat.toFixed(4)}, ${p.center_lng.toFixed(4)}`)}</div>
        ${p.client ? `<div class="loc" style="margin-top:4px"><i data-lucide="briefcase"></i>${esc(p.client)}</div>` : ''}
        ${p.link_count ? `<div class="loc linked" style="margin-top:4px" title="Comparte datos en vivo con otros proyectos"><i data-lucide="link-2"></i>Vinculado con ${p.link_count} proyecto${p.link_count === 1 ? '' : 's'}</div>` : ''}
      </div>
      <div class="stats">
        <span title="Puntos"><i data-lucide="map-pin"></i>${p.poi_count}</span>
        <span title="Zonas"><i data-lucide="hexagon"></i>${p.zone_count}</span>
        <span title="Rutas"><i data-lucide="route"></i>${p.route_count}</span>
        <span title="Total de elementos"><i data-lucide="layers"></i>${p.feature_count}</span>
      </div>
      <div class="foot">
        <span>Actualizado ${fmtDate(p.updated_at)}${ME.role === 'admin' && p.owner_id !== ME.id ? ' · ' + esc(p.owner_name) : ''}</span>
        <span class="foot-actions">
          <button class="btn btn-ghost btn-sm btn-icon" data-edit="${p.id}" title="Editar datos"><i data-lucide="pencil"></i></button>
          <button class="btn btn-ghost btn-sm btn-icon btn-danger" data-del="${p.id}" title="Eliminar"><i data-lucide="trash-2"></i></button>
        </span>
      </div>
    </article>`;
  });
  grid.innerHTML = `
    <button class="card new-card" id="newCard"><div class="plus"><i data-lucide="map-plus"></i></div>Crear nuevo proyecto<span class="subtle" style="font-weight:400;font-size:12.5px;max-width:220px">Define el área de estudio para empezar a mapear</span></button>
    ${cards.join('')}`;
  if (!list.length && PROJECTS.length) grid.insertAdjacentHTML('beforeend', '<div class="empty" style="grid-column:1/-1"><i data-lucide="search-x"></i><h4>Sin coincidencias</h4><p>No hay proyectos que coincidan con los filtros actuales.</p></div>');
  icons(grid);
  document.getElementById('newCard').onclick = newProjectWizard;
  grid.querySelectorAll('.pcard').forEach((c) => c.onclick = (e) => {
    if (e.target.closest('[data-edit],[data-del]')) return;
    location.href = `/proyecto/${c.dataset.id}`;
  });
  grid.querySelectorAll('[data-edit]').forEach((b) => b.onclick = () => editProject(PROJECTS.find((p) => p.id == b.dataset.edit)));
  grid.querySelectorAll('[data-del]').forEach((b) => b.onclick = async () => {
    const p = PROJECTS.find((x) => x.id == b.dataset.del);
    if (await confirmDialog('Eliminar proyecto', `Se eliminará "${p.name}" y sus ${p.feature_count} elementos del mapa. Esta acción no se puede deshacer.`)) {
      await API.del(`/projects/${p.id}`); toast('Proyecto eliminado', 'success'); loadProjects();
    }
  });
}

/* ---------- Asistente de nuevo proyecto (2 pasos) ---------- */
function projectFormHTML(p = {}) {
  return `
    <div class="field"><label>Nombre del proyecto *</label><input class="input" id="pName" maxlength="160" value="${esc(p.name || '')}" placeholder="Ej. Sondeo comercial Av. Arequipa"></div>
    <div class="row">
      <div class="field"><label>Cliente / área solicitante</label><input class="input" id="pClient" value="${esc(p.client || '')}" placeholder="Opcional"></div>
      <div class="field"><label>Código interno</label><input class="input" id="pCode" value="${esc(p.code || '')}" placeholder="Se genera automáticamente"></div>
    </div>
    <div class="field"><label>Tipo de estudio</label>
      <div class="purposes">${PURPOSES.map((x) => `<div class="purpose ${p.purpose === x.id ? 'on' : ''}" data-p="${x.id}"><i data-lucide="${x.icon}"></i><b>${x.name}</b><span>${x.desc}</span></div>`).join('')}</div>
    </div>
    <div class="field"><label>Descripción / objetivo</label><textarea class="input" id="pDesc" placeholder="¿Qué se busca levantar o analizar en esta zona?">${esc(p.description || '')}</textarea></div>`;
}
function bindPurposes(root) {
  root.querySelectorAll('.purpose').forEach((el) => el.onclick = () => {
    root.querySelectorAll('.purpose').forEach((x) => x.classList.toggle('on', x === el));
  });
}
function readProjectForm(root) {
  return {
    name: root.querySelector('#pName').value.trim(),
    client: root.querySelector('#pClient').value.trim(),
    code: root.querySelector('#pCode').value.trim(),
    description: root.querySelector('#pDesc').value.trim(),
    purpose: root.querySelector('.purpose.on')?.dataset.p || 'otro',
  };
}

function newProjectWizard() {
  const data = {};
  const m = openModal({
    title: 'Nuevo proyecto', subtitle: 'Primero registra el proyecto; luego se habilita el mapeo de la zona.', size: 'lg',
    body: `
      <div class="steps"><div class="st on" id="s1"><span class="n"><i>1</i></span>Datos del proyecto</div><div class="st" id="s2"><span class="n"><i>2</i></span>Zona de estudio</div></div>
      <div id="step1">${projectFormHTML({ purpose: 'sondeo_comercial' })}</div>
      <div id="step2" class="hidden">
        <div class="pick-search input-icon"><i data-lucide="search"></i><input class="input" id="pSearch" placeholder="Busca distrito, avenida, dirección o lugar…"><div class="results hidden" id="pResults"></div></div>
        <div id="pickMap"></div>
        <div class="pick-info"><i data-lucide="crosshair"></i><span id="pickTxt">Busca una dirección o haz clic en el mapa para fijar el centro de la zona de estudio.</span></div>
      </div>`,
    foot: `<button class="btn" id="back">Cancelar</button><button class="btn btn-primary" id="next">Continuar <i data-lucide="arrow-right"></i></button>`,
  });
  const root = m.el;
  root.querySelector('#back').onclick = m.close;
  bindPurposes(root);
  let step = 1, map, marker, center = null, locName = '';

  const setCenter = async (lng, lat, name) => {
    center = [lng, lat];
    if (!marker) marker = new maplibregl.Marker({ color: '#2563eb', draggable: true }).setLngLat(center).addTo(map)
      .on('dragend', () => { const l = marker.getLngLat(); setCenter(l.lng, l.lat); });
    else marker.setLngLat(center);
    root.querySelector('#pickTxt').textContent = name || 'Obteniendo dirección…';
    if (name) { locName = name; return; }
    const r = await reverseGeocode(lng, lat);
    locName = r?.display_name ? r.display_name.split(',').slice(0, 4).join(',').trim() : `${lat.toFixed(5)}, ${lng.toFixed(5)}`;
    root.querySelector('#pickTxt').textContent = locName;
  };

  const goStep2 = () => {
    root.querySelector('#step1').classList.add('hidden');
    root.querySelector('#step2').classList.remove('hidden');
    root.querySelector('#s1').className = 'st done'; root.querySelector('#s2').className = 'st on';
    const back = root.querySelector('#back');
    back.textContent = 'Atrás';
    back.onclick = () => {
      step = 1;
      root.querySelector('#step1').classList.remove('hidden'); root.querySelector('#step2').classList.add('hidden');
      root.querySelector('#s1').className = 'st on'; root.querySelector('#s2').className = 'st';
      back.textContent = 'Cancelar'; back.onclick = m.close;
      root.querySelector('#next').innerHTML = 'Continuar <i data-lucide="arrow-right"></i>'; icons(root.querySelector('#next'));
    };
    root.querySelector('#next').innerHTML = '<i data-lucide="map-plus"></i> Crear proyecto y abrir mapa'; icons(root.querySelector('#next'));
    if (!map) {
      map = new maplibregl.Map({
        container: root.querySelector('#pickMap'),
        style: rasterStyle(['https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}'], 'Mapa © Esri, HERE, Garmin, © OpenStreetMap', 19),
        center: [-77.0428, -12.0464], zoom: 11,
      });
      map.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'top-right');
      map.on('click', (e) => setCenter(e.lngLat.lng, e.lngLat.lat));
      if (navigator.geolocation) navigator.geolocation.getCurrentPosition((pos) => { if (!center) map.flyTo({ center: [pos.coords.longitude, pos.coords.latitude], zoom: 13 }); }, () => {}, { timeout: 4000 });
    }
    setTimeout(() => { map.resize(); root.querySelector('#pSearch').focus(); }, 60);
  };

  const results = root.querySelector('#pResults');
  root.querySelector('#pSearch').oninput = debounce(async (e) => {
    const q = e.target.value.trim();
    if (q.length < 3) { results.classList.add('hidden'); return; }
    try {
      const list = await geocode(q);
      results.innerHTML = list.length ? list.map((r, i) => `<div data-i="${i}"><i data-lucide="map-pin"></i><span>${esc(r.display_name)}</span></div>`).join('') : '<div>Sin resultados</div>';
      results.classList.remove('hidden'); icons(results);
      results.querySelectorAll('[data-i]').forEach((el) => el.onclick = () => {
        const r = list[el.dataset.i];
        results.classList.add('hidden');
        if (r.boundingbox) {
          const b = r.boundingbox.map(Number);
          map.fitBounds([[b[2], b[0]], [b[3], b[1]]], { maxZoom: 16, padding: 30, duration: 800 });
        } else map.flyTo({ center: [+r.lon, +r.lat], zoom: 15 });
        setCenter(+r.lon, +r.lat, r.display_name.split(',').slice(0, 4).join(',').trim());
      });
    } catch (ex) { toast(ex.message, 'error'); }
  }, 450);

  root.querySelector('#next').onclick = async () => {
    if (step === 1) {
      Object.assign(data, readProjectForm(root));
      if (!data.name) { toast('Ingresa el nombre del proyecto', 'error'); root.querySelector('#pName').focus(); return; }
      step = 2; goStep2(); return;
    }
    if (!center) { toast('Selecciona la zona de estudio en el mapa', 'error'); return; }
    const btn = root.querySelector('#next'); btn.disabled = true;
    try {
      const p = await API.post('/projects', {
        ...data, center_lng: center[0], center_lat: center[1],
        zoom: Math.max(15, Math.min(map.getZoom(), 18)), location_name: locName,
      });
      toast('Proyecto creado', 'success');
      location.href = `/proyecto/${p.id}`;
    } catch (ex) { toast(ex.message, 'error'); btn.disabled = false; }
  };
}

function editProject(p) {
  const m = openModal({
    title: 'Editar proyecto', size: 'lg',
    body: projectFormHTML(p) + `
      <div class="row">
        <div class="field"><label>Estado</label><select class="input" id="pStatus">
          ${Object.entries(STATUS).map(([k, [l]]) => `<option value="${k}" ${p.status === k ? 'selected' : ''}>${l}</option>`).join('')}</select></div>
        <div class="field"><label>Ubicación</label><input class="input" id="pLoc" value="${esc(p.location_name || '')}"></div>
      </div>`,
    foot: '<button class="btn" data-close>Cancelar</button><button class="btn btn-primary" id="save">Guardar cambios</button>',
  });
  bindPurposes(m.el);
  m.el.querySelector('#save').onclick = async () => {
    const d = readProjectForm(m.el);
    if (!d.name) return toast('El nombre es obligatorio', 'error');
    try {
      await API.put(`/projects/${p.id}`, { ...d, status: m.el.querySelector('#pStatus').value, location_name: m.el.querySelector('#pLoc').value });
      m.close(); toast('Proyecto actualizado', 'success'); loadProjects();
    } catch (ex) { toast(ex.message, 'error'); }
  };
}

/* ---------- Usuarios ---------- */
async function loadUsers() {
  const users = await API.get('/users');
  const tb = document.getElementById('usersBody');
  tb.innerHTML = users.map((u) => `
    <tr>
      <td><div style="display:flex;align-items:center;gap:10px"><div class="avatar" style="width:32px;height:32px;font-size:11px;border-radius:9px">${esc(u.name.split(/\s+/).map((w) => w[0]).slice(0, 2).join('').toUpperCase())}</div><b>${esc(u.name)}</b></div></td>
      <td class="muted">${esc(u.email)}</td>
      <td><span class="badge ${u.role === 'admin' ? 'blue' : 'gray'}">${u.role}</span></td>
      <td><span class="mono">${u.project_count}</span></td>
      <td class="muted">${u.last_login ? fmtDateTime(u.last_login) : '—'}</td>
      <td><span class="badge ${u.active ? 'green' : 'red'}"><span class="dot"></span>${u.active ? 'Activo' : 'Inactivo'}</span></td>
      <td style="text-align:right;white-space:nowrap">
        <button class="btn btn-sm" data-reset="${u.id}"><i data-lucide="key-round"></i> Clave</button>
        ${u.id !== ME.id ? `<button class="btn btn-sm" data-toggle="${u.id}" data-active="${u.active}">${u.active ? 'Desactivar' : 'Activar'}</button>` : ''}
      </td>
    </tr>`).join('');
  icons(tb);
  tb.querySelectorAll('[data-toggle]').forEach((b) => b.onclick = async () => {
    try { await API.put(`/users/${b.dataset.toggle}`, { active: b.dataset.active !== 'true' }); loadUsers(); } catch (ex) { toast(ex.message, 'error'); }
  });
  tb.querySelectorAll('[data-reset]').forEach((b) => b.onclick = () => {
    const m = openModal({
      title: 'Restablecer contraseña',
      body: '<div class="field"><label>Nueva contraseña (mín. 8 caracteres)</label><input class="input" id="np" type="password" autocomplete="new-password"></div>',
      foot: '<button class="btn" data-close>Cancelar</button><button class="btn btn-primary" id="ok">Guardar</button>',
    });
    m.el.querySelector('#ok').onclick = async () => {
      try { await API.put(`/users/${b.dataset.reset}`, { password: m.el.querySelector('#np').value }); m.close(); toast('Contraseña actualizada', 'success'); } catch (ex) { toast(ex.message, 'error'); }
    };
  });
}

function newUser() {
  const m = openModal({
    title: 'Nuevo usuario', subtitle: 'El usuario podrá ingresar con este correo y contraseña.',
    body: `
      <div class="field"><label>Nombre completo</label><input class="input" id="uName"></div>
      <div class="field"><label>Correo</label><input class="input" id="uEmail" type="email" autocomplete="off"></div>
      <div class="row">
        <div class="field"><label>Contraseña inicial</label><input class="input" id="uPass" type="password" autocomplete="new-password"></div>
        <div class="field"><label>Rol</label><select class="input" id="uRole"><option value="analista">Analista</option><option value="admin">Administrador</option></select></div>
      </div>`,
    foot: '<button class="btn" data-close>Cancelar</button><button class="btn btn-primary" id="ok">Crear usuario</button>',
  });
  m.el.querySelector('#ok').onclick = async () => {
    try {
      await API.post('/users', { name: m.el.querySelector('#uName').value, email: m.el.querySelector('#uEmail').value, password: m.el.querySelector('#uPass').value, role: m.el.querySelector('#uRole').value });
      m.close(); toast('Usuario creado', 'success'); loadUsers();
    } catch (ex) { toast(ex.message, 'error'); }
  };
}

function changePassword() {
  const m = openModal({
    title: 'Cambiar contraseña',
    body: `
      <div class="field"><label>Contraseña actual</label><input class="input" id="cur" type="password" autocomplete="current-password"></div>
      <div class="field"><label>Nueva contraseña (mín. 8 caracteres)</label><input class="input" id="nw" type="password" autocomplete="new-password"></div>`,
    foot: '<button class="btn" data-close>Cancelar</button><button class="btn btn-primary" id="ok">Actualizar</button>',
  });
  m.el.querySelector('#ok').onclick = async () => {
    try { await API.post('/auth/password', { current: m.el.querySelector('#cur').value, next: m.el.querySelector('#nw').value }); m.close(); toast('Contraseña actualizada', 'success'); } catch (ex) { toast(ex.message, 'error'); }
  };
}

init().catch((e) => toast(e.message, 'error'));
