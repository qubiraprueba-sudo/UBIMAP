const express = require('express');
const bcrypt = require('bcryptjs');
const db = require('./db');
const { requireAuth, requireAdmin } = require('./auth');

const router = express.Router();
router.use(requireAuth);

const KINDS = ['poi', 'route', 'zone', 'radius', 'note'];
const GEOM_TYPES = ['Point', 'LineString', 'Polygon', 'MultiPolygon', 'MultiLineString'];

const wrap = (fn) => (req, res, next) => fn(req, res, next).catch(next);

// ---------- Proyectos ----------

// Un analista ve sus proyectos; un admin ve todos.
async function loadProject(req, res) {
  const id = Number(req.params.id);
  const { rows } = await db.query(
    `SELECT p.*, u.name AS owner_name FROM projects p JOIN users u ON u.id=p.owner_id WHERE p.id=$1`, [id]);
  const p = rows[0];
  if (!p || (req.user.role !== 'admin' && p.owner_id !== req.user.id)) {
    res.status(404).json({ error: 'Proyecto no encontrado' });
    return null;
  }
  return p;
}

function cleanProject(b) {
  const out = {
    name: String(b.name || '').trim().slice(0, 160),
    code: b.code ? String(b.code).trim().slice(0, 30) : null,
    description: b.description ? String(b.description).slice(0, 4000) : null,
    client: b.client ? String(b.client).trim().slice(0, 160) : null,
    purpose: b.purpose ? String(b.purpose).slice(0, 60) : null,
    location_name: b.location_name ? String(b.location_name).slice(0, 255) : null,
    center_lng: Number(b.center_lng),
    center_lat: Number(b.center_lat),
    zoom: Number(b.zoom || 15),
    status: ['activo', 'en_revision', 'cerrado'].includes(b.status) ? b.status : 'activo',
  };
  return out;
}

router.get('/projects', wrap(async (req, res) => {
  const admin = req.user.role === 'admin';
  const { rows } = await db.query(`
    SELECT p.*, u.name AS owner_name,
      (SELECT COUNT(*)::int FROM features f WHERE f.project_id=p.id) AS feature_count,
      (SELECT COUNT(*)::int FROM features f WHERE f.project_id=p.id AND f.kind='poi') AS poi_count,
      (SELECT COUNT(*)::int FROM features f WHERE f.project_id=p.id AND f.kind='zone') AS zone_count,
      (SELECT COUNT(*)::int FROM features f WHERE f.project_id=p.id AND f.kind='route') AS route_count,
      (SELECT COUNT(DISTINCT CASE WHEN l.project_id=p.id THEN l.source_id ELSE l.project_id END)::int FROM project_links l WHERE l.project_id=p.id OR l.source_id=p.id) AS link_count
    FROM projects p JOIN users u ON u.id=p.owner_id
    ${admin ? '' : 'WHERE p.owner_id=$1'}
    ORDER BY p.updated_at DESC`, admin ? [] : [req.user.id]);
  res.json(rows);
}));

router.post('/projects', wrap(async (req, res) => {
  const p = cleanProject(req.body);
  if (!p.name) return res.status(400).json({ error: 'El nombre del proyecto es obligatorio' });
  if (!Number.isFinite(p.center_lng) || !Number.isFinite(p.center_lat)) {
    return res.status(400).json({ error: 'Selecciona la ubicación del proyecto en el mapa' });
  }
  const { rows } = await db.query(
    `INSERT INTO projects (owner_id, code, name, description, client, purpose, location_name, center_lng, center_lat, zoom, status)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING *`,
    [req.user.id, p.code, p.name, p.description, p.client, p.purpose, p.location_name, p.center_lng, p.center_lat, p.zoom, p.status]);
  const created = rows[0];
  if (!created.code) {
    const code = `UBM-${new Date().getFullYear()}-${String(created.id).padStart(4, '0')}`;
    await db.query('UPDATE projects SET code=$1 WHERE id=$2', [code, created.id]);
    created.code = code;
  }
  db.log(created.id, req.user.id, 'proyecto_creado', created.name);
  res.status(201).json(created);
}));

