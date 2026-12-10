require('dotenv').config({ path: require('path').join(__dirname, '..', '.env'), quiet: true });
const path = require('path');
const express = require('express');
const cookieParser = require('cookie-parser');
const db = require('./db');
const auth = require('./auth');
const api = require('./routes');

const app = express();
const PUBLIC = path.join(__dirname, '..', 'public');

app.set('trust proxy', 1);
app.use(express.json({ limit: '15mb' }));
app.use(cookieParser());

// Inicializa la base (tablas + admin) una sola vez por instancia; sirve local y en Vercel
let ready;
app.use(async (req, res, next) => {
  try {
    ready = ready || db.init();
    await ready;
    next();
  } catch (e) {
    ready = null;
    console.error('[db]', e.message);
    res.status(503).json({ error: 'No se pudo conectar a la base de datos' });
  }
});

app.use('/api/auth', auth.router);
app.use('/api', api);

// Páginas
app.get('/login', (req, res) => res.sendFile(path.join(PUBLIC, 'login.html')));
app.get('/', auth.requirePage, (req, res) => res.sendFile(path.join(PUBLIC, 'dashboard.html')));
app.get('/proyecto/:id', auth.requirePage, (req, res) => res.sendFile(path.join(PUBLIC, 'map.html')));
app.get('/proyecto/:id/imprimir', auth.requirePage, (req, res) => res.sendFile(path.join(PUBLIC, 'print.html')));
app.use(express.static(PUBLIC, { index: false }));

app.use('/api', (req, res) => res.status(404).json({ error: 'Ruta no encontrada' }));
app.use((err, req, res, next) => {
  console.error(err);
  res.status(500).json({ error: 'Error interno del servidor' });
});

module.exports = app;
