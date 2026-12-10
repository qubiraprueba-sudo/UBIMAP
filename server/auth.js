const express = require('express');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const db = require('./db');

const COOKIE = 'ubimap_session';
const SECRET = () => process.env.JWT_SECRET || 'cambia-esta-clave-en-produccion';

function sign(user) {
  return jwt.sign({ id: user.id, role: user.role, name: user.name }, SECRET(), { expiresIn: '12h' });
}

function setCookie(res, token) {
  res.cookie(COOKIE, token, { httpOnly: true, sameSite: 'lax', secure: !!res.req?.secure, maxAge: 12 * 3600 * 1000 });
}

// Middleware para la API: responde 401 si no hay sesión válida
async function requireAuth(req, res, next) {
  const token = req.cookies[COOKIE];
  if (!token) return res.status(401).json({ error: 'No autenticado' });
  try {
    const payload = jwt.verify(token, SECRET());
    const { rows } = await db.query('SELECT id, name, email, role, active FROM users WHERE id=$1', [payload.id]);
    if (!rows[0] || !rows[0].active) return res.status(401).json({ error: 'Sesión inválida' });
    req.user = rows[0];
    next();
  } catch {
    return res.status(401).json({ error: 'Sesión expirada' });
  }
}

// Middleware para páginas HTML: redirige al login
function requirePage(req, res, next) {
  const token = req.cookies[COOKIE];
  try {
    jwt.verify(token || '', SECRET());
    next();
  } catch {
    res.redirect('/login');
  }
}

function requireAdmin(req, res, next) {
  if (req.user?.role !== 'admin') return res.status(403).json({ error: 'Solo administradores' });
  next();
}

const router = express.Router();

router.post('/login', async (req, res) => {
  const email = String(req.body.email || '').trim().toLowerCase();
  const password = String(req.body.password || '');
  if (!email || !password) return res.status(400).json({ error: 'Ingresa correo y contraseña' });
  const { rows } = await db.query('SELECT * FROM users WHERE email=$1', [email]);
  const user = rows[0];
  if (!user || !user.active || !(await bcrypt.compare(password, user.password_hash))) {
    return res.status(401).json({ error: 'Correo o contraseña incorrectos' });
  }
  await db.query('UPDATE users SET last_login=now() WHERE id=$1', [user.id]);
  setCookie(res, sign(user));
  res.json({ id: user.id, name: user.name, email: user.email, role: user.role });
});

router.post('/logout', (req, res) => {
  res.clearCookie(COOKIE);
  res.json({ ok: true });
});

router.get('/me', requireAuth, (req, res) => res.json(req.user));

router.post('/password', requireAuth, async (req, res) => {
  const { current, next: nueva } = req.body;
  if (!nueva || String(nueva).length < 8) return res.status(400).json({ error: 'La nueva contraseña debe tener al menos 8 caracteres' });
  const { rows } = await db.query('SELECT password_hash FROM users WHERE id=$1', [req.user.id]);
  if (!(await bcrypt.compare(String(current || ''), rows[0].password_hash))) {
    return res.status(400).json({ error: 'La contraseña actual no es correcta' });
  }
  await db.query('UPDATE users SET password_hash=$1 WHERE id=$2', [await bcrypt.hash(String(nueva), 10), req.user.id]);
  res.json({ ok: true });
});

module.exports = { router, requireAuth, requirePage, requireAdmin, COOKIE };
