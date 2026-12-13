const { Pool, Client } = require('pg');
const bcrypt = require('bcryptjs');

const cfg = {
  host: process.env.DB_HOST || 'localhost',
  port: Number(process.env.DB_PORT || 5432),
  user: process.env.DB_USER || 'postgres',
  password: process.env.DB_PASSWORD || '',
  database: process.env.DB_NAME || 'ubimap',
};

// Si existe DATABASE_URL (p. ej. Neon) se usa esa conexión con SSL; si no, PostgreSQL local con DB_*
const URL_CFG = process.env.DATABASE_URL
  ? { connectionString: process.env.DATABASE_URL, ssl: { rejectUnauthorized: true }, max: process.env.VERCEL ? 3 : 10, idleTimeoutMillis: 30000 }
  : null;
const label = () => (URL_CFG ? new URL(process.env.DATABASE_URL).host + ' (remoto)' : `${cfg.host}:${cfg.port}/${cfg.database}`);

let pool;

async function ensureDatabase() {
  if (URL_CFG) return; // en Neon la base ya existe
  const admin = new Client({ ...cfg, database: 'postgres' });
  await admin.connect();
  const { rowCount } = await admin.query('SELECT 1 FROM pg_database WHERE datname = $1', [cfg.database]);
  if (!rowCount) {
    if (!/^[a-zA-Z0-9_]+$/.test(cfg.database)) throw new Error('DB_NAME inválido');
    await admin.query(`CREATE DATABASE ${cfg.database} ENCODING 'UTF8'`);
    console.log(`[db] Base de datos "${cfg.database}" creada`);
  }
  await admin.end();
}

const SCHEMA = `
CREATE TABLE IF NOT EXISTS users (
  id            SERIAL PRIMARY KEY,
  name          VARCHAR(120) NOT NULL,
  email         VARCHAR(160) NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  role          VARCHAR(20) NOT NULL DEFAULT 'analista',
  active        BOOLEAN NOT NULL DEFAULT TRUE,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_login    TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS projects (
  id            SERIAL PRIMARY KEY,
  owner_id      INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  code          VARCHAR(30),
  name          VARCHAR(160) NOT NULL,
  description   TEXT,
  client        VARCHAR(160),
  purpose       VARCHAR(60),
  location_name VARCHAR(255),
  center_lng    DOUBLE PRECISION NOT NULL,
  center_lat    DOUBLE PRECISION NOT NULL,
  zoom          DOUBLE PRECISION NOT NULL DEFAULT 15,
  status        VARCHAR(20) NOT NULL DEFAULT 'activo',
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS features (
  id            SERIAL PRIMARY KEY,
  project_id    INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  kind          VARCHAR(20) NOT NULL,          -- poi | route | zone | radius | note
  category      VARCHAR(40) NOT NULL,
  name          VARCHAR(200) NOT NULL,
  description   TEXT,
  color         VARCHAR(9) NOT NULL DEFAULT '#2563eb',
  properties    JSONB NOT NULL DEFAULT '{}'::jsonb,
  geometry      JSONB NOT NULL,
  visible       BOOLEAN NOT NULL DEFAULT TRUE,
  created_by    INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_features_project ON features(project_id);

CREATE TABLE IF NOT EXISTS categories (
  id          SERIAL PRIMARY KEY,
  kind        VARCHAR(20) NOT NULL,
  slug        VARCHAR(40) NOT NULL,
  name        VARCHAR(80) NOT NULL,
  color       VARCHAR(9) NOT NULL DEFAULT '#64748b',
  icon        VARCHAR(40),
  dash        BOOLEAN NOT NULL DEFAULT FALSE,
  created_by  INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (kind, slug)
);

CREATE TABLE IF NOT EXISTS activity (
  id          SERIAL PRIMARY KEY,
  project_id  INTEGER REFERENCES projects(id) ON DELETE CASCADE,
  user_id     INTEGER REFERENCES users(id) ON DELETE SET NULL,
  action      VARCHAR(40) NOT NULL,
  detail      TEXT,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_activity_project ON activity(project_id);

-- Proyectos vinculados: project_id muestra y edita los elementos de source_id (de los tipos en kinds)
CREATE TABLE IF NOT EXISTS project_links (
  id          SERIAL PRIMARY KEY,
  project_id  INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  source_id   INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  kinds       TEXT[] NOT NULL DEFAULT '{poi,route,zone,radius,note}',
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (project_id, source_id),
  CHECK (project_id <> source_id)
);
CREATE INDEX IF NOT EXISTS idx_links_source ON project_links(source_id);
ALTER TABLE projects ADD COLUMN IF NOT EXISTS settings JSONB NOT NULL DEFAULT '{}'::jsonb;
`;

async function doInit() {
  await ensureDatabase();
  pool = new Pool(URL_CFG || cfg);
  pool.on('error', (e) => console.error('[db] Error de conexión inactiva:', e.message));
  await pool.query(SCHEMA);

  const { rows } = await pool.query('SELECT COUNT(*)::int AS n FROM users');
  // Solo crea un administrador inicial si la base está vacía Y se definieron ADMIN_EMAIL / ADMIN_PASSWORD.
  // No hay cuentas ni contraseñas predeterminadas en el código.
  if (rows[0].n === 0 && process.env.ADMIN_EMAIL && process.env.ADMIN_PASSWORD) {
    const email = process.env.ADMIN_EMAIL.toLowerCase();
    const pass = process.env.ADMIN_PASSWORD;
    const hash = await bcrypt.hash(pass, 10);
    await pool.query(
      "INSERT INTO users (name, email, password_hash, role) VALUES ($1,$2,$3,'admin')",
      ['Administrador', email, hash]
    );
    console.log(`[db] Usuario administrador creado: ${email}`);
  } else if (rows[0].n === 0) {
    console.warn('[db] No hay usuarios. Define ADMIN_EMAIL y ADMIN_PASSWORD para crear el administrador inicial.');
  }
  console.log(`[db] Conectado a PostgreSQL ${label()}`);
}

let initPromise;
function init() {
  initPromise = initPromise || doInit().catch((e) => { initPromise = null; throw e; });
  return initPromise;
}

function query(text, params) {
  return pool.query(text, params);
}

async function log(projectId, userId, action, detail) {
  try {
    await pool.query(
      'INSERT INTO activity (project_id, user_id, action, detail) VALUES ($1,$2,$3,$4)',
      [projectId, userId, action, detail || null]
    );
  } catch (e) { /* el registro de actividad nunca debe romper la petición */ }
}

module.exports = { init, query, log };
