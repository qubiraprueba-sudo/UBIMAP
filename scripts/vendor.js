// Copia las librerías del mapa desde node_modules a public/vendor (local y en el build de Vercel)
const fs = require('fs');
const path = require('path');
const root = path.join(__dirname, '..');
const out = path.join(root, 'public', 'vendor');
const nm = (...p) => path.join(root, 'node_modules', ...p);
const copies = [
  [nm('maplibre-gl', 'dist', 'maplibre-gl.js'), 'maplibre/maplibre-gl.js'],
  [nm('maplibre-gl', 'dist', 'maplibre-gl.css'), 'maplibre/maplibre-gl.css'],
  [nm('@mapbox', 'mapbox-gl-draw', 'dist', 'mapbox-gl-draw.js'), 'draw/mapbox-gl-draw.js'],
  [nm('@mapbox', 'mapbox-gl-draw', 'dist', 'mapbox-gl-draw.css'), 'draw/mapbox-gl-draw.css'],
  [nm('@turf', 'turf', 'turf.min.js'), 'turf.min.js'],
  [nm('lucide', 'dist', 'umd', 'lucide.min.js'), 'lucide.min.js'],
];
for (const [src, dst] of copies) {
  const target = path.join(out, dst);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.copyFileSync(src, target);
}
console.log(`[vendor] ${copies.length} librerías copiadas a public/vendor`);
