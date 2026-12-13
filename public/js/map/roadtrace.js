/* =========================================================
   UBIMAP — Trazar pistas de una zona
   Toma todas las vías de OpenStreetMap dentro de una zona (o radio),
   las recorta al contorno y las guarda como Rutas (una por calle).
   ========================================================= */
/* Tipos de vía del diálogo. sub = subtipo propio (las "path" de OSM se separan en peatonal, escalera y ciclovía).
   cat = categoría de ruta propia (color y línea discontinua); sin cat usa la categoría elegida */
const RT_TYPES = [
  { id: 'principal', name: 'Avenidas y vías principales', subs: ['motorway', 'primary', 'secondary', 'tertiary'], on: true },
  { id: 'minor', name: 'Calles residenciales', subs: ['minor'], on: true },
  { id: 'service', name: 'Pasajes y vías de servicio', subs: ['service'], on: true },
  { id: 'track', name: 'Trochas (caminos de tierra)', subs: ['track'], on: true, cat: 'trocha', group: 'Trochas' },
  { id: 'unpaved', name: 'Calles sin asfaltar (tierra, afirmado)', subs: ['unpaved'], on: true, cat: 'sinasfaltar', group: 'Calles sin asfaltar' },
  { id: 'foot', name: 'Peatonales y veredas', subs: ['foot'], on: false, cat: 'peatonal', group: 'Peatonales' },
  { id: 'steps', name: 'Escaleras', subs: ['steps'], on: false, cat: 'escalera', group: 'Escaleras' },
  { id: 'cycle', name: 'Ciclovías', subs: ['cycle'], on: false, cat: 'ciclovia', group: 'Ciclovías' },
];
const RT_VEH = ['motorway', 'primary', 'secondary', 'tertiary', 'minor', 'service'];
const rtSub = (hw, cls, surface) => cls === 'path' ? (hw === 'steps' ? 'steps' : hw === 'cycleway' ? 'cycle' : 'foot')
  : RT_VEH.includes(cls) && UNPAVED.has(surface) ? 'unpaved' : cls;
const rtType = (sub) => RT_TYPES.find((t) => t.subs.includes(sub));
const RT_HW_NAME = { motorway: 'Autopista', trunk: 'Vía expresa', primary: 'Avenida principal', secondary: 'Avenida', tertiary: 'Vía colectora',
  residential: 'Calle', unclassified: 'Calle', living_street: 'Calle', road: 'Calle', service: 'Pasaje / servicio', track: 'Trocha',
  footway: 'Peatonal', path: 'Sendero', pedestrian: 'Peatonal', cycleway: 'Ciclovía', steps: 'Escalera' };

/* Trochas, peatonales, escaleras y ciclovías llevan su propia categoría (color y línea discontinua) */
const rtCatFor = (r, cat) => rtType(r.main.sub)?.cat || cat;
const rtKey = (c) => `${c[0].toFixed(7)},${c[1].toFixed(7)}`;
const rtRound = (c) => [+c[0].toFixed(7), +c[1].toFixed(7)];

async function rtOverpass(geom, onStep = () => {}) {
  if (turf.area(geom) > 30e6) throw new Error('La zona es demasiado grande (máx. 30 km²).');
  const q = `[out:json][timeout:60];way["highway"](poly:"${polyString(geom)}");out tags geom;`;
  onStep('Consultando calles de OpenStreetMap… (puede tardar hasta 1 minuto)');
  return ovRun(q, 70000);
}