router.get('/projects/:id', wrap(async (req, res) => {
  const p = await loadProject(req, res);
  if (p) res.json(p);
}));

router.put('/projects/:id', wrap(async (req, res) => {
  const cur = await loadProject(req, res);
  if (!cur) return;
  const p = cleanProject({ ...cur, ...req.body });
  if (!p.name) return res.status(400).json({ error: 'El nombre del proyecto es obligatorio' });
  const { rows } = await db.query(
    `UPDATE projects SET code=$1, name=$2, description=$3, client=$4, purpose=$5, location_name=$6,
       center_lng=$7, center_lat=$8, zoom=$9, status=$10, updated_at=now() WHERE id=$11 RETURNING *`,
    [p.code, p.name, p.description, p.client, p.purpose, p.location_name, p.center_lng, p.center_lat, p.zoom, p.status, cur.id]);
  db.log(cur.id, req.user.id, 'proyecto_editado', p.name);
  res.json(rows[0]);
}));

// Ajustes del proyecto (p. ej. costos de envío): se guarda una clave a la vez
router.put('/projects/:id/settings', wrap(async (req, res) => {
  const cur = await loadProject(req, res);
  if (!cur) return;
  const key = String(req.body?.key || '');
  if (!/^[a-z_]{1,40}$/.test(key)) return res.status(400).json({ error: 'Clave no válida' });
  const val = JSON.stringify(req.body?.value ?? null);
  if (val.length > 50000) return res.status(400).json({ error: 'Ajuste demasiado grande' });
  const { rows } = await db.query(
    `UPDATE projects SET settings = COALESCE(settings, '{}'::jsonb) || jsonb_build_object($1::text, $2::jsonb) WHERE id=$3 RETURNING settings`,
    [key, val, cur.id]);
  res.json(rows[0].settings);
}));

router.delete('/projects/:id', wrap(async (req, res) => {
  const cur = await loadProject(req, res);
  if (!cur) return;
  await db.query('DELETE FROM projects WHERE id=$1', [cur.id]);
  res.json({ ok: true });
}));

router.get('/projects/:id/activity', wrap(async (req, res) => {
  const p = await loadProject(req, res);
  if (!p) return;
  const { rows } = await db.query(
    `SELECT a.*, u.name AS user_name FROM activity a LEFT JOIN users u ON u.id=a.user_id
     WHERE a.project_id=$1 ORDER BY a.created_at DESC LIMIT 50`, [p.id]);
  res.json(rows);
}));

// ---------- Elementos del mapa (features) ----------

function cleanFeature(b) {
  const geom = b.geometry;
  if (!geom || !GEOM_TYPES.includes(geom.type) || !Array.isArray(geom.coordinates)) return { error: 'Geometría inválida' };
  if (!KINDS.includes(b.kind)) return { error: 'Tipo de elemento inválido' };
  const color = /^#[0-9a-fA-F]{6}([0-9a-fA-F]{2})?$/.test(b.color || '') ? b.color : '#2563eb';
  return {
    kind: b.kind,
    category: String(b.category || 'otro').slice(0, 40),
    name: String(b.name || 'Sin nombre').trim().slice(0, 200) || 'Sin nombre',
    description: b.description ? String(b.description).slice(0, 4000) : null,
    color,
    properties: b.properties && typeof b.properties === 'object' ? b.properties : {},
    geometry: geom,
    visible: b.visible !== false,
  };
}

router.get('/projects/:id/features', wrap(async (req, res) => {
  const p = await loadProject(req, res);
  if (!p) return;
  const { rows } = await db.query(
    `SELECT f.*, u.name AS created_by_name FROM features f LEFT JOIN users u ON u.id=f.created_by
     WHERE f.project_id=$1 ORDER BY f.created_at`, [p.id]);
  if (req.query.linked) {
    // Elementos de los proyectos vinculados (solo los tipos elegidos y si el usuario tiene acceso)
    const admin = req.user.role === 'admin';
    const { rows: ext } = await db.query(
      `SELECT f.*, u.name AS created_by_name, ps.name AS src_project_name, ps.code AS src_project_code
       FROM project_links l
       JOIN projects ps ON ps.id=l.source_id
       JOIN features f ON f.project_id=l.source_id AND f.kind = ANY(l.kinds)
       LEFT JOIN users u ON u.id=f.created_by
       WHERE l.project_id=$1 ${admin ? '' : 'AND ps.owner_id=$2'}
       ORDER BY f.created_at`, admin ? [p.id] : [p.id, req.user.id]);
    return res.json(rows.concat(ext));
  }
  res.json(rows);
}));

