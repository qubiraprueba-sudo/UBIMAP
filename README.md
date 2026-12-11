# UBIMAP · Herramienta de sondeo y estudio de zona

Aplicación web local (Node.js + PostgreSQL) para crear proyectos de sondeo y mapear la zona de estudio.

## Puesta en marcha

1. Abre el archivo `.env` y escribe la contraseña de tu usuario `postgres` en `DB_PASSWORD`.
2. Doble clic en **`INICIAR_UBIMAP.bat`** (o en una terminal: `npm start`).
3. Entra a <http://localhost:3000>.

Al primer arranque se crean automáticamente las tablas. No existen cuentas predeterminadas: para crear el
primer administrador en una base vacía define `ADMIN_EMAIL` y `ADMIN_PASSWORD` en `.env` (o en Vercel) solo
para ese arranque. Los demás usuarios los crea el administrador en **Usuarios**.

### Base de datos en la nube (Neon)

Si en `.env` defines `DATABASE_URL` (cadena de conexión de Neon), UBIMAP usa esa base en lugar del PostgreSQL local.

## Publicar en Vercel

1. En Vercel: **Add New → Project → Import** el repositorio `UBIMAP` de GitHub (Framework: *Other*; el resto lo toma de `vercel.json`).
2. En **Environment Variables** agrega:
   - `DATABASE_URL` → la cadena de conexión de Neon
   - `JWT_SECRET` → una clave larga y aleatoria
   - `ADMIN_EMAIL` y `ADMIN_PASSWORD` → opcional; solo se usan si la base no tiene ningún usuario
3. **Deploy**. Cada `git push` a `main` vuelve a publicar automáticamente.

El archivo `.env` nunca se sube al repositorio (está en `.gitignore`).

## Flujo de trabajo

1. **Login** → panel de proyectos.
2. **Nuevo proyecto** (asistente en 2 pasos): datos del proyecto + ubicación de la zona de estudio.
3. Solo después de crear el proyecto se abre el **editor de mapa** del proyecto.

## Herramientas del editor

| Herramienta | Atajo | Uso |
|---|---|---|
| Selección | `V` | Seleccionar y editar elementos |
| Punto | `P` | Negocios, viviendas, competencia, colegios, salud, bancos, etc. (dirección automática) |
| Ruta | `R` | Ruta manual (recorrido, reparto, evacuación, peligrosa…) |
| Ruta auto | `A` | Ruta calculada por las vías (auto, a pie, bicicleta) con distancia y tiempo |
| Reparto | `D` | Ruta de reparto optimizada: origen + hasta 99 paradas (clic o puntos del proyecto), orden óptimo, hoja de ruta, navegación en Google Maps |
| Alcance | `T` | Áreas alcanzables en 5/10/15/20/30 min (auto, a pie, bici) — aproximado |
| Zona | `Z` | Zonas roja / amarilla / verde, comercial, residencial, industrial… |
| Radio | `C` | Área de influencia o cobertura con radio en metros |
| Nota | `N` | Notas de campo |
| Distancia / Área | `M` | Mediciones rápidas (se pueden guardar como ruta o zona) |
| Estudiar | — | Estudio de zona: km de vías por tipo, avenidas principales, estado de pistas, negocios por rubro, edificaciones y densidades |

Además:

- **Sectorizar zona**: divide una zona en cuadrícula o hexágonos para asignar equipos (cuenta puntos por sector).
- **Corredor de ruta**: zona a X metros de una ruta/avenida para estudiar sus negocios.
- **Calor**: mapa de calor de la densidad de puntos.
- **Entorno de un punto**: puntos cercanos, competencia más cercana, Street View y "Cómo llegar".
- **Importar clientes (CSV de Excel)**: con coordenadas o ubicando automáticamente por dirección.
- **Vista de calle (hombrecito)**: arrastra el hombrecito amarillo (bajo los controles del mapa) a una calle. Se abre un panel lateral con la imagen de la calle; avanza/retrocede por la calle (↑ ↓), mira las fachadas izquierda/derecha, gira (← →), recorre las calles cercanas una por una y ve los negocios de la calle o alrededor (OpenStreetMap + puntos del proyecto) para agregarlos al proyecto o usar "Marcar aquí". Con `GOOGLE_MAPS_KEY` (opcional) los pasos dados dentro de la imagen también mueven el hombrecito en el mapa.
- **Clima en tiempo real** (botón con la temperatura): condiciones actuales, sensación, viento, UV, calidad del aire, pronóstico por horas y 4 días, y recomendaciones para el trabajo de campo (Open-Meteo).
- **Tránsito y señalización** (botón Tránsito): flechas con el sentido de cada vía (un solo sentido / doble sentido), semáforos, rompemuelles y gibas, PARE y Ceda el paso, cruces peatonales, paraderos, cámaras de velocidad, rotondas y límites de velocidad (OpenStreetMap), más señales detectadas en fotos de calle (Mapillary). Clic en cada ícono para ver el detalle.
- **Capas**: nubes en vivo (satélite GOES-16, NASA/NOAA, cada 10 min), radar de lluvia (RainViewer), lluvia del último día (NASA IMERG), satélite NASA de ayer (VIIRS), luces nocturnas (actividad urbana) y sismos de los últimos 7 días (USGS), con opacidad ajustable.
- **Mapas base extra**: Esri calles y Topográfico; Google y Google satélite con `GOOGLE_MAPS_KEY` (Map Tiles API).
- **Mapillary** en la vista de calle con `MAPILLARY_TOKEN` (gratis): fotos de la comunidad, sincronizadas con el hombrecito.
- **Rotación en 2D**: dial, botones, deslizador y teclas Q/E.
- **Vista 3D**: panel con ejes X/Y/Z (planta, frente, lateral, isométrica), rotación e inclinación libres, órbita automática, relieve exagerable, altura de edificios y zonas, sombreado y dirección del sol. Clic derecho + arrastrar para rotar; teclas Q/E girar y W/S inclinar.
- **Vías**: clasifica por color avenidas, vías expresas, colectoras, calles, trochas y peatonales.
- **3D**: edificios en 3D, relieve del terreno y zonas extruidas.
- **Mapas base**: calles, claro, oscuro, satélite, híbrido y OSM.
- **Imprimir**: plano en A4/A3/Carta/Oficio con leyenda, escala, norte, resumen, anexo de elementos y anexo de estudios (imprimir o guardar como PDF).
- **Exportar**: GeoJSON (QGIS/ArcGIS), CSV de puntos (Excel) e imagen PNG. **Importar** GeoJSON.

## Estructura

```
server/   index.js (servidor), db.js (esquema PostgreSQL), auth.js (login/JWT), routes.js (API)
public/   login.html, dashboard.html, map.html (editor), print.html (plano)
          js/map/core.js (capas y categorías), editor.js, analysis.js (estudio de zona)
```

## Servicios externos usados (gratuitos, requieren internet)

OpenFreeMap (mapa vectorial y edificios), Esri World Imagery (satélite), OpenStreetMap Nominatim (búsqueda de direcciones),
Overpass API (estudio de zona), routing.openstreetmap.de (rutas automáticas) y AWS Terrain Tiles (relieve 3D).
