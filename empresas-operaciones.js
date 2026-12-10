const companyStateValues = {
    Nuevo:'new',
    Contactado:'contactado',
    Oportunidad:'oportunidad',
    Vendido:'vendido',
    'No interesado':'no interesado'
};

const pendingCompanyLeads = new Set();
const companyElement = id => document.getElementById(id);
const normalizeCompanySearch = value => String(value || '').normalize('NFD').replace(/\p{M}/gu,'').toLowerCase().trim();

function matchingCompanyContacts(searchId, predicate){
    const query = normalizeCompanySearch(companyElement(searchId).value);
    return leads.filter(contact=>predicate(contact) && normalizeCompanySearch([
        contact.name,contact.company,contact.email,contact.owner,contact.phone
    ].join(' ')).includes(query));
}

function filteredCompanyLeads(){
    const status = companyElement('companyLeadStatus').value;
    return matchingCompanyContacts('companyLeadSearch',contact=>contact.formLead && (!status || contact.status===status));
}

function filteredCompanyContacts(){
    const origin = companyElement('companyContactOrigin').value;
    return matchingCompanyContacts('companyContactSearch',contact=>!origin || (origin==='form')===contact.formLead);
}

function companyContactActions(contact){
    const number = String(contact.phone || '').trim().replace(/[^+\d]/g,'');
    const email = String(contact.email || '').trim();
    const call = /^\+?\d{5,15}$/.test(number) ? '<a href="tel:'+number+'">Llamar</a>' : '';
    const mail = /^[^@\s?#&]+@[^@\s?#&]+\.[^@\s?#&]+$/.test(email)
        ? '<a href="mailto:'+encodeURIComponent(email).replace('%40','@')+'">Email</a>' : '';
    return call || mail ? '<div class="company-contact-actions">'+call+mail+'</div>' : '—';
}

function renderLeads(){
    const filtered = filteredCompanyLeads();
    companyElement('leadTable').innerHTML = filtered.map(lead=>`
        <tr id="company-lead-${escapeHTML(lead.id)}" tabindex="-1">
            <td><strong>${escapeHTML(lead.name)}</strong>${lead.interest ? '<small class="company-lead-message">'+escapeHTML(lead.interest)+'</small>' : ''}</td>
            <td>${escapeHTML(lead.company)}</td>
            <td>${escapeHTML(lead.owner)}</td>
            <td>${escapeHTML(formatContactDate(lead.createdAt))}</td>
            <td><select class="company-lead-select" data-company-lead="${escapeHTML(lead.id)}" ${pendingCompanyLeads.has(lead.id)?'disabled':''} aria-label="Estado de ${escapeHTML(lead.name)}">
                ${companyStatuses.map(status=>`<option ${status===lead.status?'selected':''}>${status}</option>`).join('')}
            </select></td>
            <td>${companyContactActions(lead)}</td>
        </tr>`).join('') || '<tr><td colspan="6">No hay leads que coincidan con los filtros.</td></tr>';
    companyElement('companyLeadsExport').disabled = filtered.length===0;
}

function renderCompanyContacts(){
    const filtered = filteredCompanyContacts();
    companyElement('contactTotal').textContent = numberFormat.format(filtered.length)+(filtered.length===1?' contacto':' contactos');
    companyElement('companyContactTable').innerHTML = filtered.map(contact=>`
        <tr>
            <td><strong>${escapeHTML(contact.name)}</strong></td>
            <td>${escapeHTML(contact.company)}</td>
            <td>${escapeHTML(contact.owner)}</td>
            <td>${escapeHTML(contact.source)}</td>
            <td><span class="status ${statusClass(contact.status)}">${escapeHTML(contact.status)}</span></td>
            <td>${companyContactActions(contact)}</td>
        </tr>`).join('') || '<tr><td colspan="6">No hay contactos que coincidan con los filtros.</td></tr>';
    companyElement('companyContactsExport').disabled = filtered.length===0;
}

function updateCompanyNewLeads(){
    const newLeads = leads.filter(lead=>lead.formLead && lead.status==='Nuevo').length;
    const count = companyElement('companyNewLeads');
    count.textContent = numberFormat.format(newLeads);
    count.hidden = newLeads===0;
}

async function companyOperation(path, body){
    const {data,error} = await companyAuth.auth.getSession();
    if(error || !data.session) throw Error('Volvé a iniciar sesión para continuar.');
    companySession = data.session;
    const response = await fetch(SUPABASE_URL+'/rest/v1/'+path,{
        method:'POST',
        headers:{...companyHeaders(),'Content-Type':'application/json'},
        body:JSON.stringify(body)
    });
    if(!response.ok){
        const problem = await response.json().catch(()=>({}));
        throw Object.assign(Error('No pudimos guardar el cambio.'),{code:problem.code});
    }
    const result = await response.text();
    return result ? JSON.parse(result) : null;
}

async function changeCompanyLeadStatus(event){
    const select = event.target.closest('[data-company-lead]');
    if(!select || select.disabled) return;
    const lead = leads.find(item=>String(item.id)===select.dataset.companyLead && item.formLead);
    if(!lead || !Object.hasOwn(companyStateValues,select.value) || lead.status===select.value) return;

    const status = select.value;
    const message = companyElement('companyLeadMessage');
    pendingCompanyLeads.add(lead.id);
    select.disabled = true;
    message.textContent = 'Guardando…';
    try{
        const persisted = await companyOperation('rpc/presentar_estado_lead_empresa',{
            p_contacto:lead.id,p_estado:companyStateValues[status],p_estado_anterior:lead.rawStatus ?? null
        });
        if(persisted!==companyStateValues[status]) throw Error('El estado no se guardó.');
        lead.status = status;
        lead.rawStatus = persisted;
        pendingCompanyLeads.delete(lead.id);
        const contact = companyContacts.find(item=>item.id===lead.id);
        if(contact) contact.estado = persisted;
        updateCompanyNewLeads();
        renderLeads();
        renderCompanyContacts();
        if(activeMemberName) renderMemberContacts();
        if(dashboardPeriod) {
            const {selection,start,end} = dashboardPeriod;
            renderDashboardPeriod(selection,start,end);
        }
        message.textContent = 'Estado guardado.';
        companyElement('company-lead-'+lead.id)?.querySelector('select')?.focus();
    }catch(error){
        select.value = lead.status;
        message.textContent = error.code==='P0002'
            ? 'El registro cambió. Estamos actualizando los datos.'
            : 'No pudimos guardar el estado. Volvé a intentar.';
        if(error.code==='P0002') await loadCompanyData();
    }finally{
        pendingCompanyLeads.delete(lead.id);
        const currentSelect = companyElement('company-lead-'+lead.id)?.querySelector('select');
        if(currentSelect) currentSelect.disabled = false;
    }
}

function renderCompanyFunnel(data){
    const {opened,leadIds,opportunities,won} = data;
    const stages = [['Visitas a tarjetas',opened],['Leads',leadIds.size],['Oportunidades',opportunities],['Vendidos',won]];
    const max = Math.max(1,...stages.map(([,count])=>count));
    companyElement('companyFunnelPeriod').textContent = rangeFormat.formatRange(new Date(data.start),new Date(data.end));
    companyElement('companyFunnelStages').innerHTML = stages.map(([label,count])=>`
        <div class="summary-stage">
            <div class="summary-stage-label"><span>${label}</span><strong>${numberFormat.format(count)}</strong></div>
            <div class="summary-track" aria-hidden="true"><span style="width:${count/max*100}%"></span></div>
        </div>`).join('');
}

function downloadCompanyCSV(name,rows){
    const csv = '\ufeff'+rows.map(row=>row.map(csvCell).join(';')).join('\n');
    const url = URL.createObjectURL(new Blob([csv],{type:'text/csv;charset=utf-8;'}));
    const link = document.createElement('a');
    link.href = url;
    link.download = 'PresentAR-'+name+'.csv';
    link.click();
    setTimeout(()=>URL.revokeObjectURL(url),0);
}

function companyContactRows(contacts){
    return [
        ['Nombre','Empresa','Email','Teléfono','Responsable','Origen','Fecha','Estado','Mensaje'],
        ...contacts.map(item=>[item.name,item.company,item.email,item.phone,item.owner,item.source,formatContactDate(item.createdAt),item.status,item.interest])
    ];
}

function openCompanyReport(){
    companyElement('companyReportPeriod').textContent = companyElement('dashboardRange').textContent;
    companyElement('companyReportMessage').textContent = '';
    companyElement('companyReportDialog').showModal();
}

function submitCompanyReport(event){
    event.preventDefault();
    if(!dashboardPeriod) return;
    const fields = new FormData(event.currentTarget);
    const sections = fields.getAll('datos');
    const message = companyElement('companyReportMessage');
    if(!sections.length){
        message.textContent = 'Elegí al menos una sección.';
        return;
    }

    const data = dashboardPeriod;
    const period = rangeFormat.formatRange(new Date(data.start),new Date(data.end));
    const blocks = [];
    if(sections.includes('metrics')) blocks.push(['Indicadores y embudo',[
        ['Métrica','Valor'],['Visitas a tarjetas',data.opened],['Descargas de contacto',data.saved],
        ['Leads del formulario',data.leadIds.size],['Oportunidades',data.opportunities],['Vendidos',data.won],
        ...Object.entries(data.sources).map(([source,count])=>['Visitas por '+visitSourceLabels[source],count])
    ]]);
    if(sections.includes('team')) blocks.push(['Rendimiento del equipo',[
        ['Integrante','Visitas','Guardados','Leads'],
        ...team.map(member=>{
            const counts = data.members.get(String(member.cardId));
            return [member.name,counts?.visits || 0,counts?.saved || 0,counts?.leads || 0];
        })
    ]]);
    if(sections.includes('leads')) blocks.push(['Leads del período',companyContactRows(leads.filter(item=>data.leadIds.has(item.id)))]);

    companyElement('companyReportDialog').close();
    if(fields.get('formato')==='csv'){
        downloadCompanyCSV('Reporte',[['Empresa',companyOrganization.nombre],['Período',period],...blocks.flatMap(([label,rows])=>[[],[label],...rows])]);
        return;
    }
    companyElement('companyPrintReport').innerHTML = '<h1>'+escapeHTML(companyOrganization.nombre)
        +'</h1><p>'+escapeHTML(period)+'</p>'
        +blocks.map(([title,[header,...rows]])=>'<h2>'+escapeHTML(title)+'</h2><table><thead><tr>'
        +header.map(cell=>'<th scope="col">'+escapeHTML(cell)+'</th>').join('')
        +'</tr></thead><tbody>'+rows.map(row=>'<tr>'+row.map(cell=>'<td>'+escapeHTML(cell)+'</td>').join('')+'</tr>').join('')
        +'</tbody></table>').join('');
    try { window.print(); }
    finally { companyElement('companyPrintReport').replaceChildren(); }
}

async function loadCompanyInvites(){
    const list = companyElement('companyInviteList');
    try{
        const rows = await readCompanyRows('empresa_solicitudes_alta',
            'organizacion_id=eq.'+encodeURIComponent(companyOrganization.id)+'&select=id,nombre,email,estado&order=created_at.desc,id.desc',companyHeaders());
        list.innerHTML = rows.length ? '<ul class="company-invite-list">'+rows.map(row=>`<li><div>
            <strong>${escapeHTML(row.nombre)}</strong><br><small>${escapeHTML(row.email)}</small></div>
            <span>${row.estado==='gestionada'?'Gestionada':'Pendiente'}</span></li>`).join('')+'</ul>'
            : '<p>Todavía no hay solicitudes.</p>';
    }catch{
        list.textContent = 'No pudimos cargar las solicitudes.';
    }
}

async function submitCompanyInvite(event){
    event.preventDefault();
    const form = event.currentTarget;
    const submit = event.submitter;
    const fields = new FormData(form);
    const message = companyElement('companyInviteMessage');
    submit.disabled = true;
    message.textContent = 'Enviando solicitud…';
    try{
        await companyOperation('empresa_solicitudes_alta',{
            organizacion_id:companyOrganization.id,
            nombre:fields.get('nombre').trim(),
            email:fields.get('email').trim().toLowerCase(),
            cargo:fields.get('cargo').trim()
        });
        form.reset();
        message.textContent = 'Solicitud registrada. Podés ver el estado en Plan.';
        await loadCompanyInvites();
    }catch(error){
        message.textContent = error.code==='23505'
            ? 'Ya hay una solicitud pendiente para ese email.'
            : 'No pudimos registrar la solicitud. Revisá los datos y volvé a intentar.';
    }finally{
        submit.disabled = false;
    }
}

async function loadCompanyInterests(){
    const buttons = [...document.querySelectorAll('[data-company-interest]')];
    try{
        const actor = encodeURIComponent(companySession.user.id);
        const rows = await readCompanyRows('empresa_interes_funciones',
            'usuario_id=eq.'+actor+'&select=funcion&order=funcion',companyHeaders());
        for(const button of buttons){
            const registered = rows.some(row=>row.funcion===button.dataset.companyInterest);
            button.textContent = registered?'Interés registrado':'Me interesa';
            button.disabled = registered;
        }
    }catch{
        companyElement('companyInterestMessage').textContent = 'No pudimos cargar tus preferencias. Volvé a intentar desde Resumen.';
    }
}

async function registerCompanyInterest(event){
    const button = event.currentTarget;
    button.disabled = true;
    const message = companyElement('companyInterestMessage');
    try{
        await companyOperation('empresa_interes_funciones',{funcion:button.dataset.companyInterest});
        button.textContent = 'Interés registrado';
        message.textContent = 'Guardamos tu interés.';
    }catch(error){
        if(error.code==='23505'){
            button.textContent = 'Interés registrado';
            message.textContent = 'Tu interés ya estaba registrado.';
        }else{
            button.disabled = false;
            message.textContent = 'No pudimos guardar tu interés. Volvé a intentar.';
        }
    }
}

function enableCompanyOperations(){
    for(const id of ['openCompanyInvite','openPlanInvite']) companyElement(id).disabled = false;
}

function initializeCompanyControls(){
    for(const status of companyStatuses) companyElement('companyLeadStatus').add(new Option(status,status));
    companyElement('leadTable').addEventListener('change',changeCompanyLeadStatus);
    companyElement('companyLeadSearch').addEventListener('input',renderLeads);
    companyElement('companyLeadStatus').addEventListener('change',renderLeads);
    companyElement('companyContactSearch').addEventListener('input',renderCompanyContacts);
    companyElement('companyContactOrigin').addEventListener('change',renderCompanyContacts);

    companyElement('companyLeadsExport').onclick = ()=>downloadCompanyCSV('Leads',companyContactRows(filteredCompanyLeads()));
    companyElement('companyContactsExport').onclick = ()=>downloadCompanyCSV('Contactos',companyContactRows(filteredCompanyContacts()));
    companyElement('companyReportForm').addEventListener('submit',submitCompanyReport);
    companyElement('companyInviteForm').addEventListener('submit',submitCompanyInvite);

    for(const [id,page] of [['openCompanyPlan','plan'],['openPlanTeam','equipo'],['changeCompanyFunnelPeriod','dashboard']]){
        companyElement(id).onclick = ()=>document.querySelector('[data-page="'+page+'"]').click();
    }
    for(const id of ['openCompanyInvite','openPlanInvite']){
        companyElement(id).onclick = ()=>{
            companyElement('companyInviteMessage').textContent = '';
            companyElement('companyInviteDialog').showModal();
        };
    }
    for(const button of document.querySelectorAll('[data-close-company-dialog]')) button.onclick = ()=>button.closest('dialog').close();
    for(const button of document.querySelectorAll('[data-company-interest]')) button.onclick = registerCompanyInterest;
}
