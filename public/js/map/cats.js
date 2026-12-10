/* =========================================================
   UBIMAP — Categorías personalizadas
   Se guardan en la base de datos y se comparten entre proyectos.
   ========================================================= */
const BASE_CATS = JSON.parse(JSON.stringify(UBM.CATS));
const CUSTOM = { list: [] };

const CAT_ICONS = ('MapPin Store ShoppingCart ShoppingBasket Utensils Coffee Pizza Beer Wine Croissant IceCreamCone Beef Fish Egg Milk Apple '
  + 'House Building2 Hotel Warehouse Factory LandPlot Construction Hammer Wrench Paintbrush Sofa Lamp '
  + 'UserCheck Users Briefcase BadgeCheck Star Heart Flag Tag Gift Gem CircleDollarSign Banknote CreditCard Landmark '
  + 'School GraduationCap BookOpen Baby Hospital Pill Stethoscope Dumbbell Scissors Shirt '
  + 'Car CarFront Bus Bike Truck Package Fuel Smartphone Laptop Printer Phone Wifi Zap Droplet Flame '
  + 'Church Trees Flower2 Sprout Tent Dog PawPrint Camera Music Gamepad2 Ticket '
  + 'Shield Siren Cctv TriangleAlert Recycle Trash2').split(' ').filter((n) => lucide.icons[n]);
const CAT_COLORS = ['#dc2626', '#ea580c', '#d97706', '#ca8a04', '#65a30d', '#16a34a', '#0d9488', '#0891b2', '#2563eb', '#4f46e5', '#7c3aed', '#c026d3', '#db2777', '#475569', '#0f172a', '#92400e'];
const KIND_LABEL = { poi: 'Puntos', route: 'Rutas', zone: 'Zonas', radius: 'Radios', note: 'Notas' };

function applyCustomCats(list) {
  CUSTOM.list = list;
  for (const k of Object.keys(BASE_CATS)) {
    UBM.CATS[k] = BASE_CATS[k].map((c) => ({ ...c })).concat(
      list.filter((c) => c.kind === k).map((c) => ({ id: c.slug, name: c.name, color: c.color, icon: c.icon || undefined, dash: c.dash, custom: true, cid: c.id, created_by: c.created_by, uses: c.uses })));
  }
}
async function loadCustomCats() {
  try { applyCustomCats(await API.get('/categories')); } catch (e) { /* sin categorías propias */ }
}

