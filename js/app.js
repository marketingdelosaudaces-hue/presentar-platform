/* Lógica de pantalla del panel de gerencia: arma la vista con los datos de api.js */
/* =====================================================================
   ESTADO — se llena desde Supabase en cargar(). No edites números acá:
   todo sale de la base a través de js/api.js.
   ===================================================================== */
const API = window.PresentarAPI, CFG = window.PRESENTAR_CONFIG;
let SESION = null;
let DATA = {
  org: { id: null, name: '', initials: '' }, user: { id: null, firstName: '' },
  plan: { name: '', seatsUsed: 0, seatsTotal: null, priceText: '' },
  periodDays: 30, previousPeriod: null, dailyVisits: [], origin: null,
  members: [], leads: [], teamContacts: [], savedContacts: [], invoices: []
};

const iniciales = t => { const w = String(t || '').trim().split(/\s+/).filter(Boolean); return (w.length > 1 ? w[0][0] + w[1][0] : (w[0] || '·').slice(0, 2)).toUpperCase(); };
const dateArgentina = new Intl.DateTimeFormat('en-CA', {
  timeZone: CFG.zonaHoraria, year: 'numeric', month: '2-digit', day: '2-digit'
});
const diaISO = date => dateArgentina.format(new Date(date));
const sumarDias = (day, days) => new Date(Date.parse(day + 'T12:00:00Z') + days * 864e5).toISOString().slice(0, 10);
const originStats = visits => {
  const counts = { nfc: 0, qr: 0, link: 0 };
  for (const visit of visits) if (Object.hasOwn(counts, visit.origen)) counts[visit.origen]++;
  return Object.values(counts).some(Boolean) ? counts : null;
};

async function cargar(dias) {
  const org = SESION.organizacion;
  const hasta = new Date();
  const primerDia = sumarDias(diaISO(hasta), 1 - dias);
  const desde = new Date(primerDia + 'T00:00:00-03:00');
  const previo = new Date(sumarDias(primerDia, -dias) + 'T00:00:00-03:00');
  const base = await API.snapshot(org.id, previo, hasta);
  const inter = base.interacciones.filter(row => new Date(row.fecha) >= desde);
  const interPrev = base.interacciones.filter(row => new Date(row.fecha) < desde);
  const visitas = inter.filter(row => row.tipo === 'visita');
  const guardados = inter.filter(row => row.tipo === 'guardado');
  const leadsPeriodo = base.leads.filter(row => new Date(row.fecha) >= desde && new Date(row.fecha) < hasta);
  const toContact = row => ({
    name: row.nombre || 'Sin nombre', company: row.empresa || '', memberId: String(row.usuario),
    date: row.fecha && diaISO(row.fecha)
  });

  const members = base.integrantes.map(user => {
    const name = user.tarjeta?.nombre || user.nombre || user.email || 'Sin nombre';
    const memberVisits = visitas.filter(row => row.usuario === user.id);
    const lp = leadsPeriodo.filter(row => row.usuario === user.id);
    const slug = user.tarjeta?.slug;
    return {
      id: String(user.id), name, role: user.tarjeta?.cargo || user.cargo || '', initials: iniciales(name),
      photo: user.tarjeta?.foto || '', visits: memberVisits.length, origin: originStats(memberVisits),
      saved: guardados.filter(row => row.usuario === user.id).length, leads: lp.length,
      opps: lp.filter(row => row.estado === 'Oportunidad').length, won: lp.filter(row => row.estado === 'Ganado').length,
      status: user.activo ? 'Activa' : 'Pausada',
      cardUrl: slug ? CFG.rutas.tarjetaPublica(slug, user.tarjeta.alias) : null,
      editUrl: slug ? CFG.rutas.editorEquipo(user.id) : null
    };
  });

  const visitsByDay = new Map();
  for (const visit of visitas) {
    const day = diaISO(visit.fecha);
    visitsByDay.set(day, (visitsByDay.get(day) || 0) + 1);
  }
  return {
    org: { id: org.id, name: org.nombre || 'Mi empresa', initials: iniciales(org.nombre || 'ME') },
    user: { id: SESION.usuario.id, firstName: (SESION.usuario.nombre || '').trim().split(/\s+/)[0] || 'equipo' },
    plan: { name: 'Empresas', seatsUsed: members.filter(member => member.cardUrl).length, seatsTotal: null, priceText: '' },
    periodDays: dias,
    previousPeriod: interPrev.length ? { visits: interPrev.filter(row => row.tipo === 'visita').length } : null,
    dailyVisits: visitas.length ? Array.from({ length: dias }, (_, index) => {
      const date = sumarDias(primerDia, index);
      return { date, visits: visitsByDay.get(date) || 0 };
    }) : [],
    origin: originStats(visitas),
    members,
    leads: base.leads.map(row => ({
      ...toContact(row), id: String(row.id), email: row.email || '', phone: row.telefono || '',
      source: row.origen || 'Formulario', status: row.estado, rawStatus: row.rawStatus
    })),
    leadsPeriodo: leadsPeriodo.map(row => String(row.id)),
    savedContacts: guardados.map(row => ({
      name: 'Guardó el contacto', company: (row.origen || '').toUpperCase(), memberId: String(row.usuario), date: diaISO(row.fecha)
    })),
    teamContacts: base.contactos.map(toContact),
    invoices: []
  };
}