/* ---------- Proyectos vinculados ---------- */
async function canSee(req, id) {
  const { rows } = await db.query('SELECT * FROM projects WHERE id=$1', [Number(id)]);
  const p = rows[0];
  return p && (req.user.role === 'admin' || p.owner_id === req.user.id) ? p : null;
}
const LINK_KINDS = ['poi', 'route', 'zone', 'radius', 'note'];
const cleanKinds = (k) => { const a = (Array.isArray(k) ? k : []).filter((x) => LINK_KINDS.includes(x)); return a.length ? [...new Set(a)] : null; };

router.get('/projects/:id/links', wrap(async (req, res) => {
  const p = await loadProject(req, res);
  if (!p) return;
  const q = (col, other) => db.query(
    `SELECT l.${other} AS project_id, l.kinds, l.created_at, o.name, o.code, o.purpose,
       (SELECT COUNT(*)::int FROM features f WHERE f.project_id=o.id AND f.kind = ANY(l.kinds)) AS shared
     FROM project_links l JOIN projects o ON o.id=l.${other} WHERE l.${col}=$1 ORDER BY l.created_at`, [p.id]);
  const [src, tgt] = await Promise.all([q('project_id', 'source_id'), q('source_id', 'project_id')]);
  res.json({ sources: src.rows, targets: tgt.rows });
}));

router.post('/projects/:id/links', wrap(async (req, res) => {
  const p = await loadProject(req, res);
  if (!p) return;
  const src = await canSee(req, req.body.source_id);
  if (!src || src.id === p.id) return res.status(400).json({ error: 'Elige otro proyecto al que tengas acceso' });
  const kinds = cleanKinds(req.body.kinds);
  if (!kinds) return res.status(400).json({ error: 'Elige al menos un tipo de elemento para compartir' });
  const up = (a, b, k) => db.query(
    `INSERT INTO project_links (project_id, source_id, kinds) VALUES ($1,$2,$3)
     ON CONFLICT (project_id, source_id) DO UPDATE SET kinds=EXCLUDED.kinds`, [a, b, k]);
  await up(p.id, src.id, kinds);
  if (req.body.both) await up(src.id, p.id, cleanKinds(req.body.back_kinds) || kinds);
  db.log(p.id, req.user.id, 'proyecto_vinculado', src.name);
  if (req.body.both) db.log(src.id, req.user.id, 'proyecto_vinculado', p.name);
  res.json({ ok: true });
}));

router.delete('/projects/:id/links/:sid', wrap(async (req, res) => {
  const p = await loadProject(req, res);
  if (!p) return;
  const sid = Number(req.params.sid);
  await db.query('DELETE FROM project_links WHERE project_id=$1 AND source_id=$2', [p.id, sid]);
  if (req.query.both) await db.query('DELETE FROM project_links WHERE project_id=$1 AND source_id=$2', [sid, p.id]);
  db.log(p.id, req.user.id, 'proyecto_desvinculado', String(sid));
  res.json({ ok: true });
}));

router.post('/projects/:id/features', wrap(async (req, res) => {
  const p = await loadProject(req, res);
  if (!p) return;
  const list = Array.isArray(req.body) ? req.body : [req.body];
  if (list.length > 2000) return res.status(400).json({ error: 'Máximo 2000 elementos por importación' });
  const out = [];
  for (const raw of list) {
    const f = cleanFeature(raw);
    if (f.error) { if (list.length === 1) return res.status(400).json(f); continue; }
    const { rows } = await db.query(
      `INSERT INTO features (project_id, kind, category, name, description, color, properties, geometry, visible, created_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING *`,
      [p.id, f.kind, f.category, f.name, f.description, f.color, f.properties, JSON.stringify(f.geometry), f.visible, req.user.id]);
    out.push({ ...rows[0], created_by_name: req.user.name });
  }
  await db.query('UPDATE projects SET updated_at=now() WHERE id=$1', [p.id]);
  db.log(p.id, req.user.id, list.length > 1 ? 'importacion' : 'elemento_creado',
    list.length > 1 ? `${out.length} elementos` : out[0]?.name);
  res.status(201).json(Array.isArray(req.body) ? out : out[0]);
}));