/* Consulta Overpass: servidor de UBIMAP (otra IP) y servidores públicos a la vez; gana la primera respuesta válida */
async function ovRun(q, ms = 70000) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), ms);
  const direct = async (url) => {
    const r = await fetch(url, { method: 'POST', body: 'data=' + encodeURIComponent(q), headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, signal: ctrl.signal });
    const text = await r.text();
    if (!r.ok) throw new Error(r.status);
    const j = JSON.parse(text); // páginas de error en XML/HTML caen aquí
    // Algunos servidores responden 200 con un error (bloqueo, base caída)
    if (!Array.isArray(j.elements) || j.error || /error/i.test(j.remark || '')) throw new Error('error');
    return j.elements;
  };
  const viaServer = async () => { const r = await API.post('/overpass', { q }); if (!Array.isArray(r.elements)) throw new Error('error'); return r.elements; };
  try {
    return await Promise.any([viaServer(), ...['https://maps.mail.ru/osm/tools/overpass/api/interpreter', 'https://overpass-api.de/api/interpreter', 'https://overpass.kumi.systems/api/interpreter', 'https://overpass.private.coffee/api/interpreter'].map(direct)]);
  } catch (e) {
    throw new Error('Los servidores de OpenStreetMap están saturados o no responden en este momento. Espera un minuto y vuelve a intentarlo.');
  } finally { clearTimeout(timer); ctrl.abort(); }
}

/* Recorta una línea al polígono: devuelve los tramos que quedan dentro */
function rtClip(coords, poly, border) {
  const line = turf.lineString(coords);
  const inside = (cs) => {
    const ln = turf.lineString(cs), L = turf.length(ln, { units: 'meters' });
    return L > 3 && turf.booleanPointInPolygon(turf.along(ln, L / 2, { units: 'meters' }), poly);
  };
  if (!turf.lineIntersect(line, border).features.length) return inside(coords) ? [coords] : [];
  return turf.lineSplit(line, border).features.map((f) => f.geometry.coordinates).filter(inside);
}

/* Une tramos que comparten extremos en cadenas continuas */
function rtChain(pieces) {
  const lines = pieces.map((p) => p.slice());
  let merged = true;
  while (merged) {
    merged = false;
    outer: for (let i = 0; i < lines.length; i++) {
      for (let j = i + 1; j < lines.length; j++) {
        const a = lines[i], b = lines[j];
        const a0 = rtKey(a[0]), a1 = rtKey(a[a.length - 1]), b0 = rtKey(b[0]), b1 = rtKey(b[b.length - 1]);
        let r = null;
        if (a1 === b0) r = a.concat(b.slice(1));
        else if (a1 === b1) r = a.concat(b.slice().reverse().slice(1));
        else if (a0 === b1) r = b.concat(a.slice(1));
        else if (a0 === b0) r = b.slice().reverse().concat(a.slice(1));
        if (r) { lines[i] = r; lines.splice(j, 1); merged = true; break outer; }
      }
    }
  }
  return lines;
}

/* Agrupa en componentes conectados (para las vías sin nombre) */
function rtComponents(items) {
  const parent = items.map((_, i) => i);
  const find = (i) => (parent[i] === i ? i : (parent[i] = find(parent[i])));
  const seen = new Map();
  items.forEach((it, i) => it.coords.forEach((c, k) => {
    if (k !== 0 && k !== it.coords.length - 1) return;
    const key = rtKey(c);
    if (seen.has(key)) parent[find(i)] = find(seen.get(key)); else seen.set(key, i);
  }));
  const groups = new Map();
  items.forEach((it, i) => { const r = find(i); if (!groups.has(r)) groups.set(r, []); groups.get(r).push(it); });
  return [...groups.values()];
}