/* ===== Utilidades ===== */
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const nf = new Intl.NumberFormat('es-AR');
const pct = (a, b) => b ? (a / b * 100).toLocaleString('es-AR', { maximumFractionDigits: 1 }) + '%' : '0%';
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;' }[c]));
const norm = s => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const dateLabel = new Intl.DateTimeFormat('es-AR', { day: 'numeric', month: 'short', year: 'numeric' });
const fmtDate = iso => iso ? dateLabel.formatToParts(new Date(iso + 'T12:00:00'))
  .filter(part => part.type !== 'literal').map(part => part.value).join(' ') : '—';
const daysSince = iso => iso ? Math.max(0, (Date.parse(diaISO(Date.now())) - Date.parse(iso)) / 864e5) : 0;
const memberById = id => DATA.members.find(m => m.id === id);
function toast(msg) { const t = $('[data-toast]'); ($('dialog[open]') || document.body).append(t); t.textContent = msg; t.classList.add('show'); clearTimeout(t._h); t._h = setTimeout(() => t.classList.remove('show'), 2600); }
const STATUS_CHIP = { Nuevo: 'chip-new', Contactado: 'chip-soft', Oportunidad: 'chip-dark', Ganado: 'chip-ok', Perdido: '' };
const STATUSES = ['Nuevo', 'Contactado', 'Oportunidad', 'Ganado', 'Perdido'];
const avatar = m => `<div class="avatar">${m.photo ? `<img src="${esc(m.photo)}" alt="">` : esc(m.initials)}</div>`;

/* ===== Cálculos ===== */
function totals(dataset = DATA) {
  const sum = k => dataset.members.reduce((a, m) => a + (m[k] || 0), 0);
  const ids = new Set(dataset.leadsPeriodo || dataset.leads.map(l => l.id));
  const lp = dataset.leads.filter(l => ids.has(l.id));
  return { visits: sum('visits'), saved: sum('saved'), leads: lp.length, opps: lp.filter(l => l.status === 'Oportunidad').length, won: lp.filter(l => l.status === 'Ganado').length };
}
function trendText(cur, prev) {
  if (prev == null) return 'Primer período con datos: todavía no hay con qué comparar.';
  if (!prev) return cur ? 'Sin datos en el período anterior.' : 'Igual que el período anterior.';
  const d = (cur - prev) / prev * 100;
  return `${d >= 0 ? '↑' : '↓'} ${Math.abs(d).toLocaleString('es-AR', { maximumFractionDigits: 0 })}% vs. los ${DATA.periodDays} días anteriores`;
}

/* ===== Render ===== */
function bind(key, val) { $$(`[data-bind="${key}"]`).forEach(el => el.textContent = val); }
function bindWidth(key, val) { $$(`[data-bind-width="${key}"]`).forEach(el => el.style.width = val); }