async function loadFeature(req, res) {
  const p = await loadProject(req, res);
  if (!p) return null;
  const { rows } = await db.query('SELECT * FROM features WHERE id=$1 AND project_id=$2', [Number(req.params.fid), p.id]);
  if (rows[0]) return { p, f: rows[0] };
  // Elemento de un proyecto vinculado: se edita en su proyecto de origen (los cambios se ven en ambos)
  const admin = req.user.role === 'admin';
  const { rows: ln } = await db.query(
    `SELECT f.*, row_to_json(ps.*) AS src FROM features f
     JOIN project_links l ON l.source_id=f.project_id AND f.kind = ANY(l.kinds)
     JOIN projects ps ON ps.id=f.project_id
     WHERE f.id=$1 AND l.project_id=$2 ${admin ? '' : 'AND ps.owner_id=$3'}`,
    admin ? [Number(req.params.fid), p.id] : [Number(req.params.fid), p.id, req.user.id]);
  if (!ln[0]) { res.status(404).json({ error: 'Elemento no encontrado' }); return null; }
  const { src, ...f } = ln[0];
  return { p: src, f };
}

router.put('/projects/:id/features/:fid', wrap(async (req, res) => {
  const r = await loadFeature(req, res);
  if (!r) return;
  const f = cleanFeature({ ...r.f, ...req.body });
  if (f.error) return res.status(400).json(f);
  const { rows } = await db.query(
    `UPDATE features SET kind=$1, category=$2, name=$3, description=$4, color=$5, properties=$6, geometry=$7,
       visible=$8, updated_at=now() WHERE id=$9 RETURNING *`,
    [f.kind, f.category, f.name, f.description, f.color, f.properties, JSON.stringify(f.geometry), f.visible, r.f.id]);
  await db.query('UPDATE projects SET updated_at=now() WHERE id=$1', [r.p.id]);
  db.log(r.p.id, req.user.id, 'elemento_editado', f.name);
  res.json(rows[0]);
}));

router.delete('/projects/:id/features/:fid', wrap(async (req, res) => {
  const r = await loadFeature(req, res);
  if (!r) return;
  await db.query('DELETE FROM features WHERE id=$1', [r.f.id]);
  db.log(r.p.id, req.user.id, 'elemento_eliminado', r.f.name);
  res.json({ ok: true });
}));

// Borrado masivo (p. ej. todas las rutas de una zona)
router.post('/projects/:id/features/bulk-delete', wrap(async (req, res) => {
  const p = await loadProject(req, res);
  if (!p) return;
  const ids = (Array.isArray(req.body?.ids) ? req.body.ids : []).map(Number).filter(Number.isInteger);
  if (!ids.length) return res.status(400).json({ error: 'No hay elementos para eliminar' });
  if (ids.length > 5000) return res.status(400).json({ error: 'Máximo 5000 elementos por operación' });
  const { rowCount } = await db.query('DELETE FROM features WHERE project_id=$1 AND id = ANY($2::int[])', [p.id, ids]);
  await db.query('UPDATE projects SET updated_at=now() WHERE id=$1', [p.id]);
  db.log(p.id, req.user.id, 'elemento_eliminado', `${rowCount} elementos`);
  res.json({ ok: true, deleted: rowCount });
}));

// ---------- Proxy de OpenStreetMap (Overpass) ----------
// Consulta desde el servidor: evita bloqueos por IP del navegador y prueba varios servidores.
const OVERPASS = ['https://overpass-api.de/api/interpreter', 'https://overpass.kumi.systems/api/interpreter',
  'https://maps.mail.ru/osm/tools/overpass/api/interpreter', 'https://overpass.private.coffee/api/interpreter'];
