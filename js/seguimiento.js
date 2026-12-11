/* =====================================================================
   Cartera de clientes, perfil del vendedor, agenda y panel de detalle.
   Usa el estado y las utilidades de app.js (DATA, $, $$, esc, bind, …).
   ===================================================================== */

const TIPO = {
  llamada:  { label: 'Llamada',  bg: '#c8ff18', fg: '#11131b' },
  reunion:  { label: 'Reunión',  bg: '#7658f6', fg: '#ffffff' },
  whatsapp: { label: 'WhatsApp', bg: '#11131b', fg: '#ffffff' },
  email:    { label: 'Email',    bg: '#11131b', fg: '#ffffff' },
  otra:     { label: 'Otra acción', bg: '#11131b', fg: '#ffffff' },
  atrasado: { label: 'Atrasado', bg: '#b4261a', fg: '#ffffff' }
};
const tipoDe = t => TIPO[t] || TIPO.otra;

const hoy0 = () => new Date(diaISO(Date.now()) + 'T00:00:00-03:00');
const mismoDia = (a, b) => diaISO(a) === diaISO(b);
const timeFormat = new Intl.DateTimeFormat('es-AR', { timeZone: CFG.zonaHoraria, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
const hora = d => timeFormat.format(d);
const horaNumero = d => Number(hora(d).slice(0, 2));
const diaNumero = d => Number(diaISO(d).slice(-2));
const etiqueta = (d, options) => new Intl.DateTimeFormat('es-AR', { timeZone: CFG.zonaHoraria, ...options })
  .formatToParts(d).filter(item => item.type !== 'literal').map(item => item.value.replace('.', '')).join(' ');
const diaCorto = d => etiqueta(d, { day: 'numeric', month: 'short' });
const diaSemana = d => etiqueta(d, { weekday: 'short' });
const diaLargo = d => etiqueta(d, { weekday: 'long', day: 'numeric', month: 'short' });
const realizado = f => f.completedAt ? new Date(f.completedAt) : f.start;
const cap = s => s.charAt(0).toUpperCase() + s.slice(1);
const leadById = id => DATA.clients.find(l => l.id === id);
const esAtrasado = f => !f.done && f.start.getTime() < Date.now();

function cuandoTexto(d) {
  const h = hoy0(), man = new Date(h.getTime() + 864e5);
  if (mismoDia(d, h)) return 'Hoy, ' + hora(d);
  if (mismoDia(d, man)) return 'Mañana, ' + hora(d);
  return cap(diaSemana(d)) + ' ' + diaNumero(d) + ', ' + hora(d);
}

/* ---------- Estado de cada cliente (lead) a partir de sus seguimientos ---------- */
function estadoCliente(l) {
  const fus = DATA.followups.filter(f => f.leadId === l.id);
  const hechos = fus.filter(f => f.done).sort((a, b) => realizado(b) - realizado(a));
  const pendientes = fus.filter(f => !f.done).sort((a, b) => a.start - b.start);
  const ultimo = hechos[0] ? realizado(hechos[0]) : l.formulario ? new Date(l.createdAt) : null;
  const baseSinContacto = ultimo || new Date(l.createdAt);
  const atrasado = pendientes.find(esAtrasado);
  const proximo = pendientes.find(f => !esAtrasado(f));
  const cerrado = l.status === 'Ganado' || l.status === 'Perdido';
  const sinContacto = DATA.agendaAvailable && !proximo && !atrasado && !cerrado && (Date.now() - baseSinContacto) / 864e5 >= CFG.diasAtraso;
  let chip, tab = 'todos';
  if (cerrado) chip = l.status === 'Ganado' ? ['Ganado', 'chip-ok'] : ['Perdido', 'chip-muted'];
  else if (!DATA.agendaAvailable) chip = ['—', 'chip-muted'];
  else if (atrasado) { chip = ['Atrasado', 'chip-alert']; tab = 'atrasado'; }
  else if (proximo && mismoDia(proximo.start, new Date())) { chip = [proximo.type === 'reunion' ? 'Reunión hoy' : 'Contactar hoy', proximo.type === 'reunion' ? 'chip-dark' : 'chip-new']; tab = 'hoy'; }
  else if (proximo) { chip = ['Agendado', 'chip-outline']; tab = 'seguimiento'; }
  else if (sinContacto) { chip = ['Sin respuesta', 'chip-alert']; tab = 'atrasado'; }
  else chip = ['Sin agendar', 'chip-soft'];
  const siguiente = atrasado || proximo;
  return {
    ultimo, siguiente, chip, tab, ultimaNota: hechos[0],
    proximoTexto: cerrado || !DATA.agendaAvailable ? '—' : siguiente ? cuandoTexto(siguiente.start) : 'Sin agendar',
    proximoTarde: !cerrado && (!!atrasado || sinContacto),
    avance: CFG.avancePorEstado[l.status] || 1
  };
}
const pasos = (n, ganado) => `<div class="steps${ganado ? ' won' : ''}">${[1, 2, 3, 4].map(i => `<i class="${i <= n ? 'on' : ''}"></i>`).join('')}</div>`;

/* ---------- Cartera de clientes ---------- */
let tabClientes = 'todos';
function renderClientes() {
  const q = norm($('[data-filter="clientes"]').value), vend = $('[data-filter="clientesVendedor"]').value;
  const base = DATA.clients.filter(l => !vend || l.memberId === vend).map(l => ({ l, e: estadoCliente(l) }));
  const cuenta = t => base.filter(x => t === 'todos' || x.e.tab === t).length;
  bind('cTodos', cuenta('todos')); bind('cHoy', cuenta('hoy')); bind('cSeg', cuenta('seguimiento')); bind('cAtr', cuenta('atrasado'));
  bind('clientsLate', DATA.clients.map(estadoCliente).filter(e => e.tab === 'atrasado').length || '');
  bind('clientsSummary', `${DATA.clients.filter(l => l.status !== 'Ganado' && l.status !== 'Perdido').length} activos · ${DATA.members.length} vendedor${DATA.members.length === 1 ? '' : 'es'}`);
  const filas = base.filter(x => (tabClientes === 'todos' || x.e.tab === tabClientes) && norm([x.l.name, x.l.company, x.l.interest].join(' ')).includes(q))
    .sort((a, b) => (a.e.siguiente?.start || 9e15) - (b.e.siguiente?.start || 9e15));
  $('[data-list="clientRows"]').innerHTML = filas.map(({ l, e }, i) => {
    const m = memberById(l.memberId) || {};
    return `<tr>
      <td><div class="person"><div class="avatar round${i === 0 && e.tab === 'hoy' ? ' strong' : ''}">${esc(iniciales(l.name))}</div><div><b>${esc(l.name)}</b><small>${esc(l.interest || l.company || l.source)}</small></div></div></td>
      <td><a href="#vendedor/${esc(l.memberId)}" style="color:var(--ink);text-decoration:none">${esc(m.name || '—')}</a></td>
      <td style="color:var(--ink-2)">${!e.ultimo || !Number.isFinite(e.ultimo.getTime()) ? '—' : mismoDia(e.ultimo, new Date()) ? 'Hoy' : diaCorto(e.ultimo)}</td>
      <td style="font-weight:700"${e.proximoTarde ? ' class="late"' : ''}>${esc(e.proximoTexto)}</td>
      <td><div class="steps-wrap">${pasos(e.avance, l.status === 'Ganado')}<span class="small">${e.avance}/4</span></div></td>
      <td><span class="chip ${e.chip[1]}">${e.chip[0]}</span></td></tr>`;
  }).join('') || `<tr><td colspan="6" style="padding:40px;text-align:center;color:var(--muted)">No hay clientes en esta vista.</td></tr>`;
}

/* ---------- Perfil del vendedor ---------- */
let vendedorActual = null;
function anillo(pct, color) {
  const C = 2 * Math.PI * 20;
  return `<svg width="48" height="48" viewBox="0 0 48 48" aria-hidden="true"><circle cx="24" cy="24" r="20" fill="none" stroke="#e7e8ee" stroke-width="5"/><circle cx="24" cy="24" r="20" fill="none" stroke="${color}" stroke-width="5" stroke-linecap="round" stroke-dasharray="${(C * pct).toFixed(1)} ${C.toFixed(1)}" transform="rotate(-90 24 24)"/></svg>`;
}
function renderVendedor(id) {
  const m = memberById(id);
  if (!m) return;
  vendedorActual = m.id;
  const misLeads = DATA.clients.filter(l => l.memberId === m.id);
  const activos = misLeads.filter(l => l.status !== 'Ganado' && l.status !== 'Perdido');
  bind('vName', m.name); bind('vRole', m.role || 'Vendedor'); bind('vInitials', m.initials);
  bind('vVisits', nf.format(m.visits)); bind('vActive', activos.length);
  bind('vConv', pct(m.leads, m.visits)); bind('vWon', misLeads.filter(l => l.status === 'Ganado').length);
  const foto = $('[data-bind-photo="vPhoto"]');
  foto.style.backgroundImage = m.photo ? `url("${m.photo.replace(/"/g, '%22')}")` : '';
  foto.firstElementChild.hidden = !!m.photo;
  for (const [key, url] of [['vCardUrl', m.cardUrl], ['vEditUrl', m.editUrl]]) {
    const link = $('[data-bind-href="' + key + '"]');
    if (url) link.href = url;
    else link.removeAttribute('href');
  }

  const q = norm($('[data-filter="vendedor"]').value);
  const delCliente = f => { const l = leadById(f.leadId); return l && norm(l.name).includes(q); };
  const fus = DATA.followups.filter(f => f.memberId === m.id && delCliente(f));
  const pend = fus.filter(f => !f.done).sort((a, b) => a.start - b.start).slice(0, 3);
  $('[data-list="vNext"]').innerHTML = pend.map(f => {
    const l = leadById(f.leadId), tarde = esAtrasado(f), d0 = new Date(diaISO(f.start) + 'T00:00:00-03:00'); const dias = Math.round((d0 - hoy0()) / 864e5);
    const badge = tarde ? (dias === 0 ? 'Hoy' : `${Math.abs(dias)} d`) : dias === 0 ? 'Hoy' : `en ${dias} d`;
    const pctR = tarde ? Math.min(1, Math.max(1, Math.abs(dias)) / 14) : dias === 0 ? 1 : Math.max(0.15, 1 - dias / 14);
    return `<button type="button" class="next-item" data-open-seg="${esc(f.id)}"><span style="flex:1;display:flex;flex-direction:column;gap:2px"><b style="font-size:14px">${esc(l ? l.name : 'Cliente')}</b><small class="small">${tipoDe(f.type).label} · ${tarde ? 'atrasado desde ' + diaCorto(f.start) : cuandoTexto(f.start).toLowerCase()}</small></span><span class="ring">${anillo(pctR, tarde ? '#b4261a' : '#7658f6')}<span>${badge}</span></span></button>`;
  }).join('') || '<p class="small">' + esc(DATA.agendaAvailable ? 'No tiene seguimientos agendados.' : DATA.agendaNotice) + '</p>';

  const hist = fus.filter(f => f.done).sort((a, b) => realizado(b) - realizado(a)).slice(0, 10);
  $('[data-list="vHistory"]').innerHTML = hist.map(f => {
    const l = leadById(f.leadId) || {}, e = l.id ? estadoCliente(l) : { chip: ['—', ''] };
    return `<tr style="cursor:pointer" data-open-seg="${esc(f.id)}"><td style="color:var(--ink-2)">${diaCorto(realizado(f))}</td><td><b>${esc(l.name || '—')}</b></td><td>${tipoDe(f.type).label}${f.place && !norm(f.place).includes(norm(tipoDe(f.type).label)) ? ' · ' + esc(f.place) : ''}</td><td style="color:var(--ink-2)">${esc(f.summary ? f.summary.slice(0, 60) + (f.summary.length > 60 ? '…' : '') : '—')}</td><td><span class="chip ${e.chip[1]}">${e.chip[0]}</span></td></tr>`;
  }).join('') || '<tr><td colspan="5" style="padding:24px 22px;color:var(--muted)">' + esc(DATA.agendaAvailable ? 'Todavía no hay contactos registrados.' : DATA.agendaNotice) + '</td></tr>';

  const enCurso = activos.filter(l => norm(l.name).includes(q)).map(l => ({ l, e: estadoCliente(l) }))
    .sort((a, b) => (a.e.siguiente?.start || 9e15) - (b.e.siguiente?.start || 9e15));
  $('[data-list="vInProgress"]').innerHTML = enCurso.map(({ l, e }, i) => i === 0
    ? `<div class="inprog-hl"><div class="row-between" style="align-items:flex-start"><div><b style="font-size:15px">${esc(l.name)}</b><div style="font-size:12px">${esc(l.interest || l.source)} · ${esc(e.proximoTexto.toLowerCase())}</div></div><span class="chip chip-dark">${e.chip[0]}</span></div>${pasos(e.avance)}${e.ultimaNota && e.ultimaNota.next ? `<span style="font-size:12px">Próxima acción: ${esc(e.ultimaNota.next)}</span>` : ''}</div>`
    : `<div class="inprog"><div><b style="font-size:14px">${esc(l.name)}</b><small>${esc(l.interest || l.source)} · ${esc(e.proximoTexto.toLowerCase())}</small></div><span class="chip" style="background:${e.tab === 'atrasado' ? '#3a1f1c;color:#ffb4a8' : e.tab === 'hoy' ? 'var(--lime);color:var(--ink)' : '#2c3040;color:#fff'}">${e.chip[0]}</span></div>`
  ).join('') || '<p style="color:#b9bfcc;font-size:13px">No tiene clientes activos.</p>';
}

/* ---------- Agenda semanal ---------- */
let semana = (() => {
  const today = hoy0();
  const weekday = new Date(diaISO(today) + 'T12:00:00Z').getUTCDay();
  return new Date(today.getTime() - ((weekday + 6) % 7) * 864e5);
})();
let segAbierto = null;
function renderAgenda() {
  const vend = $('[data-filter="agendaVendedor"]').value;
  const fin = new Date(semana.getTime() + 7 * 864e5);
  const dias = [...Array(7)].map((_, i) => new Date(semana.getTime() + i * 864e5));
  const items = DATA.followups.filter(f => f.start >= semana && f.start < fin && (!vend || f.memberId === vend));
  const last = new Date(fin - 864e5);
  bind('weekLabel', `${diaNumero(semana)} – ${diaCorto(last)} ${diaISO(last).slice(0, 4)}`);
  if (!DATA.agendaAvailable) {
    for (const key of ['wTotal', 'wCalls', 'wMeet', 'wDone']) bind(key, '—');
    bind('wDoneLabel', 'hechos');
    $('[data-list="weekGrid"]').innerHTML = '<p class="small" style="grid-column:1/-1;padding:22px">' + esc(DATA.agendaNotice) + '</p>';
    return;
  }
  bind('wTotal', items.length); bind('wCalls', items.filter(f => f.type === 'llamada').length);
  bind('wMeet', items.filter(f => f.type === 'reunion').length);
  bind('wDone', items.filter(f => f.done).length); bind('wDoneLabel', `hechos de ${items.length}`);

  const horas = items.map(f => horaNumero(f.start));
  const desde = Math.min(9, ...horas), hasta = Math.max(17, ...horas);
  const hoy = new Date();
  let html = '<div></div>' + dias.map(d => `<div class="wk-head${mismoDia(d, hoy) ? ' today' : ''}">${diaSemana(d).toUpperCase()} ${diaNumero(d)}</div>`).join('');
  for (let h = desde; h <= hasta; h++) {
    html += `<div class="wk-time">${String(h).padStart(2, '0')}:00</div>`;
    html += dias.map(d => {
      const enCelda = items.filter(f => mismoDia(f.start, d) && horaNumero(f.start) === h).sort((a, b) => a.start - b.start);
      if (!enCelda.length) return '<div class="wk-cell"></div>';
      return `<div class="wk-cell has">${enCelda.map(f => {
        const l = leadById(f.leadId) || {}, m = memberById(f.memberId) || {}, tarde = esAtrasado(f), t = tipoDe(tarde ? 'atrasado' : f.type);
        return `<button type="button" class="wk-item${tarde ? ' late' : mismoDia(d, hoy) ? ' today' : ''}${f.done ? ' done' : ''}" data-open-seg="${esc(f.id)}" aria-expanded="${segAbierto === f.id}" aria-label="Ver detalle: ${esc(l.name || 'cliente')}, ${esc(diaLargo(f.start))} ${hora(f.start)}">
          <span class="wk-dot" style="background:${t.bg};color:${t.fg}">${esc(m.initials || '·')}</span>
          <span style="min-width:0"><b>${esc(l.name || 'Cliente')}</b><small>${hora(f.start)} · ${f.done ? 'Hecho' : t.label}</small></span></button>`;
      }).join('')}</div>`;
    }).join('');
  }
  $('[data-list="weekGrid"]').innerHTML = html + (items.length ? '' : '<p class="small" style="grid-column:1/-1;padding:12px 22px">No hay seguimientos en esta semana.</p>');
}

/* ---------- Panel de detalle ---------- */
function abrirDetalle(id) {
  const f = DATA.followups.find(x => x.id === id); if (!f) return;
  segAbierto = id;
  const l = leadById(f.leadId) || {}, m = memberById(f.memberId) || {}, tarde = esAtrasado(f), t = tipoDe(tarde ? 'atrasado' : f.type);
  const fin = f.duration ? new Date(f.start.getTime() + f.duration * 6e4) : null;
  const set = (k, v) => $$(`[data-det="${k}"]`).forEach(el => el.textContent = v);
  const chip = $('[data-det="tipo"]');
  chip.textContent = (f.done ? 'Hecho · ' : '') + tipoDe(f.type).label + (mismoDia(f.start, new Date()) ? ' · hoy' : tarde ? ' · atrasado' : '');
  chip.style.background = t.bg; chip.style.color = t.fg;
  set('cliente', l.name || 'Cliente'); set('interes', l.interest || l.company || l.source || '');
  set('horario', `${cap(diaLargo(f.start))} · ${hora(f.start)}${fin ? ' a ' + hora(fin) : ''}`);
  set('lugar', f.place || tipoDe(f.type).label);
  set('vendedor', m.name || '—'); set('vendIni', m.initials || '·');
  set('resumen', f.summary || 'El vendedor todavía no cargó notas de este contacto.');
  set('proxima', f.next || 'Sin próxima acción cargada');
  set('cargado', m.name && (f.summary || f.specs.length || f.topics.length) ? `Notas cargadas por ${m.name} desde su perfil.` : '');
  $('[data-det-list="specs"]').innerHTML = f.specs.length ? f.specs.map(s => `<div><span>${esc(s.k)}</span><b>${esc(s.v)}</b></div>`).join('') : '<div><span>Sin especificaciones cargadas</span></div>';
  $('[data-det-list="temas"]').innerHTML = f.topics.length ? f.topics.map(t => `<label class="check" style="align-items:flex-start"><input type="checkbox" style="margin-top:1px">${esc(t)}</label>`).join('') : '<p class="small">Sin temas cargados.</p>';
  $$('[data-det-href="vendHref"]').forEach(a => a.href = '#vendedor/' + encodeURIComponent(f.memberId));
  const tel = String(l.phone || '').replace(/[^\d+]/g, '');
  const telA = $('[data-det-href="tel"]'), waA = $('[data-det-href="wa"]');
  telA.href = tel ? 'tel:' + tel : '#'; waA.href = tel ? 'https://wa.me/' + tel.replace(/^\+/, '') : '#';
  [telA, waA].forEach(a => a.toggleAttribute('aria-disabled', !tel));
  const hecho = $('[data-det-action="hecho"]'); hecho.textContent = f.done ? 'Marcar como pendiente' : 'Marcar como hecha';
  $('[data-resched]').hidden = true;
  $('[data-drawer]').hidden = false; $('.drawer-backdrop').hidden = false;
  $('[data-drawer] .icon-btn').focus();
  renderAgenda();
}
function cerrarDetalle() {
  if (!segAbierto) return;
  segAbierto = null;
  $('[data-drawer]').hidden = true;
  $('.drawer-backdrop').hidden = true;
  renderAgenda();
}

function renderDetalle() {
  // Llena los filtros de vendedor una sola vez por carga
  ['clientesVendedor', 'agendaVendedor'].forEach(k => {
    const sel = $(`[data-filter="${k}"]`), actual = sel.value;
    sel.innerHTML = sel.options[0].outerHTML + DATA.members.map(m => `<option value="${esc(m.id)}">${esc(m.name)}</option>`).join('');
    if ([...sel.options].some(option => option.value === actual)) sel.value = actual;
  });
  renderClientes(); renderAgenda();
  if (vendedorActual) renderVendedor(vendedorActual);
}

/* ---------- Eventos ---------- */
document.addEventListener('click', e => {
  const tab = e.target.closest('[data-ctab]');
  if (tab) { $$('[data-ctab]').forEach(b => b.setAttribute('aria-selected', b === tab)); tabClientes = tab.dataset.ctab; renderClientes(); return; }
  const wk = e.target.closest('[data-week]');
  if (wk) { semana = new Date(semana.getTime() + Number(wk.dataset.week) * 7 * 864e5); renderAgenda(); return; }
  const op = e.target.closest('[data-open-seg]');
  if (op) { abrirDetalle(op.dataset.openSeg); return; }
  if (e.target.closest('[data-drawer-close]')) { cerrarDetalle(); return; }
  const accion = e.target.closest('[data-det-action]');
  if (accion && segAbierto) {
    const f = DATA.followups.find(x => x.id === segAbierto);
    if (accion.dataset.detAction === 'reprogramar') {
      const form = $('[data-resched]'); form.hidden = !form.hidden;
      if (!form.hidden) { form.inicio.value = diaISO(f.start) + 'T' + hora(f.start); form.inicio.focus(); }
      return;
    }
    if (accion.dataset.detAction === 'hecho') {
      void guardarSeguimiento(accion, f, f.done ? 'reopen' : 'complete');

    }
  }
  const hrefDis = e.target.closest('[aria-disabled]');
  if (hrefDis) { e.preventDefault(); toast('Este cliente no tiene teléfono cargado.'); }
});
document.addEventListener('submit', e => {
  if (!e.target.matches('[data-resched]')) return;
  e.preventDefault();
  const f = DATA.followups.find(x => x.id === segAbierto); if (!f) return;
  const nueva = new Date(e.target.inicio.value + '-03:00');
  if (!Number.isFinite(nueva.getTime()) || nueva <= new Date()) {
    toast('Elegí una fecha futura.');
    return;
  }
  void guardarSeguimiento(e.submitter, f, 'reschedule', nueva);
});

async function guardarSeguimiento(button, followup, operation, date) {
  if (!button || button.disabled) return;
  button.disabled = true;
  try {
    const version = await API.cambiarSeguimiento(followup, operation, date);
    const refreshed = await recargar(DATA.periodDays);
    if (!refreshed) { cerrarDetalle(); toast('Seguimiento guardado. Recargá el panel para ver el cambio.'); return; }
    if (segAbierto === followup.id) {
      const next = DATA.followups.find(item => item.leadId === followup.leadId
        && item.done === (operation === 'complete') && Date.parse(item.version) === Date.parse(version)
        && (operation !== 'complete' || Date.parse(item.eventAt) === Date.parse(version)));
      if (next) abrirDetalle(next.id);
      else cerrarDetalle();
    }
    toast(operation === 'reschedule' ? `Reprogramado para ${cuandoTexto(date).toLowerCase()}.`
      : operation === 'complete' ? 'Seguimiento marcado como hecho.' : 'Seguimiento marcado como pendiente.');
  } catch (error) {
    if (error.code === 'P0002') {
      cerrarDetalle();
      await recargar(DATA.periodDays);
      toast('El seguimiento cambió. Revisá la agenda actualizada.');
    } else toast(error.message || 'No se pudo guardar el seguimiento.');
  } finally { button.disabled = false; }
}

document.addEventListener('keydown', e => { if (e.key === 'Escape' && segAbierto) cerrarDetalle(); });
['clientes', 'clientesVendedor'].forEach(k => $(`[data-filter="${k}"]`).addEventListener('input', renderClientes));
$('[data-filter="agendaVendedor"]').addEventListener('input', renderAgenda);
$('[data-filter="vendedor"]').addEventListener('input', () => vendedorActual && renderVendedor(vendedorActual));