/* Diálogo crear / editar categoría. onDone(cat) recibe la categoría ya integrada en UBM.CATS */
function categoryDialog(kind, onDone, existing) {
  let color = existing?.color || CAT_COLORS[(CUSTOM.list.length * 5) % CAT_COLORS.length];
  let icon = existing?.icon || (kind === 'poi' ? 'Store' : null);
  const m = openModal({
    title: existing ? 'Editar categoría' : 'Nueva categoría',
    subtitle: `${KIND_LABEL[kind]} · disponible en todos tus proyectos`,
    body: `
      <div class="field"><label>Nombre</label><input class="input" id="cName" maxlength="80" placeholder="Ej. Bodega, Ferretería, Zona de entrega" value="${esc(existing?.name || '')}"></div>
      <div class="field"><label>Color</label>
        <div style="display:flex;flex-wrap:wrap;gap:6px;align-items:center" id="cColors">
          ${CAT_COLORS.map((c) => `<button type="button" class="swatch" data-col="${c}" style="width:26px;height:26px;border-radius:7px;border:2px solid ${c === color ? 'var(--text)' : 'transparent'};background:${c};cursor:pointer;outline:1px solid rgba(0,0,0,.08)"></button>`).join('')}
          <input type="color" id="cColor" value="${color}" title="Otro color" style="width:34px;height:28px;border:none;background:none;cursor:pointer;padding:0">
        </div></div>
      <div class="field"><label>Ícono${kind === 'poi' ? '' : ' (opcional)'}</label>
        <div id="cIcons" style="display:grid;grid-template-columns:repeat(auto-fill,minmax(36px,1fr));gap:5px;max-height:176px;overflow:auto;padding:6px;border:1px solid var(--border);border-radius:10px;background:var(--surface-2)">
          ${CAT_ICONS.map((n) => `<button type="button" data-ic="${n}" title="${n}" style="height:34px;border-radius:7px;border:1.5px solid ${n === icon ? 'var(--primary)' : 'transparent'};background:${n === icon ? 'var(--primary-50)' : 'transparent'};cursor:pointer;display:grid;place-items:center;color:var(--text-2)">${svgIcon(n, 17)}</button>`).join('')}
        </div></div>
      ${kind === 'route' ? `<label style="display:flex;gap:8px;align-items:center;margin-bottom:12px"><input type="checkbox" id="cDash" ${existing?.dash ? 'checked' : ''}> Línea discontinua</label>` : ''}
      <div style="display:flex;align-items:center;gap:12px;padding:10px 12px;border:1px dashed var(--border-strong);border-radius:10px;background:var(--surface-2)">
        <span class="subtle" style="font-size:12px;font-weight:600">Vista previa</span>
        <span id="cPrev" class="cat-opt on" style="pointer-events:none"></span>
      </div>`,
    foot: `<button class="btn" data-close>Cancelar</button><button class="btn btn-primary" id="cOk"><i data-lucide="check"></i> ${existing ? 'Guardar cambios' : 'Crear categoría'}</button>`,
  });
  const el = m.el;
  const prev = () => {
    el.querySelector('#cPrev').innerHTML = `<span class="sw" style="background:${color}">${svgIcon(icon || KIND_SVG[kind], 14)}</span>${esc(el.querySelector('#cName').value.trim() || 'Nueva categoría')}`;
    el.querySelectorAll('[data-col]').forEach((b) => b.style.borderColor = b.dataset.col === color ? 'var(--text)' : 'transparent');
    el.querySelectorAll('[data-ic]').forEach((b) => { const on = b.dataset.ic === icon; b.style.borderColor = on ? 'var(--primary)' : 'transparent'; b.style.background = on ? 'var(--primary-50)' : 'transparent'; });
  };
  el.querySelectorAll('[data-col]').forEach((b) => b.onclick = () => { color = b.dataset.col; el.querySelector('#cColor').value = color; prev(); });
  el.querySelector('#cColor').oninput = (e) => { color = e.target.value; prev(); };
  el.querySelectorAll('[data-ic]').forEach((b) => b.onclick = () => { icon = icon === b.dataset.ic && kind !== 'poi' ? null : b.dataset.ic; prev(); });
  el.querySelector('#cName').oninput = prev;
  el.querySelector('#cName').onkeydown = (e) => { if (e.key === 'Enter') el.querySelector('#cOk').click(); };
  prev();
  el.querySelector('#cOk').onclick = async () => {
    const name = el.querySelector('#cName').value.trim();
    if (!name) { el.querySelector('#cName').focus(); return toast('Escribe un nombre para la categoría', 'error'); }
    const body = { kind, name, color, icon, dash: !!el.querySelector('#cDash')?.checked };
    try {
      const saved = existing ? await API.put(`/categories/${existing.cid}`, body) : await API.post('/categories', body);
      const rest = CUSTOM.list.filter((c) => c.id !== saved.id);
      applyCustomCats([...rest, { ...saved, uses: existing?.uses || 0 }]);
      if (existing && typeof S !== 'undefined') {
        S.features.forEach((f) => { if (f.kind === kind && f.category === saved.slug && f.color === existing.color) f.color = saved.color; });
      }
      m.close();
      toast(existing ? 'Categoría actualizada' : `Categoría "${saved.name}" creada`, 'success');
      onDone && onDone(UBM.cat(kind, saved.slug));
    } catch (e) { toast(e.message, 'error'); }
  };
}

/* Opción "+ Nueva categoría…" para cualquier <select> de categorías */
const NEW_CAT = '__new__';
function catSelectOptions(kind, current) {
  return UBM.CATS[kind].map((c) => `<option value="${c.id}" ${c.id === current ? 'selected' : ''}>${esc(c.name)}</option>`).join('')
    + `<option value="${NEW_CAT}">＋ Nueva categoría…</option>`;
}
function bindCatSelect(sel, kind, onChange) {
  let last = sel.value;
  sel.addEventListener('change', () => {
    if (sel.value !== NEW_CAT) { last = sel.value; onChange && onChange(sel.value); return; }
    sel.value = last;
    categoryDialog(kind, (c) => {
      sel.innerHTML = catSelectOptions(kind, c.id);
      last = c.id; onChange && onChange(c.id);
    });
  });
}