async function overpassOne(url, q, signal) {
  const r = await fetch(url, {
    method: 'POST', body: 'data=' + encodeURIComponent(q), signal,
    headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'User-Agent': 'UBIMAP/1.0 (estudio de zona)' },
  });
  const text = await r.text();
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  let j;
  try { j = JSON.parse(text); } catch (e) { throw new Error('respuesta no válida'); }
  if (!Array.isArray(j.elements) || j.error || /error/i.test(j.remark || '')) throw new Error('servidor con error');
  return { elements: j.elements, server: new URL(url).host };
}
// Todos los servidores a la vez: gana la primera respuesta válida (los caídos fallan rápido)
router.post('/overpass', wrap(async (req, res) => {
  const q = String(req.body?.q || '');
  if (!q.startsWith('[out:json]') || q.length > 20000) return res.status(400).json({ error: 'Consulta inválida' });
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 55000);
  try {
    const out = await Promise.any(OVERPASS.map((u) => overpassOne(u, q, ctrl.signal)));
    res.json(out);
  } catch (e) {
    res.status(502).json({ error: 'Los servidores de OpenStreetMap no respondieron', detail: (e.errors || [e]).map((x) => x.message) });
  } finally { clearTimeout(timer); ctrl.abort(); }
}));

// ---------- Categorías personalizadas (compartidas por todos los proyectos) ----------

const DEFAULT_FALLBACK = { poi: 'otro', zone: 'otra', route: 'recorrido', radius: 'influencia', note: 'nota' };
function cleanCategory(b) {
  const name = String(b.name || '').trim().slice(0, 80);
  if (!name) return { error: 'El nombre de la categoría es obligatorio' };
  return {
    name,
    color: /^#[0-9a-fA-F]{6}$/.test(b.color || '') ? b.color : '#64748b',
    icon: b.icon && /^[A-Za-z0-9]{1,40}$/.test(b.icon) ? b.icon : null,
    dash: !!b.dash,
  };
}

/* Configuración pública del cliente (clave de navegador de Google Maps, restringida por dominio) */
router.get('/config', (req, res) => res.json({ gmapsKey: process.env.GOOGLE_MAPS_KEY || null, mapillaryToken: process.env.MAPILLARY_TOKEN || null }));

router.get('/categories', wrap(async (req, res) => {
  const { rows } = await db.query(
    `SELECT c.*, u.name AS created_by_name,
       (SELECT COUNT(*)::int FROM features f WHERE f.kind=c.kind AND f.category=c.slug) AS uses
     FROM categories c LEFT JOIN users u ON u.id=c.created_by ORDER BY c.kind, c.name`);
  res.json(rows);
}));

router.post('/categories', wrap(async (req, res) => {
  if (!KINDS.includes(req.body.kind)) return res.status(400).json({ error: 'Tipo inválido' });
  const c = cleanCategory(req.body);
  if (c.error) return res.status(400).json(c);
  const dup = await db.query('SELECT 1 FROM categories WHERE kind=$1 AND lower(name)=lower($2)', [req.body.kind, c.name]);
  if (dup.rowCount) return res.status(400).json({ error: 'Ya existe una categoría con ese nombre' });
  const { rows } = await db.query(
    `INSERT INTO categories (kind, slug, name, color, icon, dash, created_by)
     VALUES ($1, 'tmp' || floor(random()*1e9)::text, $2, $3, $4, $5, $6) RETURNING id`,
    [req.body.kind, c.name, c.color, c.icon, c.dash, req.user.id]);
  const out = await db.query("UPDATE categories SET slug='c' || id WHERE id=$1 RETURNING *", [rows[0].id]);
  res.status(201).json({ ...out.rows[0], uses: 0 });
}));

async function loadCategory(req, res) {
  const { rows } = await db.query('SELECT * FROM categories WHERE id=$1', [Number(req.params.cid)]);
  const c = rows[0];
  if (!c) { res.status(404).json({ error: 'Categoría no encontrada' }); return null; }
  if (req.user.role !== 'admin' && c.created_by !== req.user.id) { res.status(403).json({ error: 'Solo quien la creó o un administrador puede modificarla' }); return null; }
  return c;
}