function render() {
  const t = totals();
  const { seatsUsed, seatsTotal } = DATA.plan;
  bind('orgName', DATA.org.name); bind('orgInitials', DATA.org.initials); bind('userFirstName', DATA.user.firstName);
  bind('periodDays', DATA.periodDays);
  bind('visits', nf.format(t.visits)); bind('saved', nf.format(t.saved)); bind('leads', nf.format(t.leads)); bind('opps', nf.format(t.opps));
  bind('visitsTrend', trendText(t.visits, DATA.previousPeriod && DATA.previousPeriod.visits));
  bind('convPct', pct(t.leads, t.visits));
  bindWidth('leadsBarPct', Math.max(t.leads ? 2 : 0, t.visits ? t.leads / t.visits * 100 : 0) + '%');
  bindWidth('oppsBarPct', (t.visits ? t.opps / t.visits * 100 : 0) + '%');
  bind('leadsNew', DATA.leads.filter(l => l.status === 'Nuevo').length);
  bind('planName', DATA.plan.name); bind('planPriceText', DATA.plan.priceText);
  bind('planUsageText', `${seatsUsed} tarjeta${seatsUsed === 1 ? '' : 's'} en uso`);
  bind('planUsageShort', seatsUsed);
  bindWidth('planUsagePct', seatsTotal ? Math.min(100, seatsUsed / seatsTotal * 100) + '%' : '0%');
  const active = DATA.members.filter(m => m.status === 'Activa').length;
  bind('teamSummary', `${active} integrante${active === 1 ? '' : 's'} activo${active === 1 ? '' : 's'}.`);
  bind('tip', t.visits ? `${nf.format(t.leads)} de cada ${nf.format(t.visits)} visitas deja sus datos. Revisá que el formulario esté arriba en las tarjetas del equipo.` : 'Cuando el equipo comparta sus tarjetas, vas a ver acá cómo convierten.');
  bind('teamContactsCount', DATA.teamContacts.length);

  renderChart(); renderTeam(); renderLeads(); renderContacts(); renderFunnel(t); renderInvoices();
}

function renderChart() {
  const bars = $('[data-chart]'), xs = $('[data-chart-x]'), d = DATA.dailyVisits;
  if (!d.length) { bars.innerHTML = '<p class="small" style="margin:auto;text-align:center">Todavía no hay visitas diarias para mostrar.</p>'; xs.innerHTML = ''; bind('chartMax', '–'); bind('chartMid', '–'); return; }
  const max = Math.max(...d.map(x => x.visits), 1);
  bars.innerHTML = d.map(x => `<span style="height:${x.visits / max * 100}%" title="${fmtDate(x.date)}: ${x.visits} visitas"></span>`).join('');
  const step = Math.max(1, Math.floor(d.length / 4));
  xs.innerHTML = d.filter((_, i) => i % step === 0 || i === d.length - 1).map(x => `<span>${new Date(x.date + 'T12:00:00').toLocaleDateString('es-AR', { day: 'numeric', month: 'short' })}</span>`).join('');
  bind('chartMax', nf.format(max)); bind('chartMid', nf.format(Math.round(max / 2)));
}

function renderTeam() {
  const q = norm($('[data-filter="team"]').value);
  $('[data-list="teamRows"]').innerHTML = DATA.members.map(m => `<tr>
    <td><div class="person">${avatar(m)}<div><b>${esc(m.name)}</b><small>${esc(m.role)}</small></div></div></td>
    <td class="num"><b>${nf.format(m.visits)}</b></td><td class="num">${nf.format(m.saved)}</td><td class="num">${nf.format(m.leads)}</td><td class="num">${pct(m.leads, m.visits)}</td>
    <td style="text-align:right"><a class="btn btn-sm chip-soft" href="#integrante/${esc(m.id)}" style="text-decoration:none">Ver actividad</a></td></tr>`).join('');

  const pending = m => DATA.leads.filter(l => l.memberId === m.id && l.status === 'Nuevo' && daysSince(l.date) >= 2);
  const cards = DATA.members.filter(m => norm(m.name + ' ' + m.role).includes(q)).map(m => {
    const p = pending(m);
    return `<article class="card" style="gap:16px">
      <div class="person">${avatar(m).replace('class="avatar"', 'class="avatar" style="width:56px;height:56px;border-radius:16px"')}<div style="flex:1"><b style="font-size:17px">${esc(m.name)}</b><small style="font-size:13px">${esc(m.role)}</small></div><span class="chip chip-ok">${esc(m.status)}</span></div>
      <div class="grid" style="grid-template-columns:repeat(3,minmax(0,1fr));gap:8px;padding:12px;border-radius:16px;background:var(--canvas)">
        <div><div style="font-size:22px;font-weight:800">${nf.format(m.visits)}</div><div class="small">Visitas</div></div>
        <div><div style="font-size:22px;font-weight:800">${nf.format(m.leads)}</div><div class="small">Leads</div></div>
        <div><div style="font-size:22px;font-weight:800">${pct(m.leads, m.visits)}</div><div class="small">Conversión</div></div>
      </div>
      ${p.length ? `<span style="font-size:13px;color:var(--alert);font-weight:600">${p.length} lead${p.length > 1 ? 's' : ''} sin contactar hace ${daysSince(p[0].date)} días</span>` : '<span class="small" style="font-size:13px">Sin leads pendientes.</span>'}
      <a class="btn btn-purple" href="#integrante/${esc(m.id)}">Ver actividad</a></article>`;
  });
  if (DATA.plan.seatsTotal == null || DATA.plan.seatsUsed < DATA.plan.seatsTotal) cards.push(`<button type="button" class="card dashed span2" data-open="dlg-sumar"><span class="empty-icon" style="width:56px;height:56px;border-radius:999px" aria-hidden="true"><svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="#11131b" stroke-width="2.4"><path d="M12 5v14M5 12h14"/></svg></span><strong style="font-size:20px">Sumá a tu equipo</strong><span style="font-size:14px;color:var(--ink-2);max-width:380px">Cada integrante recibe su tarjeta y su perfil. Vos ves visitas, leads y seguimiento de todos en un solo lugar.</span></button>`);
  $('[data-list="teamCards"]').innerHTML = cards.join('') || '<p class="small">No encontramos integrantes con esa búsqueda.</p>';
}

