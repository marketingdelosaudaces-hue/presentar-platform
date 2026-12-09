export const PUSH_ORIGIN='https://app.presentarstudio.com';
export function validPushSubscription(value:any){
 try{
  const u=new URL(value?.endpoint);
  const host=u.hostname;
  const allowed=host==='fcm.googleapis.com'||host==='updates.push.services.mozilla.com'||host==='web.push.apple.com'||/^[a-z0-9-]+\.notify\.windows\.com$/.test(host);
  if(u.protocol!=='https:'||u.port||u.username||u.password||u.hash||!allowed||u.href.length>2048)return false;
  const decode=(s:any)=>{if(typeof s!=='string'||!/^[A-Za-z0-9_-]+={0,2}$/.test(s))return null;return Uint8Array.from(atob(s.replace(/-/g,'+').replace(/_/g,'/')),c=>c.charCodeAt(0))};
  if(typeof value.keys?.p256dh!=='string'||value.keys.p256dh.length>90||typeof value.keys?.auth!=='string'||value.keys.auth.length>25)return false;const point=decode(value.keys.p256dh),auth=decode(value.keys.auth);
  return point?.length===65&&point[0]===4&&auth?.length===16;
 }catch{return false}
}
export function reminderPayload(job:any,now=Date.now(),contactName=''){
 if(job.type==='card_contact'){
  const url=new URL('/app.html',PUSH_ORIGIN);
  url.searchParams.set('section','contacts');url.searchParams.set('contacto',job.contactId);url.searchParams.set('slug',job.slug);
  return {title:'PresentAR · Nuevo contacto',body:'Alguien completó el formulario de tu tarjeta. Tocá para ver la ficha.',url:url.href,tag:'presentar-contact-'+job.id};
 }
 const labels:Record<string,string>={call:'Llamar',whatsapp:'Enviar WhatsApp',email:'Enviar email',visit:'Visitar',meeting:'Reunión',other:'Próxima acción'};
 const minutes=Math.ceil((Date.parse(job.at)-now)/60000),when=minutes>60?'En '+Math.ceil(minutes/60)+' horas':minutes>1?'En '+minutes+' minutos':minutes===1?'En un minuto':'Ahora';
 const safeName=job.type==='call'?Array.from(contactName.replace(/[\p{Cc}\p{Bidi_Control}]/gu,' ').replace(/\s+/g,' ').trim()).slice(0,90).join(''):'';
 const action=safeName?'Llamar a '+safeName:(labels[job.type]||'Próxima acción');
 const url=new URL('/app.html',PUSH_ORIGIN);url.searchParams.set('section','agenda');url.searchParams.set('contacto',job.contactId);url.searchParams.set('slug',job.slug);
 return {title:'PresentAR · Recordatorio',body:action+' · '+when+'. Abrí tu agenda para ver el contacto.',url:url.href,tag:'presentar-reminder-'+job.id};
}
