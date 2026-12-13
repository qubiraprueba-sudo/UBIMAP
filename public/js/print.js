/* UBIMAP — composición del plano para impresión */
const PID = Number(location.pathname.split('/')[2]);
const PAPER = { A4: [297, 210], A3: [420, 297], letter: [279.4, 215.9], legal: [355.6, 215.9] };
const KIND_SVG = { poi: 'MapPin', route: 'Route', zone: 'Hexagon', radius: 'CircleDot', note: 'StickyNote' };
const svgIcon = (Name) => lucide.createElement(lucide.icons[Name] || lucide.icons.MapPin).outerHTML;
const setStatus = (t, done) => {
  document.getElementById('status').innerHTML = done ? `<span style="color:#4ade80">●</span><span>${esc(t)}</span>` : `<span class="spinner"></span><span>${esc(t)}</span>`;
};

async function main() {
  icons();
  const cfg = JSON.parse(localStorage.getItem(`ubm-print-${PID}`) || 'null');
  const [me, project, all] = await Promise.all([API.get('/auth/me'), API.get(`/projects/${PID}`), API.get(`/projects/${PID}/features?linked=1`), loadCustomCats()]);
  await UBM.gInit(await API.get('/config').catch(() => ({})));
  const opts = cfg || {
    title: project.name, subtitle: project.location_name, paper: 'A4', orientation: 'landscape', legend: true, table: true, study: true,
    view: { center: [project.center_lng, project.center_lat], zoom: project.zoom, bearing: 0, pitch: 0 }, basemap: 'calles', hidden: [],
  };
  const hidden = new Set(opts.hidden || []);
  const feats = all.filter((f) => f.visible && !hidden.has(f.kind));
  document.title = `${opts.title} · UBIMAP`;

  let [W, H] = PAPER[opts.paper] || PAPER.A4;
  if (opts.orientation === 'portrait') [W, H] = [H, W];
  document.getElementById('pageSize').textContent = `@page { size: ${W}mm ${H}mm; margin: 0; } .sheet { width: ${W}mm; height: ${H}mm; }`;
  const chip = document.getElementById('paperChip');
  if (chip) chip.textContent = `${opts.paper === 'letter' ? 'Carta' : opts.paper === 'legal' ? 'Oficio' : opts.paper} · ${opts.orientation === 'portrait' ? 'Vertical' : 'Horizontal'}`;

  const today = new Date().toLocaleDateString('es-PE', { day: '2-digit', month: 'long', year: 'numeric' });
  const header = (sub) => `
    <div class="hdr">
      <div class="brand"><div class="logo-mark"><i data-lucide="map-pinned"></i></div>UBIMAP</div>
      <div class="ttl"><h1>${esc(opts.title)}</h1><p>${esc(sub || opts.subtitle || '')}</p></div>
      <dl class="meta">
        <dt>Código</dt><dd>${esc(project.code || '—')}</dd>
        <dt>Cliente</dt><dd>${esc(project.client || '—')}</dd>
        <dt>Elaborado</dt><dd>${esc(me.name)}</dd>
        <dt>Fecha</dt><dd>${today}</dd>
      </dl>
    </div>`;
  const footer = (pg) => `<div class="ftr"><span>Cartografía © colaboradores de OpenStreetMap · OpenFreeMap · Esri. Medidas aproximadas, referenciales.</span><span>Sistema WGS84 · ${pg}</span></div>`;

  // ---------- Leyenda y resumen ----------
  const by = (k) => feats.filter((f) => f.kind === k);
  let legend = '';
  for (const k of ['poi', 'zone', 'radius', 'route', 'note']) {
    const cats = UBM.CATS[k].map((c) => ({ c, list: by(k).filter((f) => f.category === c.id) })).filter((x) => x.list.length);
    if (!cats.length) continue;
    legend += `<div class="lg-k">${UBM.KIND_LABEL[k]}</div>`;
    for (const { c, list } of cats) {
      const color = list[0].color || c.color;
      const sw = k === 'poi' || k === 'note' ? `<span class="sw" style="background:${color}">${svgIcon(c.icon || KIND_SVG[k])}</span>`
        : k === 'route' ? `<span class="ln" style="background:${color}${c.dash ? `;background:repeating-linear-gradient(90deg,${color} 0 2mm,transparent 2mm 3mm)` : ''}"></span>`
          : `<span class="ar" style="background:${color}40;border:1pt solid ${color}"></span>`;
      const sumM = k === 'route' ? fmtDist(list.reduce((a, f) => a + (UBM.metrics(f).length || 0), 0))
        : (k === 'zone' || k === 'radius') ? fmtArea(list.reduce((a, f) => a + (UBM.metrics(f).area || 0), 0)) : list.length;
      legend += `<div class="lg">${sw}<span>${esc(c.name)}</span><span class="n">${sumM}</span></div>`;
    }
  }
  if (opts.roads) {
    legend += '<div class="lg-k">Clasificación vial</div>' + UBM.ROAD_CLASSES.map((r) => `<div class="lg"><span class="ln" style="background:${r.color}"></span><span>${r.name}</span></div>`).join('');
  }
  const routeLen = by('route').reduce((a, f) => a + (UBM.metrics(f).length || 0), 0);
  const zoneArea = by('zone').reduce((a, f) => a + (UBM.metrics(f).area || 0), 0);
  const summary = `<dl class="sum">
    <dt>Puntos levantados</dt><dd>${by('poi').length}</dd>
    <dt>Zonas / radios</dt><dd>${by('zone').length} / ${by('radius').length}</dd>
    <dt>Rutas (longitud)</dt><dd>${by('route').length} · ${fmtDist(routeLen)}</dd>
    <dt>Área zonificada</dt><dd>${fmtArea(zoneArea)}</dd>
  </dl>`;

  // ---------- Hoja 1: plano ----------
  const sheets = document.getElementById('sheets');
  const showSide = opts.legend || opts.notes;
  sheets.innerHTML = `
    <section class="sheet ${opts.orientation}">
      ${header()}
      <div class="main">
        <div class="map-area" id="mapArea">
          <div id="printMap" style="position:absolute;inset:0"></div>
          <div class="north" id="north"><svg viewBox="0 0 24 30" width="26" height="32"><path d="M12 2 L19 22 L12 18 L5 22 Z" fill="#0b1424"/><path d="M12 2 L12 18 L5 22 Z" fill="#94a3b8"/><text x="12" y="29.5" text-anchor="middle" font-size="7" font-weight="700" font-family="Arial">N</text></svg></div>
          <div class="scalebar" id="scalebar"></div>
          <div class="coordbox" id="coordbox"></div>
        </div>
        ${showSide ? `<div class="side">
          ${opts.legend ? `<div class="box"><h3>Leyenda</h3>${legend || '<span class="subtle">Sin elementos visibles</span>'}</div><div class="box"><h3>Resumen</h3>${summary}</div>` : ''}
          ${opts.notes ? `<div class="box"><h3>Notas</h3><div style="font-size:8pt;white-space:pre-wrap">${esc(opts.notes)}</div></div>` : ''}
          ${project.description ? `<div class="box"><h3>Objetivo</h3><div style="font-size:8pt">${esc(project.description)}</div></div>` : ''}
        </div>` : ''}
      </div>
      ${footer('Hoja 1')}
    </section>`;

  // ---------- Anexo: tabla ----------
  let page = 1;
  if (opts.table && feats.length) {
    const rows = feats.map((f, i) => {
      const cat = UBM.cat(f.kind, f.category), mm = UBM.metrics(f), p = f.properties || {};
      const pos = f.geometry.type === 'Point' ? f.geometry.coordinates : turf.centroid(f.geometry).geometry.coordinates;
      const medida = mm.length ? fmtDist(mm.length) : mm.area ? fmtArea(mm.area) : '—';
      const info = [p.direccion, p.rubro, p.estado, p.nivel && `Nivel ${p.nivel}`, p.modo, p.radio_m && `R=${p.radio_m} m`, Array.isArray(p.paradas) && `${p.paradas.length - 1} paradas`, p.duration_s && `${Math.round(p.duration_s / 60)} min`, p.minutos && `${p.minutos} min`].filter(Boolean).join(' · ');
      return `<tr><td>${i + 1}</td><td><b>${esc(f.name)}</b></td><td>${UBM.KIND_LABEL[f.kind].replace(/s$/, '')}</td><td><span style="display:inline-block;width:2.5mm;height:2.5mm;border-radius:.6mm;background:${f.color};margin-right:1.2mm;vertical-align:-.3mm"></span>${esc(cat.name)}</td><td>${medida}</td><td>${esc(info)}</td><td class="mono" style="font-size:7pt">${pos[1].toFixed(5)}, ${pos[0].toFixed(5)}</td><td>${esc((f.description || '').slice(0, 140))}</td></tr>`;
    });
    // Paginación aproximada según la altura de la hoja
    const perPage = Math.max(8, Math.floor((H - 52) / 7.2));
    for (let i = 0; i < rows.length; i += perPage) {
      page++;
      sheets.insertAdjacentHTML('beforeend', `
        <section class="sheet ${opts.orientation}">
          ${header('Anexo · Relación de elementos levantados')}
          <div style="flex:1;min-height:0;overflow:hidden">
            <table class="t"><thead><tr><th>N°</th><th>Nombre</th><th>Tipo</th><th>Categoría</th><th>Medida</th><th>Datos</th><th>Lat, Lng</th><th>Observaciones</th></tr></thead>
            <tbody>${rows.slice(i, i + perPage).join('')}</tbody></table>
          </div>
          ${footer(`Hoja ${page}`)}
        </section>`);
    }
  }

  // ---------- Anexo: estudios ----------
  const studied = feats.filter((f) => f.properties?.estudio);
  if (opts.study && studied.length) {
    page++;
    sheets.insertAdjacentHTML('beforeend', `
      <section class="sheet ${opts.orientation}">
        ${header('Anexo · Estudio de zona (vías, negocios y edificaciones)')}
        <div class="studies" style="flex:1;min-height:0;overflow:hidden">
          ${studied.map((f) => `<div class="study"><h2><span style="display:inline-block;width:3mm;height:3mm;border-radius:.6mm;background:${f.color};margin-right:1.5mm"></span>${esc(f.name)}</h2><div class="cols">${UBMA.render(f.properties.estudio)}</div></div>`).join('')}
        </div>
        ${footer(`Hoja ${page}`)}
      </section>`);
  }
  icons(sheets);

  // ---------- Render del mapa ----------
  const area = document.getElementById('mapArea');
  const aw = area.clientWidth, ah = area.clientHeight;
  const v = opts.view;
  let zoom = v.zoom;
  if (opts.mapW && opts.mapH) zoom += Math.log2(Math.min(aw / opts.mapW, ah / opts.mapH));
  /* Nivel de detalle: el mapa se dibuja más grande (más calles, nombres y nitidez)
     y luego se reduce al tamaño de la hoja, a ~300 ppp para impresión. */
  const DETAIL = { normal: 1, alto: 1.6, max: 2.2 };
  const dk = DETAIL[localStorage.getItem('ubm-print-detail')] ? localStorage.getItem('ubm-print-detail') : 'alto';
  const sc = DETAIL[dk];
  const sel = document.getElementById('pDetail');
  if (sel) { sel.value = dk; sel.onchange = () => { localStorage.setItem('ubm-print-detail', sel.value); location.reload(); }; }
  zoom += Math.log2(sc);
  const cw = Math.round(aw * sc), ch = Math.round(ah * sc);
  let pr = Math.max(2, (aw * 300 / 96) / cw); // ~300 ppp en la hoja
  pr = Math.min(pr, 8000 / Math.max(cw, ch)); // límite de tamaño del lienzo
  const holderEl = document.getElementById('printMap');
  Object.assign(holderEl.style, { inset: 'auto', left: '0', top: '0', width: cw + 'px', height: ch + 'px', transform: `scale(${1 / sc})`, transformOrigin: '0 0' });
  // Mosaicos raster (satélite, Esri, OSM): pedir un nivel más fino según la densidad de píxeles
  let style = UBM.resolveStyle(opts.basemap);
  if (style && typeof style === 'object') {
    style = JSON.parse(JSON.stringify(style));
    const T = Math.max(64, 256 / 2 ** Math.round(Math.log2(pr)));
    for (const src of Object.values(style.sources || {})) if (src.type === 'raster') src.tileSize = T;
  }
  const map = new maplibregl.Map({
    container: 'printMap', style, center: v.center, zoom, bearing: v.bearing || 0, pitch: v.pitch || 0,
    interactive: false, preserveDrawingBuffer: true, pixelRatio: pr, fadeDuration: 0, attributionControl: false, maxPitch: 80, maxCanvasSize: [16384, 16384],
  });
  UBM.bindImages(map);
  map.on('style.load', () => {
    UBM.addOverlays(map, { is3d: opts.is3d, v3: opts.v3, roads: opts.roads, heat: opts.heat, data: UBM.toGeoJSON(feats) });
    UBM.set3D(map, !!opts.is3d, opts.v3 || {});
  });
  setStatus('Cargando mapa base y capas…');

  // Escala y norte
  const lat = v.center[1];
  const mpp = UBM.metersPerPixel(lat, zoom) * sc; // metros por píxel CSS de la hoja
  const maxPx = 34 * 3.7795275591; // ~34 mm
  const nice = [10, 20, 25, 50, 100, 200, 250, 500, 1000, 2000, 2500, 5000, 10000, 20000, 50000];
  const meters = nice.filter((n) => n / mpp <= maxPx).pop() || 10;
  const denom = Math.round((mpp * 96) / 0.0254 / 1000) * 1000; // escala aproximada 1:N impresa a tamaño real
  document.getElementById('scalebar').innerHTML = `<div style="display:flex;justify-content:space-between;width:${meters / mpp}px"><span>0</span><span>${fmtDist(meters)}</span></div><div class="sb" style="width:${meters / mpp}px"></div><div style="margin-top:.6mm;color:#475569">Escala aprox. 1:${denom.toLocaleString('es-PE')}</div>`;
  document.getElementById('north').style.transform = `rotate(${-(v.bearing || 0)}deg)`;
  document.getElementById('coordbox').textContent = `Centro ${v.center[1].toFixed(5)}, ${v.center[0].toFixed(5)}`;

  let done = false;
  const finish = () => {
    if (done) return; done = true;
    try {
      const img = new Image();
      img.src = map.getCanvas().toDataURL('image/png');
      img.onload = () => {
        const holder = document.getElementById('printMap');
        holder.replaceWith(img);
        img.style.position = 'absolute'; img.style.inset = '0';
        map.remove();
        setStatus('Plano listo', true);
        document.getElementById('doPrint').disabled = false;
      };
    } catch (e) {
      setStatus('Plano listo (vista en vivo)', true);
      document.getElementById('doPrint').disabled = false;
    }
  };
  map.on('idle', () => setTimeout(finish, opts.is3d ? 1200 : 400));
  setTimeout(finish, 25000); // por si algún mosaico no responde
  document.getElementById('doPrint').onclick = () => window.print();
}

main().catch((e) => setStatus('Error: ' + e.message, true));