function leadCard(l) {
  const m = memberById(l.memberId) || {}, d = daysSince(l.date);
  return `<div style="padding:16px;border-radius:18px;border:1px solid var(--line);display:flex;flex-direction:column;gap:10px">
    <div class="row-between" style="align-items:flex-start"><div><b style="font-size:15px">${esc(l.name)}</b><div class="small">${esc(l.company || 'Sin empresa')} · ${esc(l.source)} · ${fmtDate(l.date)}</div></div><span class="chip ${STATUS_CHIP[l.status] || ''}">${esc(l.status)}</span></div>
    <span class="small" style="color:var(--ink-2)">Captado por ${esc(m.name || '—')}${l.status === 'Nuevo' && d >= 2 ? ` · sin contactar hace ${d} días` : ''}</span>
    <div style="display:flex;gap:8px">${l.phone ? `<a class="btn btn-dark btn-sm" style="flex:1" href="tel:${esc(l.phone)}">Llamar</a>` : ''}${l.email ? `<a class="btn btn-outline btn-sm" style="flex:1" href="mailto:${esc(l.email)}">Email</a>` : ''}<a class="btn btn-outline btn-sm" style="flex:1" href="#leads">Ver en Leads</a></div></div>`;
}

let statusFilter = 'Todos';
function renderLeads() {
  const q = norm($('[data-filter="leads"]').value);
  const sorted = [...DATA.leads].sort((a, b) => b.date.localeCompare(a.date));
  $('[data-list="lastLeads"]').innerHTML = sorted.slice(0, 3).map(leadCard).join('') || '<p class="small">Todavía no hay leads.</p>';
  const rows = sorted.filter(l => (statusFilter === 'Todos' || l.status === statusFilter) && norm([l.name, l.company, l.email].join(' ')).includes(q));
  $('[data-list="leadRows"]').innerHTML = rows.map(l => {
    const m = memberById(l.memberId) || {}, d = daysSince(l.date);
    return `<tr>
      <td><b>${esc(l.name)}</b><div class="small">${esc(l.company || 'Sin empresa')}${l.email ? ' · ' + esc(l.email) : ''}</div></td>
      <td><span class="chip chip-soft">${esc(l.source)}</span></td>
      <td><div class="person">${m.initials ? avatar(m).replace('class="avatar"', 'class="avatar" style="width:28px;height:28px;border-radius:8px;font-size:11px"') : ''}<span>${esc(m.name || '—')}</span></div></td>
      <td>${fmtDate(l.date)}${l.status === 'Nuevo' && d >= 2 ? `<div style="font-size:12px;color:var(--alert);font-weight:600">Sin contactar hace ${d} días</div>` : ''}</td>
      <td><label><span class="sr-only">Estado de ${esc(l.name)}</span><select data-lead-status="${esc(l.id)}" class="chip ${STATUS_CHIP[l.status] || ''}" style="min-height:36px;border:1.5px solid var(--ink);padding:0 10px">${STATUSES.map(s => `<option ${s === l.status ? 'selected' : ''}>${s}</option>`).join('')}</select></label></td>
      <td style="text-align:right;white-space:nowrap">${l.phone ? `<a class="btn btn-dark btn-sm" href="tel:${esc(l.phone)}">Llamar</a> ` : ''}${l.email ? `<a class="btn btn-outline btn-sm" href="mailto:${esc(l.email)}">Email</a>` : ''}</td></tr>`;
  }).join('') || `<tr><td colspan="6" style="padding:40px;text-align:center;color:var(--muted)">No hay leads ${statusFilter === 'Todos' ? 'con esa búsqueda' : 'en estado ' + statusFilter.toLowerCase()}.</td></tr>`;
}

