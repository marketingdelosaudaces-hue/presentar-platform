const client=window.supabase.createClient(SUPABASE_URL,SUPABASE_KEY);
const $=id=>document.getElementById(id);
const esc=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
let state={empresas:[],usuarios:[],tarjetas:[],miembros:[]},ownId='';
function message(text){$('message').textContent=text}
async function api(accion,datos={}){const {data,error}=await client.auth.getSession();if(error||!data.session){location.replace('login.html');throw Error('Iniciá sesión nuevamente')}ownId=data.session.user.id;const response=await fetch(SUPABASE_URL+'/functions/v1/presentar-admin',{method:'POST',headers:{apikey:SUPABASE_KEY,Authorization:'Bearer '+data.session.access_token,'Content-Type':'application/json'},body:JSON.stringify({accion,datos})});const result=await response.json();if(!response.ok)throw Error(result.error||result.message||'No se pudo completar la operación');return result.data}
function options(items,label){return '<option value="">Seleccioná…</option>'+items.map(x=>`<option value="${esc(x.id)}">${esc(label(x))}</option>`).join('')}
function cardsForUser(){const previous=$('card').value;$('card').innerHTML='<option value="">Sin tarjeta asignada</option>'+state.tarjetas.filter(x=>x.usuario_id===$('user').value).map(x=>`<option value="${esc(x.id)}">${esc(x.nombre||x.slug)}</option>`).join('');if([...$('card').options].some(x=>x.value===previous))$('card').value=previous}
function renderCards(){const term=$('search').value.toLowerCase();$('cards').innerHTML=state.tarjetas.filter(t=>(t.nombre+' '+t.slug).toLowerCase().includes(term)).map(t=>{const m=state.miembros.find(m=>m.tarjeta_id===t.id),o=state.empresas.find(o=>o.id===m?.organizacion_id);return `<tr data-card="${esc(t.id)}"><td>${esc(t.nombre||'Sin nombre')}<small><a target="_blank" rel="noopener" href="tarjeta.html?slug=${encodeURIComponent(t.slug||'')}">Ver tarjeta ↗</a></small></td><td>${esc(o?.nombre||'Individual')}</td><td>${esc(t.contactos)}</td><td><select class="active" aria-label="Publicación de ${esc(t.nombre)}"><option value="true" ${t.activa?'selected':''}>Publicada</option><option value="false" ${!t.activa?'selected':''}>Pausada</option></select></td><td><select class="plan" aria-label="Plan de ${esc(t.nombre)}">${['basic','pro','business','corporate'].map(p=>`<option ${p===t.plan?'selected':''}>${p}</option>`).join('')}</select></td><td><button data-action="card">Guardar</button></td></tr>`}).join('')||'<tr><td colspan="6">No hay tarjetas para mostrar.</td></tr>'}
function canDeleteUser(user){
  return user.id!==ownId
    && ['cliente_basic','cliente_pro'].includes(user.rol)
    && !state.miembros.some(member=>member.usuario_id===user.id);
}
function userActions(user){
  if(user.id===ownId)return 'Tu cuenta';
  const access=user.activo?'Suspender':'Activar';
  const deletion=canDeleteUser(user)?`<button type="button" class="delete-user" data-delete-user="${esc(user.id)}">Eliminar</button>`:'';
  return `<button type="button" class="secondary" data-user="${esc(user.id)}">${access}</button>${deletion}`;
}
function render(){const org=$('organization').value,user=$('user').value;$('organization').innerHTML=options(state.empresas,x=>x.nombre);$('user').innerHTML=options(state.usuarios.filter(u=>u.id!==ownId),x=>x.nombre+' · '+x.email);$('organization').value=org;$('user').value=user;cardsForUser();$('metrics').innerHTML=[['Empresas',state.empresas.length],['Usuarios',state.usuarios.length],['Tarjetas',state.tarjetas.length],['Publicadas',state.tarjetas.filter(x=>x.activa).length]].map(([l,n])=>`<div><strong>${n}</strong>${l}</div>`).join('');$('members').innerHTML=state.miembros.map(m=>`<tr><td>${esc(state.empresas.find(o=>o.id===m.organizacion_id)?.nombre)}</td><td>${esc(m.nombre)}<small>${esc(m.email)}</small></td><td>${m.rol==='empresa_gerencia'?'Gerencia':'Colaborador'}</td><td>${esc(m.estado)}</td></tr>`).join('')||'<tr><td colspan="4">Todavía no hay integrantes asignados.</td></tr>';$('users').innerHTML=state.usuarios.map(u=>`<tr><td>${esc(u.nombre)}<small>${esc(u.email)}</small></td><td>${esc(u.rol)}</td><td><span class="badge ${u.activo?'':'off'}">${u.activo?'Activo':'Suspendido'}</span></td><td>${userActions(u)}</td></tr>`).join('');renderCards()}
async function loadCompanyRequests(){
  const list=$('companyRequests');
  const status=$('companyRequestsStatus');
  const {data,error}=await client.from('empresa_solicitudes_alta')
    .select('id,organizacion_id,nombre,email,cargo')
    .eq('estado','pendiente').order('created_at',{ascending:true});
  if(error){
    list.replaceChildren();
    status.textContent='No pudimos consultar las solicitudes.';
    return;
  }
  const organizations=new Map(state.empresas.map(org=>[org.id,org.nombre]));
  list.innerHTML=data.map(request=>`<tr>
    <td>${esc(organizations.get(request.organizacion_id) || 'Empresa')}</td>
    <td><strong>${esc(request.nombre)}</strong><small>${esc(request.email)}</small></td>
    <td>${esc(request.cargo || '—')}</td>
    <td><button type="button" class="secondary" data-company-request="${esc(request.id)}">Marcar gestionada</button></td>
  </tr>`).join('');
  status.textContent=data.length?'Gestioná el alta con los formularios de administración.':'No hay solicitudes pendientes.';
}

