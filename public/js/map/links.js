/* =========================================================
   UBIMAP — Proyectos vinculados (datos compartidos en vivo)
   Un proyecto puede mostrar los elementos de otro (los tipos elegidos).
   No son copias: editar un elemento vinculado lo cambia en su proyecto
   de origen, y el otro proyecto lo ve al instante (se refresca solo).
   ========================================================= */
const LNK = { data: null, sig: '', t: null };
const LNK_KINDS = [['poi', 'Puntos'], ['zone', 'Zonas'], ['route', 'Rutas'], ['radius', 'Radios'], ['note', 'Notas']];
const lnkKindName = (k) => (LNK_KINDS.find((x) => x[0] === k) || [k, k])[1];
const PURP_NAME = { sondeo_comercial: 'Sondeo comercial', estudio_zona: 'Estudio de zona', seguridad: 'Seguridad', rutas: 'Rutas y logística', inmobiliario: 'Inmobiliario', envios: 'Costos de envío', otro: 'Otro' };

async function lnkRender() {
  const box = $('#pLinks');
  if (!box) return;
  box.innerHTML = '<h4>Proyectos vinculados</h4><span class="spinner"></span>';
  try { LNK.data = await API.get(`/projects/${PID}/links`); } catch (e) { box.innerHTML = `<h4>Proyectos vinculados</h4><p class="subtle">${esc(e.message)}</p>`; return; }
  const { sources, targets } = LNK.data;
  const row = (l, dir) => `<div class="lnk-it">
      <i data-lucide="${dir === 'in' ? 'arrow-down-left' : 'arrow-up-right'}" class="lnk-dir"></i>
      <div class="tx"><b>${esc(l.name)}</b><span>${esc(PURP_NAME[l.purpose] || '')}${l.code ? ` · ${esc(l.code)}` : ''}</span>
        <span class="lnk-k">${dir === 'in' ? 'Trae de allá:' : 'Le comparte:'} ${l.kinds.map(lnkKindName).join(', ')} · ${l.shared} elementos</span></div>
      ${dir === 'in' ? `<button class="btn btn-ghost btn-sm btn-icon" data-unlink="${l.project_id}" title="Dejar de traer datos de este proyecto"><i data-lucide="unlink"></i></button>` : ''}
    </div>`;
  box.innerHTML = `
    <h4>Proyectos vinculados</h4>
    <p class="subtle" style="font-size:12px;margin:0 0 8px">Comparte datos en vivo con otros proyectos: lo que se edite en uno se refleja en el otro.</p>
    ${sources.length || targets.length ? `<div class="lnk-list">${sources.map((l) => row(l, 'in')).join('')}${targets.map((l) => row(l, 'out')).join('')}</div>` : ''}
    <button class="btn btn-sm btn-block" id="lnkAdd" style="margin-top:8px"><i data-lucide="link-2"></i> Vincular con otro proyecto</button>`;
  icons(box);
  $('#lnkAdd').onclick = lnkDialog;
  box.querySelectorAll('[data-unlink]').forEach((b) => b.onclick = async () => {
    const l = sources.find((x) => x.project_id === +b.dataset.unlink);
    const back = targets.some((x) => x.project_id === l.project_id);
    if (!(await confirmDialog('Desvincular proyecto', `Este proyecto dejará de mostrar los elementos de "${l.name}". No se borra nada: los datos siguen en su proyecto.${back ? ' También se quitará el vínculo en sentido contrario.' : ''}`, 'Desvincular'))) return;
    try {
      await API.del(`/projects/${PID}/links/${l.project_id}${back ? '?both=1' : ''}`);
      toast('Proyecto desvinculado', 'success');
      await lnkSync(true);
      lnkRender();
    } catch (e) { toast(e.message, 'error'); }
  });
}

