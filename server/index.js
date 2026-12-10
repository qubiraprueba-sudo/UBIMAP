// Arranque local: node server/index.js
const app = require('./app'); // carga primero el .env
const db = require('./db');

const PORT = Number(process.env.PORT || 3000);
db.init()
  .then(() => app.listen(PORT, () => console.log(`\n  UBIMAP listo en  http://localhost:${PORT}\n`)))
  .catch((e) => {
    console.error('\n[db] No se pudo conectar a PostgreSQL:', e.message);
    console.error('     Revisa DATABASE_URL (o DB_HOST / DB_PORT / DB_USER / DB_PASSWORD) en el archivo .env\n');
    process.exit(1);
  });