router.put('/categories/:cid', wrap(async (req, res) => {
  const cur = await loadCategory(req, res);
  if (!cur) return;
  const c = cleanCategory({ ...cur, ...req.body });
  if (c.error) return res.status(400).json(c);
  const { rows } = await db.query('UPDATE categories SET name=$1, color=$2, icon=$3, dash=$4 WHERE id=$5 RETURNING *', [c.name, c.color, c.icon, c.dash, cur.id]);
  // Los elementos que usaban el color anterior de la categoría toman el nuevo
  if (c.color !== cur.color) await db.query('UPDATE features SET color=$1 WHERE kind=$2 AND category=$3 AND color=$4', [c.color, cur.kind, cur.slug, cur.color]);
  res.json(rows[0]);
}));

router.delete('/categories/:cid', wrap(async (req, res) => {
  const cur = await loadCategory(req, res);
  if (!cur) return;
  const fallback = DEFAULT_FALLBACK[cur.kind];
  const r = await db.query('UPDATE features SET category=$1 WHERE kind=$2 AND category=$3', [fallback, cur.kind, cur.slug]);
  await db.query('DELETE FROM categories WHERE id=$1', [cur.id]);
  res.json({ ok: true, moved: r.rowCount, fallback });
}));

// ---------- Usuarios (solo admin) ----------

router.get('/users', requireAdmin, wrap(async (req, res) => {
  const { rows } = await db.query(
    `SELECT id, name, email, role, active, created_at, last_login,
       (SELECT COUNT(*)::int FROM projects p WHERE p.owner_id=users.id) AS project_count
     FROM users ORDER BY created_at`);
  res.json(rows);
}));

router.post('/users', requireAdmin, wrap(async (req, res) => {
  const name = String(req.body.name || '').trim();
  const email = String(req.body.email || '').trim().toLowerCase();
  const password = String(req.body.password || '');
  const role = req.body.role === 'admin' ? 'admin' : 'analista';
  if (!name || !/^\S+@\S+\.\S+$/.test(email)) return res.status(400).json({ error: 'Nombre y correo válidos son obligatorios' });
  if (password.length < 8) return res.status(400).json({ error: 'La contraseña debe tener al menos 8 caracteres' });
  try {
    const { rows } = await db.query(
      'INSERT INTO users (name, email, password_hash, role) VALUES ($1,$2,$3,$4) RETURNING id, name, email, role, active, created_at',
      [name, email, await bcrypt.hash(password, 10), role]);
    res.status(201).json(rows[0]);
  } catch (e) {
    if (e.code === '23505') return res.status(400).json({ error: 'Ya existe un usuario con ese correo' });
    throw e;
  }
}));

router.put('/users/:uid', requireAdmin, wrap(async (req, res) => {
  const uid = Number(req.params.uid);
  if (uid === req.user.id && (req.body.active === false || req.body.role === 'analista')) {
    return res.status(400).json({ error: 'No puedes desactivarte ni quitarte el rol de administrador' });
  }
  const sets = [], vals = [];
  if (typeof req.body.active === 'boolean') { vals.push(req.body.active); sets.push(`active=$${vals.length}`); }
  if (['admin', 'analista'].includes(req.body.role)) { vals.push(req.body.role); sets.push(`role=$${vals.length}`); }
  if (req.body.password) {
    if (String(req.body.password).length < 8) return res.status(400).json({ error: 'La contraseña debe tener al menos 8 caracteres' });
    vals.push(await bcrypt.hash(String(req.body.password), 10)); sets.push(`password_hash=$${vals.length}`);
  }
  if (!sets.length) return res.status(400).json({ error: 'Nada que actualizar' });
  vals.push(uid);
  const { rows } = await db.query(
    `UPDATE users SET ${sets.join(', ')} WHERE id=$${vals.length} RETURNING id, name, email, role, active`, vals);
  if (!rows[0]) return res.status(404).json({ error: 'Usuario no encontrado' });
  res.json(rows[0]);
}));

module.exports = router;