async function lnkDialog() {
  let projects = [];
  try { projects = await API.get('/projects'); } catch (e) { return toast(e.message, 'error'); }
  const linked = new Set((LNK.data?.sources || []).map((l) => l.project_id));
  const opts = projects.filter((p) => p.id !== PID);
  if (!opts.length) return toast('No hay otros proyectos para vincular', 'info');
  const chk = (name, on) => LNK_KINDS.map(([k, l]) => `<label class="lnk-chk"><input type="checkbox" name="${name}" value="${k}" ${on.includes(k) ? 'checked' : ''}> ${l}</label>`).join('');
  const m = openModal({
    title: 'Vincular con otro proyecto',
    subtitle: 'Los datos se comparten en vivo: no son copias. Editar un elemento vinculado lo cambia en ambos proyectos.',
    body: `
      <div class="field"><label>Proyecto</label><select class="input" id="lnkP">${opts.map((p) => `<option value="${p.id}">${esc(p.name)}${p.code ? ` · ${esc(p.code)}` : ''} — ${esc(PURP_NAME[p.purpose] || 'Proyecto')}${linked.has(p.id) ? ' (ya vinculado)' : ''}</option>`).join('')}</select></div>
      <div class="field"><label>Traer a este proyecto</label><div class="lnk-chks">${chk('in', ['poi', 'zone'])}</div></div>
      <label class="lnk-chk" style="margin:4px 0 8px"><input type="checkbox" id="lnkBoth" checked> <b>En ambos sentidos:</b> el otro proyecto también ve los datos de este</label>
      <div class="field" id="lnkBackF"><label>Compartir con el otro proyecto</label><div class="lnk-chks">${chk('back', ['poi', 'zone'])}</div></div>
      <p class="subtle" style="font-size:12px;margin:0">Los elementos nuevos se guardan en el proyecto donde los creas; si su tipo está compartido, el otro proyecto también los verá.</p>`,
    foot: '<button class="btn" data-close>Cancelar</button><button class="btn btn-primary" id="lnkOk"><i data-lucide="link-2"></i> Vincular</button>',
  });
  const both = m.el.querySelector('#lnkBoth');
  both.onchange = () => m.el.querySelector('#lnkBackF').classList.toggle('hidden', !both.checked);
  m.el.querySelector('#lnkOk').onclick = async () => {
    const pick = (n) => [...m.el.querySelectorAll(`input[name="${n}"]:checked`)].map((i) => i.value);
    const kinds = pick('in'), back = pick('back');
    if (!kinds.length) return toast('Elige qué traer del otro proyecto', 'info');
    if (both.checked && !back.length) return toast('Elige qué compartir con el otro proyecto', 'info');
    m.el.querySelector('#lnkOk').disabled = true;
    try {
      await API.post(`/projects/${PID}/links`, { source_id: +m.el.querySelector('#lnkP').value, kinds, both: both.checked, back_kinds: back });
      m.close();
      await lnkSync(true);
      const n = S.features.filter(isLinked).length;
      toast(`Proyecto vinculado · ${n} elementos compartidos`, 'success');
      lnkRender();
    } catch (e) { toast(e.message, 'error'); m.el.querySelector('#lnkOk').disabled = false; }
  };
}

/* Refresca los datos (propios y vinculados) si cambiaron en el servidor */
const lnkSigOf = (list) => list.map((f) => `${f.id}:${f.updated_at}`).sort().join('|');
const lnkHas = () => !!(LNK.data && (LNK.data.sources.length || LNK.data.targets.length));
async function lnkSync(force) {
  if (!force) {
    if (!lnkHas()) return; // sin vínculos no hace falta refrescar
    if (document.visibilityState !== 'visible' || S.editing || S.tool !== 'select' || document.querySelector('.modal-backdrop')) return;
    if (document.activeElement?.closest('#tabDetail, .detail-body, input, textarea, select')) return;
  }
  let list;
  try { list = await API.get(`/projects/${PID}/features?linked=1`); } catch (e) { return; }
  const sig = lnkSigOf(list);
  if (!force && sig === lnkSigOf(S.features)) return;
  S.features = list;
  if (S.sel && !S.features.some((f) => f.id === S.sel)) select(null);
  refreshMap(); renderList(); renderAnalysis(); lgRender(true);
  if (S.sel) renderDetail();
}

function lnkInit() {
  if (!S.map || !S.project) return setTimeout(lnkInit, 400);
  // Cada 20 s y al volver a la pestaña: así se ven los cambios hechos desde el otro proyecto
  if (!LNK.data) API.get(`/projects/${PID}/links`).then((d) => { LNK.data = d; }).catch(() => {});
  clearInterval(LNK.t);
  LNK.t = setInterval(() => lnkSync(), 20000);
  window.addEventListener('focus', () => lnkSync());
}
document.addEventListener('DOMContentLoaded', () => setTimeout(lnkInit, 1500));