/* Administrar categorías propias */
async function manageCatsDialog() {
  await loadCustomCats(); // conteo de usos actualizado
  const m = openModal({ title: 'Categorías', subtitle: 'Crea categorías propias para puntos, rutas, zonas, radios y notas.', size: 'lg', body: '<div id="mcBody"></div>' });
  const render = () => {
    const body = m.el.querySelector('#mcBody');
    body.innerHTML = Object.keys(KIND_LABEL).map((k) => {
      const own = UBM.CATS[k].filter((c) => c.custom);
      return `<div style="margin-bottom:14px;padding:12px 14px;border:1px solid var(--border);border-radius:11px;background:var(--surface-2)">
        <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:8px">
          <h4 style="font-size:11.5px;font-weight:700;text-transform:uppercase;letter-spacing:.06em;color:var(--text-3);margin:0">${KIND_LABEL[k]} <span class="subtle" style="font-weight:500;text-transform:none;letter-spacing:0">· ${BASE_CATS[k].length} de serie${own.length ? ` + ${own.length} propias` : ''}</span></h4>
          <button class="btn btn-sm" data-add="${k}"><i data-lucide="plus"></i> Nueva</button>
        </div>
        ${own.length ? own.map((c) => {
          const canEdit = S.me.role === 'admin' || c.created_by === S.me.id;
          return `<div class="act" style="align-items:center;padding:6px 4px">
            <span class="sw" style="width:24px;height:24px;border-radius:6px;display:grid;place-items:center;color:#fff;background:${c.color};flex-shrink:0">${svgIcon(c.icon || KIND_SVG[k], 14)}</span>
            <div style="flex:1;min-width:0"><b>${esc(c.name)}</b><span class="subtle" style="margin-left:8px;font-size:12px">${c.uses || 0} uso(s)</span></div>
            ${canEdit ? `<button class="btn btn-ghost btn-sm btn-icon" data-edit="${c.cid}" title="Editar"><i data-lucide="pencil"></i></button>
            <button class="btn btn-ghost btn-sm btn-icon" data-del="${c.cid}" title="Eliminar"><i data-lucide="trash-2"></i></button>` : ''}
          </div>`;
        }).join('') : '<p class="subtle" style="font-size:12px;margin:0 0 4px">Sin categorías propias.</p>'}
      </div>`;
    }).join('');
    icons(body);
    body.querySelectorAll('[data-add]').forEach((b) => b.onclick = () => categoryDialog(b.dataset.add, () => { render(); afterCatChange(); }));
    const find = (cid) => Object.values(UBM.CATS).flat().find((c) => c.cid === Number(cid));
    body.querySelectorAll('[data-edit]').forEach((b) => b.onclick = () => {
      const c = find(b.dataset.edit), kind = CUSTOM.list.find((x) => x.id === c.cid).kind;
      categoryDialog(kind, async () => { await loadCustomCats(); render(); afterCatChange(); }, c);
    });
    body.querySelectorAll('[data-del]').forEach((b) => b.onclick = async () => {
      const c = find(b.dataset.del), kind = CUSTOM.list.find((x) => x.id === c.cid).kind;
      const fb = BASE_CATS[kind].find((x) => x.id === { poi: 'otro', zone: 'otra', route: 'recorrido', radius: 'influencia', note: 'nota' }[kind]);
      if (!await confirmDialog('Eliminar categoría', `"${c.name}" se eliminará. Los ${c.uses || 0} elemento(s) que la usan pasarán a "${fb?.name}" (no se borran).`)) return;
      try {
        const r = await API.del(`/categories/${c.cid}`);
        applyCustomCats(CUSTOM.list.filter((x) => x.id !== c.cid));
        S.features.forEach((f) => { if (f.kind === kind && f.category === c.id) f.category = r.fallback; });
        await loadCustomCats(); render(); afterCatChange();
        toast('Categoría eliminada', 'success');
      } catch (e) { toast(e.message, 'error'); }
    });
  };
  render();
}
function afterCatChange() {
  if (typeof refreshMap !== 'function') return;
  refreshMap(); renderList(); renderAnalysis();
  if (S.sel) renderDetail();
}