$('companyRequests').onclick=async event=>{
  const button=event.target.closest('[data-company-request]');
  if(!button || button.disabled)return;
  button.disabled=true;
  try{
    const {data,error}=await client.from('empresa_solicitudes_alta')
      .update({estado:'gestionada'}).eq('id',button.dataset.companyRequest).eq('estado','pendiente').select('id').maybeSingle();
    if(error || !data)throw Error('No pudimos actualizar la solicitud.');
    await loadCompanyRequests();
  }catch(error){
    $('companyRequestsStatus').textContent=error.message;
    button.disabled=false;
  }
};

async function load(){
  state=await api('listar');
  render();
  $('content').classList.remove('hidden');
  await loadCompanyRequests();
}
async function perform(button,action){button.disabled=true;message('Guardando…');try{await action();await load();message('Cambios guardados.')}catch(e){message(e.message)}finally{button.disabled=false}}
$('companyForm').onsubmit=e=>{e.preventDefault();perform(e.submitter,async()=>{await api('empresa',{nombre:$('companyName').value.trim()});$('companyForm').reset()})};
$('userForm').onsubmit=e=>{e.preventDefault();perform(e.submitter,async()=>{await api('crear_usuario',{nombre:$('name').value.trim(),email:$('email').value.trim(),password:$('password').value,plan:$('userPlan').value});$('userForm').reset()})};
$('memberForm').onsubmit=e=>{e.preventDefault();perform(e.submitter,()=>api('miembro',{organizacion_id:$('organization').value,usuario_id:$('user').value,tarjeta_id:$('card').value,rol:$('role').value,area:$('area').value.trim()}))};
$('user').onchange=()=>{cardsForUser();const member=state.miembros.find(m=>m.usuario_id===$('user').value);if(member){$('organization').value=member.organizacion_id;$('role').value=member.rol;$('card').value=member.tarjeta_id||'';$('area').value=member.area||''}else{$('area').value='';$('card').value=''}};$('search').oninput=renderCards;$('refresh').onclick=e=>perform(e.target,async()=>{});
$('cards').onclick=e=>{const b=e.target.closest('[data-action="card"]');if(!b)return;const row=b.closest('tr');perform(b,()=>api('tarjeta',{id:row.dataset.card,activa:row.querySelector('.active').value==='true',plan:row.querySelector('.plan').value}))};
$('users').onclick=event=>{
  const button=event.target.closest('[data-user],[data-delete-user]');
  if(!button)return;
  const user=state.usuarios.find(item=>item.id===(button.dataset.deleteUser||button.dataset.user));
  if(!user)return;

  if(button.dataset.deleteUser){
    if(!canDeleteUser(user))return;
    const confirmation=prompt(`Vas a eliminar la cuenta de ${user.nombre} (${user.email}), sus tarjetas, contactos e historial asociado. Escribí ELIMINAR para confirmar.`);
    if(confirmation===null)return;
    if(confirmation!=='ELIMINAR'){
      message('Escribí ELIMINAR para confirmar la eliminación.');
      return;
    }
    perform(button,()=>api('eliminar_usuario',{id:user.id,confirmacion:confirmation}));
    return;
  }

  if(confirm(`¿${user.activo?'Suspender':'Activar'} el acceso de ${user.nombre}?`)){
    perform(button,()=>api('usuario',{id:user.id,activo:!user.activo}));
  }
};
$('logout').onclick=async()=>{await client.auth.signOut();localStorage.removeItem('presentar_user');location.replace('login.html')};
load().then(()=>message('')).catch(e=>{message(e.message);$('content').classList.add('hidden')});
