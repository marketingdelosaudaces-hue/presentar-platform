/* Vista de consulta. Comparte los clientes y seguimientos del panel de Empresas. */

const GM = { view: 'atencion', vendor: '', status: '', period: 30, report: null, drill: null, fromList: false };
const gStatuses = Object.keys(STATUS_CHIP);
const gIsClosed = client => ['Ganado', 'Perdido'].includes(client.status);
const gChip = client => `<span class="g-chip s-${esc(norm(client.status))}">${esc(client.status)}</span>`;

function gAttention() {
  const nextByClient = new Map();
  for (const f of DATA.followups) {
    const next = nextByClient.get(f.leadId);
    if (!f.done && (!next || f.start < next.start)) nextByClient.set(f.leadId, f);
  }
  const today = diaISO(Date.now());
  const items = DATA.clients.filter(client => !gIsClosed(client) &&
    (!GM.vendor || client.memberId === GM.vendor) && (!GM.status || client.status === GM.status))
    .map(client => ({ client, next: nextByClient.get(client.id) }));
  const scheduled = items.filter(item => item.next).sort((a, b) => a.next.start - b.next.start);
  return {
    nextByClient,
    vencidas: scheduled.filter(item => diaISO(item.next.start) < today),
    hoy: scheduled.filter(item => diaISO(item.next.start) === today),
    sinaccion: items.filter(item => !item.next)
  };
}

function gWhen(f) {
  const day = diaISO(f.start), today = diaISO(Date.now());
  return {
    css: day < today ? 'is-late' : day === today ? 'is-today' : '',
    text: (day === today ? 'Hoy' : diaCorto(f.start)) + ' · ' + hora(f.start)
  };
}

function gActionTable(groups, empty) {
  const withRows = groups.filter(group => group.items.length);
  if (!withRows.length) return `<div class="g-empty"><b>${esc(empty)}</b></div>`;
  const rows = items => items.map(({ client, next }) => {
    const member = memberById(client.memberId);
    const when = next && gWhen(next);
    return `<tr role="row" data-g-open="${esc(client.id)}">
      <td role="cell" class="c-contact"><button type="button" class="g-rowbtn" data-g-open="${esc(client.id)}"><b>${esc(client.name)}</b><small>${esc(client.interest || client.source)}</small></button></td>
      <td role="cell" class="c-company">${esc(client.company || '—')}</td>
      <td role="cell" class="c-owner"><span class="g-owner"><span class="g-ini" aria-hidden="true">${esc(member?.initials || '·')}</span>${esc(member?.name || 'Sin asignar')}</span></td>
      <td role="cell" class="c-state">${gChip(client)}</td>
      <td role="cell" class="c-action">${next ? `<span class="g-act"><i class="g-dot t-${esc(next.type)}" aria-hidden="true"></i><span>${esc(tipoDe(next.type).label)}${next.next ? ' · ' + esc(next.next) : ''}</span></span>` : '—'}</td>
      <td role="cell" class="c-date">${when ? `<span class="g-date ${when.css}">${esc(when.text)}</span>` : '<span class="g-muted">Sin agendar</span>'}</td>
    </tr>`;
  }).join('');
  return `<table class="g-tbl" role="table"><thead role="rowgroup"><tr role="row">${['Contacto', 'Empresa', 'Responsable', 'Estado', 'Próxima acción', 'Fecha'].map(label => `<th role="columnheader" scope="col">${label}</th>`).join('')}</tr></thead>
    ${withRows.map(({ label, items }) => `<tbody role="rowgroup">${label ? `<tr class="g-group" role="row"><th colspan="6" scope="rowgroup">${label} <span class="num">${nf.format(items.length)}</span></th></tr>` : ''}${rows(items)}</tbody>`).join('')}</table>`;
}