/* Calcula las rutas a crear */
function rtBuild(elements, zone, opts) {
  const poly = turf.feature(zone.geometry);
  const border = turf.polygonToLine(poly);
  const borderF = border.type === 'FeatureCollection' ? turf.featureCollection(border.features) : border;
  const allowed = new Set(RT_TYPES.filter((t) => opts.types.includes(t.id)).flatMap((t) => t.subs));
  const pieces = [];
  for (const el of elements) {
    const t = el.tags || {};
    const cls = HW_CLASS[t.highway];
    const sub = cls && rtSub(t.highway, cls, t.surface);
    if (el.type !== 'way' || !el.geometry || !cls || !allowed.has(sub) || t.area === 'yes') continue;
    const coords = el.geometry.map((g) => rtRound([g.lon, g.lat]));
    if (coords.length < 2) continue;
    let parts;
    try { parts = border.type === 'FeatureCollection' ? border.features.reduce((acc, b) => acc.flatMap((c) => rtClip(c, poly, b)), [coords]) : rtClip(coords, poly, borderF); } catch (e) { continue; }
    for (const p of parts) pieces.push({ coords: p.map(rtRound), name: t.name || t.ref || '', hw: t.highway, cls, sub, fam: rtType(sub)?.cat || 'via', osm: el.id, surface: t.surface || '', oneway: t.oneway === 'yes' || t.oneway === '-1' });
  }
  // Agrupar
  let groups = [];
  if (opts.byStreet) {
    const named = new Map();
    const unnamed = [];
    for (const p of pieces) {
      // Se agrupa por nombre y por familia: una escalera no se une con la calle del mismo nombre
      if (!p.name) { unnamed.push(p); continue; }
      const k = `${p.fam}|${p.name}`;
      if (!named.has(k)) named.set(k, []);
      named.get(k).push(p);
    }
    groups = [...named.values()].map((items) => ({ name: items[0].name, items }));
    const fams = new Map();
    unnamed.forEach((p) => { if (!fams.has(p.fam)) fams.set(p.fam, []); fams.get(p.fam).push(p); });
    for (const list of fams.values()) rtComponents(list).forEach((items) => groups.push({ name: '', items }));
  } else {
    groups = pieces.map((p) => ({ name: p.name, items: [p] }));
  }
  const rank = ['motorway', 'primary', 'secondary', 'tertiary', 'minor', 'service', 'unpaved', 'track', 'foot', 'steps', 'cycle'];
  // La numeración "s/n" sigue a la mayor existente en el proyecto (se reinicia si se eliminaron)
  let sn = (typeof S !== 'undefined' ? S.features : []).reduce((mx, f) => { const m = / s\/n (\d+)$/.exec(f.name || ''); return m ? Math.max(mx, +m[1]) : mx; }, 0);
  const out = groups.map((g) => {
    const lines = rtChain(g.items.map((i) => i.coords)).filter((l) => l.length > 1);
    if (!lines.length) return null;
    const geometry = lines.length === 1 ? { type: 'LineString', coordinates: lines[0] } : { type: 'MultiLineString', coordinates: lines };
    const main = g.items.slice().sort((a, b) => rank.indexOf(a.sub) - rank.indexOf(b.sub))[0];
    const length = turf.length(geometry, { units: 'meters' });
    return { name: g.name, main, geometry, length, items: g.items };
  }).filter(Boolean).filter((r) => r.length >= (opts.minLen || 0));
  out.sort((a, b) => rank.indexOf(a.main.sub) - rank.indexOf(b.main.sub) || b.length - a.length);
  out.forEach((r) => { if (!r.name) r.name = `${RT_HW_NAME[r.main.hw] || 'Vía'} s/n ${++sn}`; });
  return out;
}