function renderContacts() {
  const empty = (title, text) => `<section class="card empty"><div class="empty-icon" aria-hidden="true"><svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="#11131b" stroke-width="2"><rect x="4" y="3" width="16" height="18" rx="3"/><circle cx="12" cy="10" r="3"/><path d="M8 17c.7-1.8 2.2-2.7 4-2.7s3.3.9 4 2.7"/></svg></div><h2 class="h2" style="font-size:24px">${title}</h2><p class="lead" style="max-width:480px;line-height:1.5">${text}</p></section>`;
  const table = list => `<section class="card" style="padding:0;overflow:hidden"><div class="table-wrap"><table style="min-width:700px"><thead><tr><th>Contacto</th><th>Empresa</th><th>De la tarjeta de</th><th>Fecha</th></tr></thead><tbody>${list.map(c => `<tr><td><b>${esc(c.name)}</b></td><td>${esc(c.company || '—')}</td><td>${esc((memberById(c.memberId) || {}).name || '—')}</td><td>${c.date ? fmtDate(c.date) : '—'}</td></tr>`).join('')}</tbody></table></div></section>`;
  $('[data-tabpanel="saved"]').innerHTML = DATA.savedContacts.length ? table(DATA.savedContacts) : empty('Todavía nadie guardó un contacto.', 'Acá aparece cada persona que toca "Guardar contacto" en la tarjeta de alguien del equipo: quién fue, de qué tarjeta y cuándo.');
  $('[data-tabpanel="team"]').innerHTML = DATA.teamContacts.length ? table(DATA.teamContacts) : empty('El equipo todavía no cargó contactos.', 'Acá ves los contactos que cada integrante carga o escanea desde su app, con su seguimiento.');
}

function renderFunnel(t) {
  const steps = [['Visitas', t.visits, 'Abrieron una tarjeta del equipo.'], ['Leads', t.leads, `${pct(t.leads, t.visits)} de las visitas dejó sus datos.`], ['Oportunidades', t.opps, `${pct(t.opps, t.leads)} de los leads.`], ['Ganados', t.won, 'Leads marcados como ganados.']];
  const max = Math.max(t.visits, 1);
  $('[data-list="funnelSteps"]').innerHTML = steps.map(([n, v, h], i) => `<div style="padding:0 20px;${i ? 'border-left:1px solid var(--line);' : 'padding-left:0;'}display:flex;flex-direction:column;gap:10px">
    <span class="small" style="font-size:13px;font-weight:700">${i + 1} · ${n.toUpperCase()}</span><span style="font-size:52px;font-weight:800;letter-spacing:-.03em;line-height:1">${nf.format(v)}</span>
    <div style="height:120px;display:flex;align-items:flex-end"><div style="width:100%;height:${Math.max(v ? 4 : 2, v / max * 120)}px;border-radius:${i ? 999 : 16}px;background:${i === 0 ? 'var(--ink)' : v ? 'var(--purple)' : 'var(--line)'}"></div></div>
    <span style="font-size:13px;color:var(--ink-2)">${h}</span></div>`).join('');
  const drops = [[Math.max(0, t.visits - t.leads), 'Entre la visita y el lead.', `${nf.format(Math.max(0, t.visits - t.leads))} de ${nf.format(t.visits)} personas miraron una tarjeta y se fueron sin dejar datos. Probá subir el formulario o sumar una promo.`], [t.leads - t.opps, 'Entre el lead y la oportunidad.', 'Hay leads sin avanzar. Revisá en Leads cuáles siguen sin contactar.']];
  const worst = t.visits ? drops.sort((a, b) => b[0] - a[0])[0] : [0, 'Todavía no hay datos.', 'Cuando el equipo reciba visitas, acá te marcamos dónde se pierden.'];
  bind('bottleneckTitle', worst[1]); bind('bottleneckText', worst[2]);
  $('[data-list="origin"]').innerHTML = renderOrigins(DATA.origin);
  $('[data-list="funnelByMember"]').innerHTML = DATA.members.map(m => `<div class="person">${avatar(m)}<div style="flex:1"><b style="font-size:14px">${esc(m.name)}</b><small>${nf.format(m.visits)} → ${nf.format(m.leads)} → ${nf.format(m.opps)} → ${nf.format(m.won)}</small></div><a href="#integrante/${esc(m.id)}" style="font-size:13px;font-weight:700">Ver</a></div>`).join('');
}