function gRenderAttention(attention) {
  const { vencidas, hoy, sinaccion } = attention;
  const views = [
    ['atencion', 'Requieren atención', vencidas.length + hoy.length],
    ['vencidas', 'Vencidas', vencidas.length],
    ['hoy', 'Hoy', hoy.length],
    ['sinaccion', 'Sin próxima acción', sinaccion.length]
  ];
  $('[data-g-views]').innerHTML = views.map(([id, label, count]) => `<button type="button" data-gview="${id}" aria-pressed="${GM.view === id}" class="${id === 'vencidas' ? 'is-late' : ''}"><span>${label}</span><b class="num">${DATA.agendaAvailable ? nf.format(count) : '—'}</b></button>`).join('');
  const table = $('[data-g-table]');
  if (!DATA.agendaAvailable) {
    table.innerHTML = `<div class="g-empty is-error" role="status"><b>Agenda del equipo no disponible.</b><span>${esc(DATA.agendaNotice)}</span><button type="button" class="g-btn" data-g-retry="agenda">Reintentar</button></div>`;
    return;
  }
  const empty = {
    atencion: 'No hay acciones vencidas ni programadas para hoy.',
    vencidas: 'No hay acciones vencidas.',
    hoy: 'No hay acciones programadas para hoy.',
    sinaccion: 'No hay clientes abiertos sin una próxima acción.'
  };
  const groups = GM.view === 'atencion' ? [{ label: 'Vencidas', items: vencidas }, { label: 'Hoy', items: hoy }]
    : [{ items: attention[GM.view] }];
  table.innerHTML = gActionTable(groups, DATA.clients.length ? empty[GM.view] : 'Todavía no hay clientes en el CRM.');
}

function gRenderReading(attention) {
  const from = sumarDias(diaISO(Date.now()), 1 - GM.period);
  const includes = (day, member) => day >= from && (!GM.vendor || GM.vendor === member);
  const leads = DATA.leads.filter(l => includes(l.date, l.memberId));
  const done = DATA.followups.filter(f => f.done && realizado(f) <= new Date() && includes(diaISO(realizado(f)), f.memberId));
  const statuses = gStatuses.map(status => ({ status, count: leads.filter(l => l.status === status).length }));
  const states = statuses.map(({ status, count }) => `<li><button type="button" class="g-pick" data-g-drill="estado" data-value="${status}" aria-pressed="${GM.drill?.kind === 'estado' && GM.drill.value === status}" ${count ? '' : 'disabled'}><span class="g-sw s-${norm(status)}" aria-hidden="true"></span><span>${status}</span><b class="num">${nf.format(count)}</b><small class="num">${pct(count, leads.length)}</small></button></li>`).join('');
  $('[data-g-estados]').innerHTML = `<div class="g-card-head"><h3>Distribución por estado</h3><span class="g-muted">Leads ingresados en el período, por su estado actual.</span></div>
    ${leads.length ? `<div class="g-stack" aria-hidden="true">${statuses.filter(item => item.count).map(item => `<i class="s-${norm(item.status)}" style="flex:${item.count}"></i>`).join('')}</div><ul class="g-list">${states}</ul>` : '<p class="g-muted">No ingresaron leads en el período.</p>'}`;

  const report = GM.period <= DATA.periodDays * 2 ? { rows: DATA.interacciones } : GM.report;
  const interactions = (report?.rows || []).filter(i => includes(diaISO(i.fecha), String(i.usuario)));
  const missing = '<span class="g-nd" aria-label="Sin dato">s/d</span>';
  const cell = (count, kind, member, label) => count
    ? `<button type="button" class="g-num${kind === 'vencidas' ? ' late' : ''}" data-g-drill="${kind}" data-value="${esc(member.id)}" aria-label="${esc(label)} de ${esc(member.name)}: ${nf.format(count)}" aria-pressed="${GM.drill?.kind === kind && GM.drill.value === member.id}">${nf.format(count)}</button>`
    : '<span class="g-num zero">0</span>';
  const members = DATA.members.filter(member => !GM.vendor || GM.vendor === member.id);
  const countEvent = (member, type) => report?.rows
    ? nf.format(interactions.filter(i => String(i.usuario) === member.id && i.tipo === type).length) : missing;
  $('[data-g-vendedores]').innerHTML = `<div class="g-card-head"><h3>Actividad por vendedor</h3><span class="g-muted">Tocá un número del CRM para ver los registros.</span></div>
    <div class="g-tbl-wrap" tabindex="0" role="region" aria-label="Tabla de actividad por vendedor"><table class="g-vtbl">
      <thead><tr><th rowspan="2" scope="col">Vendedor</th><th colspan="3" scope="colgroup" class="grp">CRM</th><th colspan="4" scope="colgroup" class="grp int">Interacciones con su tarjeta</th></tr>
        <tr><th scope="col" class="n">Contactos registrados</th><th scope="col" class="n">Leads nuevos</th><th scope="col" class="n">Vencidas</th>
        <th scope="col" class="n int">Visitas</th><th scope="col" class="n int">Guardados</th><th scope="col" class="n int">Clics WhatsApp</th><th scope="col" class="n int">Clics correo</th></tr></thead>
      <tbody>${members.map(m => `<tr>
        <th scope="row"><a class="g-link" href="#vendedor/${encodeURIComponent(m.id)}"><span class="g-ini" aria-hidden="true">${esc(m.initials)}</span>${esc(m.name)}</a></th>
        <td class="n">${DATA.agendaAvailable ? cell(done.filter(f => f.memberId === m.id).length, 'contactos', m, 'Contactos registrados') : missing}</td>
        <td class="n">${cell(leads.filter(l => l.memberId === m.id).length, 'leads', m, 'Leads nuevos')}</td>
        <td class="n">${DATA.agendaAvailable ? cell(attention.vencidas.filter(item => item.client.memberId === m.id).length, 'vencidas', m, 'Vencidas') : missing}</td>
        <td class="n int num">${countEvent(m, 'visita')}</td><td class="n int num">${countEvent(m, 'guardado')}</td><td class="n int">${missing}</td><td class="n int">${missing}</td>
      </tr>`).join('') || '<tr><td colspan="8" class="g-muted">Todavía no hay vendedores en el equipo.</td></tr>'}</tbody></table></div>
      ${report?.loading ? '<p role="status" class="g-note">Cargando interacciones del período…</p>' : ''}
      ${report?.error ? '<p role="status" class="g-note">No pudimos cargar las interacciones de este período.</p><button type="button" class="g-btn" data-g-retry="report">Reintentar</button>' : ''}`;
  $('[data-g-deps]').innerHTML = '<h3>Métricas que todavía no se pueden calcular</h3><ul><li><b>Interacciones</b><span>Clics en WhatsApp y correo desde la tarjeta.</span></li><li><b>Ventas del período</b><span>Hace falta una fecha de cierre para contar las ventas del período.</span></li></ul>';
  gRenderDrill(attention, leads, done);
}