/* Diálogo principal. zone opcional: si falta se elige de la lista */
function roadTraceDialog(zone) {
  const zones = S.features.filter((x) => (x.kind === 'zone' || x.kind === 'radius') && /Polygon/.test(x.geometry?.type));
  if (!zones.length) return toast('Primero dibuja una zona (módulo Zona) que cubra las calles a trazar.', 'info', 5000);
  if (!zone) zone = zones.find((z) => z.category === 'estudio') || zones[0];
  const cats = UBM.CATS.route;
  const m = openModal({
    title: 'Trazar pistas de la zona',
    subtitle: 'Delinea como Rutas todas las calles de OpenStreetMap que están dentro de la zona.',
    body: `<div class="rt-opts">
      <div class="field"><label>Zona</label><select class="input" id="rtZone">${zones.map((z) => `<option value="${z.id}" ${z.id === zone.id ? 'selected' : ''}>${esc(z.name)} · ${esc(UBM.cat(z.kind, z.category).name)}</option>`).join('')}</select></div>
      <div class="field"><label>Tipos de vía</label>
        <div style="display:grid;gap:6px">${RT_TYPES.map((t) => `<label style="display:flex;gap:8px;align-items:center;font-size:13px"><input type="checkbox" data-rt="${t.id}" ${t.on ? 'checked' : ''}> ${t.name}${t.cat ? `<i title="Color propio" style="margin-left:auto;width:26px;border-top:4px dashed ${UBM.cat('route', t.cat).color}"></i>` : ''}</label>`).join('')}</div></div>
      <div class="row" style="gap:12px">
        <div class="field" style="flex:1"><label>Categoría de ruta <span class="subtle" style="font-weight:400">(para calles y avenidas)</span></label><select class="input" id="rtCat">${cats.map((c) => `<option value="${c.id}">${esc(c.name)}</option>`).join('')}</select></div>
        <div class="field" style="flex:0 0 120px"><label>Largo mínimo (m)</label><input class="input" id="rtMin" type="number" min="0" value="15"></div>
      </div>
      <label style="display:flex;gap:8px;align-items:center;font-size:13px;margin-bottom:6px"><input type="checkbox" id="rtStreet" checked> Una ruta por calle (unir los tramos con el mismo nombre)</label>
      <label style="display:flex;gap:8px;align-items:center;font-size:13px"><input type="checkbox" id="rtSkip" checked> Omitir calles ya trazadas en esta zona</label>
      </div><div id="rtRes" style="margin-top:12px"></div>`,
    foot: '<button class="btn" data-close>Cancelar</button><button class="btn rt-back" id="rtBack" title="Volver a las opciones"><i data-lucide="sliders-horizontal"></i> Opciones</button><button class="btn" id="rtPrev"><i data-lucide="eye"></i> Vista previa</button><button class="btn btn-primary" id="rtOk" disabled><i data-lucide="spline"></i> Crear rutas</button>',
    onClose: () => setTemp([]),
  });
  const el = m.el, $r = el.querySelector('#rtRes'), okB = el.querySelector('#rtOk');
  let cache = { zid: null, elements: null }, result = null;
  const opts = () => ({
    types: [...el.querySelectorAll('[data-rt]:checked')].map((c) => c.dataset.rt),
    byStreet: el.querySelector('#rtStreet').checked,
    minLen: Math.max(0, +el.querySelector('#rtMin').value || 0),
  });
  const curZone = () => S.features.find((z) => z.id === Number(el.querySelector('#rtZone').value));
  const invalidate = () => { result = null; okB.disabled = true; setTemp([]); };
  el.querySelectorAll('input, select').forEach((i) => i.addEventListener('change', invalidate));

  const preview = async () => {
    const z = curZone(), o = opts();
    if (!o.types.length) return toast('Elige al menos un tipo de vía', 'info');
    const pb = el.querySelector('#rtPrev'); pb.disabled = true;
    try {
      if (cache.zid !== z.id) {
        const step = (t) => { $r.innerHTML = `<p class="subtle" style="font-size:12.5px;margin:0">${esc(t)}</p>`; };
        step('Consultando calles de OpenStreetMap…');
        cache = { zid: z.id, elements: await rtOverpass(z.geometry, step) };
      }
      let list = rtBuild(cache.elements, z, o);
      const done = new Set(S.features.filter((x) => x.kind === 'route' && x.properties?.zona_id === z.id).map((x) => x.properties?.calle));
      const skipped = el.querySelector('#rtSkip').checked ? list.filter((r) => done.has(r.name)).length : 0;
      if (skipped) list = list.filter((r) => !done.has(r.name));
      result = { zone: z, list };
      const km = list.reduce((s, r) => s + r.length, 0);
      const cat = el.querySelector('#rtCat').value;
      setTemp(list.map((r) => ({ type: 'Feature', geometry: r.geometry, properties: { color: UBM.cat('route', rtCatFor(r, cat)).color } })));
      // Lista agrupada: vías (categoría elegida) y luego cada tipo con color propio
      const groupsHTML = [{ name: 'Calles y avenidas', cat, test: (r) => !rtType(r.main.sub)?.cat, solid: true }]
        .concat(RT_TYPES.filter((t) => t.cat).map((t) => ({ name: t.group, cat: t.cat, test: (r) => rtType(r.main.sub)?.cat === t.cat })))
        .map((g) => {
          const items = list.filter(g.test);
          if (!items.length) return '';
          const c = UBM.cat('route', g.cat);
          return `<div class="rt-gh"><i style="border-top:4px ${g.solid ? 'solid' : 'dashed'} ${c.color}"></i><b>${esc(g.name)}</b><span>${items.length} · ${fmtDist(items.reduce((a, r) => a + r.length, 0))}</span></div>`
            + items.map((r) => `<div class="rt-it"><span><i style="background:${c.color}"></i>${esc(r.name)}</span><span class="subtle">${fmtDist(r.length)}</span></div>`).join('');
        }).join('');
      try { S.map.fitBounds(turf.bbox(z.geometry), { padding: el.classList.contains('rt-float') ? { top: 60, bottom: 60, left: 60, right: 400 } : 60, maxZoom: 17 }); } catch (e) { /* */ }
      $r.innerHTML = list.length ? `
        <div class="stat-grid" style="margin-bottom:8px"><div class="stat"><b>${list.length}</b><span>Rutas a crear</span></div><div class="stat"><b>${fmtDist(km)}</b><span>Longitud total</span></div></div>
        ${skipped ? `<p class="subtle" style="font-size:12px;margin:0 0 6px">${skipped} calles omitidas (ya trazadas).</p>` : ''}
        <div class="rt-list">${groupsHTML}
        </div>` : `<p class="subtle" style="font-size:12.5px;margin:0">${skipped ? 'Todas las calles de esta zona ya están trazadas.' : 'No se encontraron vías de esos tipos dentro de la zona.'}</p>`;
      okB.disabled = !list.length;
      okB.innerHTML = `<i data-lucide="spline"></i> Crear ${list.length} rutas`; icons(okB);
    } catch (e) { $r.innerHTML = `<p style="color:var(--danger);font-size:12.5px;margin:0">${esc(e.message)}</p>`; cache = { zid: null }; }
    finally { pb.disabled = false; }
  };
  // Vista previa: el diálogo pasa a ventana flotante para ver las calles en el mapa
  const setFloat = (on) => { el.classList.toggle('rt-float', on); };
  el.querySelector('#rtPrev').onclick = async () => { setFloat(true); await preview(); };
  el.querySelector('#rtBack').onclick = () => setFloat(false);
  okB.onclick = async () => {
    if (!result) return;
    const cat = el.querySelector('#rtCat').value, z = result.zone;
    const body = result.list.map((r) => ({
      kind: 'route', category: rtCatFor(r, cat), name: r.name, color: UBM.cat('route', rtCatFor(r, cat)).color, geometry: r.geometry,
      description: `Trazada automáticamente desde OpenStreetMap (zona "${z.name}").`,
      properties: {
        modo: r.main.sub === 'cycle' ? 'Bicicleta' : ['foot', 'steps'].includes(r.main.sub) ? 'Peatonal' : 'Vehicular',
        calle: r.name, tipo_via: RT_HW_NAME[r.main.hw] || r.main.hw, zona_id: z.id, zona: z.name,
        ...(r.main.surface ? { superficie: r.main.surface } : {}),
        ...(r.items.some((i) => i.oneway) ? { un_sentido: 'Sí' } : {}),
        osm_ways: [...new Set(r.items.map((i) => i.osm))].join(','),
        length_m: Math.round(r.length),
      },
    }));
    okB.disabled = true;
    try {
      saving(true);
      const created = [];
      for (let i = 0; i < body.length; i += 500) created.push(...await API.post(`/projects/${PID}/features`, body.slice(i, i + 500)));
      S.features.push(...created);
      m.close();
      refreshMap(); renderList(); renderAnalysis();
      toast(`${created.length} rutas trazadas en "${z.name}"`, 'success', 4000);
    } catch (e) { toast(e.message, 'error'); okB.disabled = false; } finally { saving(false); }
  };
  preview();
}