function renderOrigins(o) {
  const ot = o ? o.nfc + o.qr + o.link : 0;
  return o && ot ? [['Toque NFC', o.nfc], ['Código QR', o.qr], ['Link compartido', o.link]].map(([n, v]) => `<div class="row-between" style="font-size:14px"><span>${n}</span><b>${nf.format(v)} · ${pct(v, ot)}</b></div>`).join('') : '<p class="small">Todavía no registramos el origen de las visitas.</p>';
}

function renderInvoices() {
  $('[data-list="invoices"]').innerHTML = DATA.invoices.length ? DATA.invoices.map(f => `<div class="row-between" style="padding:14px 0;border-top:1px solid var(--line)"><span>${esc(f.period)}</span><span style="color:var(--ink-2)">${esc(f.amount)}</span><span class="chip chip-ok">${esc(f.status)}</span><a href="${esc(f.pdfUrl)}" style="font-size:13px;font-weight:700">Descargar PDF</a></div>`).join('') : '<p class="small">Todavía no hay facturas.</p>';
}

function renderMember(id) {
  const m = memberById(id); if (!m) return;
  bind('mName', m.name); bind('mRole', m.role); bind('mInitials', m.initials);
  bind('mVisits', nf.format(m.visits)); bind('mSaved', nf.format(m.saved)); bind('mLeads', nf.format(m.leads)); bind('mConv', pct(m.leads, m.visits));
  for (const [key, url] of [['mCardUrl', m.cardUrl], ['mEditUrl', m.editUrl]]) {
    const link = $('[data-bind-href="' + key + '"]');
    if (url) { link.href = url; link.removeAttribute('aria-disabled'); }
    else { link.removeAttribute('href'); link.setAttribute('aria-disabled', 'true'); }
  }
  $('[data-list="memberOrigin"]').innerHTML = renderOrigins(m.origin);
  $('[data-list="memberLeads"]').innerHTML = DATA.leads.filter(l => l.memberId === m.id).map(leadCard).join('') || '<p class="small">Todavía no tiene leads.</p>';
}