function gRenderDrill(attention, leads, done) {
  const box = $('[data-g-drillbox]');
  box.hidden = !GM.drill;
  if (!GM.drill) { box.replaceChildren(); return; }
  const { kind, value } = GM.drill;
  const member = memberById(value);
  const label = { estado: value, contactos: 'Contactos registrados', leads: 'Leads nuevos', vencidas: 'Acciones vencidas' }[kind];
  const items = kind === 'vencidas' ? attention.vencidas.filter(item => item.client.memberId === value)
    : leads.filter(l => kind === 'estado' ? l.status === value : l.memberId === value)
      .map(client => ({ client, next: attention.nextByClient.get(client.id) }));
  const contacts = done.filter(f => f.memberId === value).sort((a, b) => realizado(b) - realizado(a));
  const rows = contacts.map(f => {
    const client = leadById(f.leadId);
    return `<tr data-g-open="${esc(f.leadId)}"><td class="c-contact"><button type="button" class="g-rowbtn" data-g-open="${esc(f.leadId)}"><b>${esc(client?.name || 'Cliente')}</b><small>${esc(tipoDe(f.type).label)}</small></button></td><td class="c-date">${esc(diaCorto(realizado(f)))} · ${hora(realizado(f))}</td><td class="c-action">${esc(f.summary || 'Sin notas')}</td></tr>`;
  }).join('');
  const body = kind === 'contactos' ? `<table class="g-tbl"><thead><tr><th scope="col">Contacto</th><th scope="col">Fecha</th><th scope="col">Qué se habló</th></tr></thead><tbody>${rows}</tbody></table>`
    : gActionTable([{ items }], 'Sin registros para esta selección.');
  box.innerHTML = `<div class="g-drill-head"><div><span class="g-eyebrow">Registros que explican el número</span><h3 tabindex="-1">${esc(label)}${member ? ' · ' + esc(member.name) : ''}</h3></div><button class="g-icon" type="button" data-g-drill-close aria-label="Cerrar registros">✕</button></div>${body}`;
}

function renderGerencia() {
  const seller = $('[data-g-filter="vend"]');
  seller.replaceChildren(new Option('Todos los vendedores', ''), ...DATA.members.map(m => new Option(m.name, m.id)));
  seller.value = GM.vendor;
  GM.vendor = seller.value;
  const status = $('[data-g-filter="estado"]');
  status.replaceChildren(new Option('Todos los estados', ''), ...gStatuses.filter(s => !['Ganado', 'Perdido'].includes(s)).map(s => new Option(s, s)));
  status.value = GM.status;
  $('[data-g-clear]').hidden = !(GM.vendor || GM.status);
  $('[data-g="hoyLabel"]').textContent = cap(diaLargo(new Date()));
  $('[data-g="scope"]').textContent = 'El período se aplica a la lectura gerencial. El filtro de estado se aplica a las acciones pendientes.';
  $('[data-g="readScope"]').textContent = `Últimos ${GM.period} días · vencidas a la fecha`;
  $$('[data-g-period] button').forEach(b => b.setAttribute('aria-pressed', Number(b.dataset.days) === GM.period));
  const attention = gAttention();
  gRenderAttention(attention);
  gRenderReading(attention);
}

async function gLoadReport(force = false) {
  if (GM.period <= DATA.periodDays * 2) return;
  if (!force && GM.report?.period === GM.period) return;
  const report = { period: GM.period, loading: true };
  GM.report = report;
  gRenderReading(gAttention());
  const end = new Date();
  const from = sumarDias(diaISO(end), 1 - report.period);
  try {
    const base = await API.snapshot(DATA.org.id, new Date(from + 'T00:00:00-03:00'), end);
    report.rows = base.interacciones;
  } catch {
    report.error = true;
  } finally {
    report.loading = false;
    if (GM.report === report && GM.period === report.period) gRenderReading(gAttention());
  }
}

function gRenderContact(client) {
  const member = memberById(client.memberId);
  const list = DATA.followups.filter(f => f.leadId === client.id);
  const pending = list.filter(f => !f.done).sort((a, b) => a.start - b.start);
  const done = list.filter(f => f.done).sort((a, b) => realizado(b) - realizado(a));
  const [next, ...other] = pending;
  const when = next && gWhen(next);
  const topics = f => f.topics.length ? `<ul>${f.topics.map(t => `<li>${esc(t)}</li>`).join('')}</ul>` : '';
  const data = (label, value) => `<div><dt>${label}</dt><dd>${esc(value || '—')}</dd></div>`;
  const modal = $('[data-g-panel]');
  modal.innerHTML = `<header class="g-p-head">
      <button type="button" class="g-icon" data-g-close aria-label="Cerrar detalle" autofocus>✕</button>
      <div class="g-p-id"><h2 id="gp-name">${esc(client.name)}</h2><span>${esc(client.company || 'Sin empresa')}</span></div>
      ${gChip(client)}
    </header>
    <div class="g-p-owner"><span class="g-ini" aria-hidden="true">${esc(member?.initials || '·')}</span><span>Responsable: <b>${esc(member?.name || 'Sin asignar')}</b></span></div>
    <section class="g-next ${when?.css || ''}"><div class="g-next-top"><h3 class="g-eyebrow">Próxima acción</h3>${when ? `<span class="g-next-when num">${esc(when.text)}</span>` : ''}</div>
      <b>${next ? esc(tipoDe(next.type).label + (next.next ? ' · ' + next.next : '')) : DATA.agendaAvailable ? 'Sin próxima acción programada' : 'Agenda no disponible'}</b>${next ? topics(next) : ''}
    </section>
    ${other.length ? `<section class="g-sec"><h3>Otras acciones programadas</h3><ul class="g-tl">${other.map(f => `<li><span>${esc(gWhen(f).text)}</span><b>${esc(tipoDe(f.type).label + (f.next ? ' · ' + f.next : ''))}</b></li>`).join('')}</ul></section>` : ''}
    <section class="g-sec"><h3>Historial</h3><ul class="g-tl">
      ${done.map(f => `<li><span>${esc(diaCorto(realizado(f)))} · ${hora(realizado(f))}</span><b>${esc(tipoDe(f.type).label)}${f.place ? ' · ' + esc(f.place) : ''}</b><p>${esc(f.summary || 'Sin notas')}</p>
        ${f.specs.length ? `<dl class="g-dl">${f.specs.map(pair => data(esc(pair.k), pair.v)).join('')}</dl>` : ''}${topics(f)}${f.next ? `<p>Próxima acción · ${esc(f.next)}</p>` : ''}</li>`).join('')}
      <li><span>${esc(fmtDate(client.date))}</span><b>Alta del cliente</b><p>Origen · ${esc(client.source || '—')}</p></li>
    </ul></section>
    <section class="g-sec"><h3>Datos</h3><dl class="g-dl">${data('Interés', client.interest)}${data('Teléfono', client.phone)}${data('Correo', client.email)}${data('Empresa', client.company)}</dl></section>`;
  if (!modal.open) modal.showModal();
  modal.scrollTop = 0;
}