/* ===== Router por hash (#resumen, #equipo, #integrante/lucia, …) ===== */
let firstRoute = true;
function route() {
  const [view, param] = (location.hash.slice(1) || 'resumen').split('/');
  const known = $$('[data-view]').some(section => section.dataset.view === view);
  const target = view === 'integrante' && !memberById(param) ? 'equipo' : known ? view : 'resumen';
  $$('[data-view]').forEach(s => s.classList.toggle('is-active', s.dataset.view === target));
  const navKey = target === 'integrante' ? 'equipo' : target;
  $$('[data-nav]').forEach(a => a.dataset.nav === navKey ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current'));
  if (target === 'integrante') renderMember(param);
  const h = $(`[data-view="${target}"] h1`); if (h && !firstRoute) { h.setAttribute('tabindex', '-1'); h.focus({ preventScroll: true }); }
  firstRoute = false;
  window.scrollTo(0, 0);
}

/* ===== Eventos ===== */
document.addEventListener('click', e => {
  const open = e.target.closest('[data-open]'); if (open) { $('#' + open.dataset.open).showModal(); return; }
  const close = e.target.closest('[data-close]'); if (close) { close.closest('dialog').close(); return; }
  const p = e.target.closest('[data-period] button'); if (p) {
    $$('[data-period] button').forEach(b => b.setAttribute('aria-pressed', b === p));
    recargar(Number(p.dataset.days)); return;
  }
  const s = e.target.closest('[data-status-filter] button'); if (s) {
    $$('[data-status-filter] button').forEach(b => b.setAttribute('aria-pressed', b === s));
    statusFilter = s.dataset.status; renderLeads(); return;
  }
  const tab = e.target.closest('[data-tab]'); if (tab) {
    $$('[data-tab]').forEach(b => b.setAttribute('aria-selected', b === tab));
    $$('[data-tabpanel]').forEach(p => p.hidden = p.dataset.tabpanel !== tab.dataset.tab); return;
  }
  const fmt = e.target.closest('[data-fmt]'); if (fmt) {
    $$('[data-fmt]').forEach(b => b.setAttribute('aria-pressed', b === fmt));
    bind('reportCta', fmt.dataset.fmt === 'pdf' ? 'Descargar PDF' : 'Descargar CSV'); return;
  }
  const n = e.target.closest('[data-notify]'); if (n) {
    n.disabled = true;
    API.avisarme(DATA.user.id, n.dataset.notify).then(() => { n.textContent = 'Te vamos a avisar'; toast('Listo, te avisamos cuando esté disponible.'); })
      .catch(err => { n.disabled = false; toast('No pudimos guardar el aviso. Probá de nuevo.'); console.error(err); });
    return;
  }
  const a = e.target.closest('[data-action]'); if (a) {
    if (a.dataset.action === 'logout') { API.cerrarSesion().catch(() => toast('No pudimos cerrar sesión. Volvé a intentar.')); return; }
    if (a.dataset.action.startsWith('csv')) { downloadCsv(a.dataset.action); return; }
  }
});
document.addEventListener('change', async event => {
  const select = event.target.closest('[data-lead-status]');
  if (!select || select.disabled) return;
  const lead = DATA.leads.find(row => row.id === select.dataset.leadStatus);
  if (!lead || lead.status === select.value) return;
  const status = select.value;
  select.disabled = true;
  try {
    await API.cambiarEstadoLead(lead.id, status, lead.rawStatus);
    const refreshed = await recargar(DATA.periodDays);
    toast(refreshed ? `${lead.name}: ahora está en "${status}".` : 'Estado guardado. Recargá el panel para ver el cambio.');
  } catch (error) {
    if (error.code === 'P0002') await recargar(DATA.periodDays);
    else { select.value = lead.status; select.disabled = false; }
    toast(error.code === 'P0002' ? 'El lead se actualizó en otra sesión. Revisá su estado.' : 'No se pudo guardar el cambio. Probá de nuevo.');
  }
});
$('[data-filter="team"]').addEventListener('input', renderTeam);
$('[data-filter="leads"]').addEventListener('input', renderLeads);
$('[data-form="invite"]').addEventListener('submit', async event => {
  event.preventDefault();
  const form = event.currentTarget;
  const submit = event.submitter;
  const fields = new FormData(form);
  if (submit.disabled) return;
  submit.disabled = true;
  try {
    await API.invitar(DATA.org.id, DATA.user.id, {
      nombre: fields.get('nombre'), email: fields.get('email'), cargo: fields.get('cargo'),
      rol: fields.get('rol'), tarjeta: fields.get('tarjeta'), copiarEmpresa: fields.get('copiarEmpresa') === 'on'
    });
    form.reset();
    form.closest('dialog').close();
    toast('Solicitud registrada en Administración.');
  } catch (error) {
    toast(error instanceof Error ? error.message : 'No se pudo crear la solicitud.');
  } finally {
    submit.disabled = false;
  }
});
$('[data-form="report"]').addEventListener('submit', async event => {
  event.preventDefault();
  const form = event.currentTarget, submit = event.submitter;
  const fields = new FormData(form);
  const sections = ['kpis', 'equipo', 'leads'].filter(key => fields.has(key));
  if (!sections.length) { toast('Elegí qué incluir en el reporte.'); return; }
  const pdf = $('[data-fmt="pdf"]').getAttribute('aria-pressed') === 'true';
  submit.disabled = true;
  try {
    const dataset = await cargar(Number(fields.get('periodo')));
    const blocks = reportBlocks(dataset, sections);
    form.closest('dialog').close();
    if (pdf) printReport(dataset, blocks);
    else exportRows('reporte', [[dataset.org.name], [`Últimos ${dataset.periodDays} días`], ...blocks.flatMap(([title, rows]) => [[], [title], ...rows])]);
  } catch {
    toast('No pudimos preparar el reporte. Volvé a intentar.');
  } finally { submit.disabled = false; }
});
$$('dialog').forEach(d => d.addEventListener('click', e => { if (e.target === d) d.close(); }));

function leadRows(leads, dataset = DATA) {
  return [['Nombre', 'Empresa', 'Email', 'Teléfono', 'Origen', 'Integrante', 'Fecha', 'Estado'],
    ...leads.map(lead => [lead.name, lead.company, lead.email, lead.phone, lead.source,
      dataset.members.find(member => member.id === lead.memberId)?.name, fmtDate(lead.date), lead.status])];
}

function exportRows(name, rows) {
  const cell = value => {
    const text = String(value ?? '');
    const safe = typeof value === 'string' && /^[\s\uFEFF]*[=+@-]/.test(text) ? "'" + text : text;
    return '"' + safe.replaceAll('"', '""') + '"';
  };
  const csv = '\ufeff' + rows.map(row => row.map(cell).join(';')).join('\n');
  const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
  const link = Object.assign(document.createElement('a'), { href: url, download: `presentar-${name}.csv` });
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 0);
}