function gRoute(active, path, id) {
  const modal = $('[data-g-panel]');
  const client = active && path === 'c' && leadById(id);
  if (client) {
    gRenderContact(client);
    return;
  }
  if (modal.open) modal.close();
  GM.fromList = false;
  if (active) gLoadReport();
}

function gCloseContact() {
  if (GM.fromList) {
    history.back();
  } else {
    history.replaceState(null, '', '#gerencia');
    route();
  }
}

$('[data-g-panel]').addEventListener('cancel', event => {
  event.preventDefault();
  gCloseContact();
});

$('[data-view="gerencia"]').addEventListener('change', event => {
  const field = event.target.dataset.gFilter;
  if (!field) return;
  if (field === 'vend') GM.vendor = event.target.value;
  else GM.status = event.target.value;
  GM.drill = null;
  renderGerencia();
  event.target.focus();
});

$('[data-g-panel]').addEventListener('click', event => {
  if (event.target.closest('[data-g-close]') || event.target === event.currentTarget &&
      event.clientX < event.currentTarget.getBoundingClientRect().left) gCloseContact();
});

$('[data-view="gerencia"]').addEventListener('click', event => {
  const trigger = event.target.closest('button, tr[data-g-open]');
  if (!trigger) return;
  const { days, gview, gOpen, gDrill, value, gRetry } = trigger.dataset;
  if (days) {
    GM.period = Number(days);
    GM.drill = null;
    renderGerencia();
    gLoadReport();
  } else if (gview) {
    GM.view = gview;
    gRenderAttention(gAttention());
    $(`[data-gview="${gview}"]`).focus();
  } else if (gOpen) {
    if (!leadById(gOpen)) return;
    trigger.closest('tr').querySelector('button').focus({ preventScroll: true });
    GM.fromList = true;
    location.hash = 'gerencia/c/' + encodeURIComponent(gOpen);
  } else if (gDrill) {
    GM.drill = { kind: gDrill, value };
    gRenderReading(gAttention());
    const heading = $('[data-g-drillbox] h3');
    heading.focus({ preventScroll: true });
    heading.scrollIntoView({ block: 'center' });
  } else if (trigger.hasAttribute('data-g-drill-close')) {
    const { kind, value } = GM.drill;
    GM.drill = null;
    gRenderReading(gAttention());
    $$('[data-g-drill]').find(b => b.dataset.gDrill === kind && b.dataset.value === value)?.focus();
  } else if (trigger.hasAttribute('data-g-clear')) {
    GM.vendor = GM.status = '';
    GM.drill = null;
    renderGerencia();
    $('[data-g-filter="vend"]').focus();
  } else if (gRetry === 'report') {
    gLoadReport(true);
  } else if (gRetry === 'agenda') {
    recargar(DATA.periodDays);
  }
});