function downloadCsv(kind) {
  const name = kind.replace('csv-', '');
  if (name === 'contacts') {
    const list = $('[data-tab="team"]').getAttribute('aria-selected') === 'true' ? DATA.teamContacts : DATA.savedContacts;
    exportRows(name, [['Nombre', 'Empresa', 'Integrante', 'Fecha'],
      ...list.map(row => [row.name, row.company, memberById(row.memberId)?.name, fmtDate(row.date)])]);
  } else {
    const member = name === 'member' ? location.hash.split('/')[1] : null;
    const filtered = member ? DATA.leads.filter(lead => lead.memberId === member) : DATA.leads;
    exportRows(name, leadRows(filtered));
  }
}

function reportBlocks(dataset, sections) {
  const blocks = [];
  const counts = totals(dataset);
  if (sections.includes('kpis')) blocks.push(['Indicadores y embudo', [
    ['Indicador', 'Valor'], ['Visitas', counts.visits], ['Contactos guardados', counts.saved], ['Leads', counts.leads],
    ['Oportunidades', counts.opps], ['Ganados', counts.won]
  ]]);
  if (sections.includes('equipo')) blocks.push(['Rendimiento del equipo', [
    ['Integrante', 'Visitas', 'Guardados', 'Leads', 'Conversión'],
    ...dataset.members.map(member => [member.name, member.visits, member.saved, member.leads, pct(member.leads, member.visits)])
  ]]);
  if (sections.includes('leads')) {
    const selected = new Set(dataset.leadsPeriodo);
    blocks.push(['Leads del período', leadRows(dataset.leads.filter(lead => selected.has(lead.id)), dataset)]);
  }
  return blocks;
}

function printReport(dataset, blocks) {
  const report = document.createElement('section');
  report.id = 'presentar-print-report';
  report.innerHTML = '<style>#presentar-print-report{display:none}@media print{body>*:not(#presentar-print-report){display:none!important}#presentar-print-report{display:block}#presentar-print-report td{overflow-wrap:anywhere}}</style>'
    + `<h1>${esc(dataset.org.name)}</h1><p>Últimos ${dataset.periodDays} días</p>`
    + blocks.map(([title, [header, ...rows]]) => `<h2>${esc(title)}</h2><table><thead><tr>${header.map(cell => `<th>${esc(cell)}</th>`).join('')}</tr></thead>
      <tbody>${rows.map(row => `<tr>${row.map(cell => `<td>${esc(cell)}</td>`).join('')}</tr>`).join('')}</tbody></table>`).join('');
  document.body.append(report);
  window.addEventListener('afterprint', () => report.remove(), { once: true });
  window.print();
}

let loadRequest = 0;
async function recargar(days) {
  const request = ++loadRequest;
  document.body.classList.add('is-loading');
  try {
    const dataset = await cargar(days);
    if (request !== loadRequest) return;
    DATA = dataset;
    render();
    const [view, member] = location.hash.slice(1).split('/');
    if (view === 'integrante') renderMember(member);
    return true;
  } catch {
    if (request === loadRequest) {
      $$('[data-period] button').forEach(button => button.setAttribute('aria-pressed', Number(button.dataset.days) === DATA.periodDays));
      toast('No pudimos cargar los datos. Revisá la conexión.');
    }
  } finally {
    if (request === loadRequest) document.body.classList.remove('is-loading');
  }
}

async function iniciar() {
  try {
    SESION = await API.exigirGerencia();
    if (!SESION) return;
    DATA = await cargar(DATA.periodDays);
    render(); route();
    window.addEventListener('hashchange', route);
    API.intereses().then(features => {
      const button = $('[data-notify="eventos"]');
      if (features.includes('eventos')) {
        button.disabled = true;
        button.textContent = 'Te vamos a avisar';
      }
    }).catch(() => {});
  } catch (error) {
    console.error(error);
    $('[data-loader]').innerHTML = '<div><strong>No se pudo abrir el panel.</strong><p>Revisá la conexión y volvé a cargar la página.</p></div>';
    return;
  }
  document.body.classList.remove('is-loading');
}
iniciar();
