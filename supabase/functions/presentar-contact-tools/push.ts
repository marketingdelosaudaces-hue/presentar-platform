import webPush from 'npm:web-push@3.6.7';
import {validPushSubscription,PUSH_ORIGIN} from '../_shared/presentar-push.ts';
type Db=(path:string,method?:string,body?:unknown,prefer?:string)=>Promise<any>;
function subscriptionFilter(actor:string,card:string,endpoint:string){
 return 'usuario_id=eq.'+encodeURIComponent(actor)+'&tarjeta_id=eq.'+encodeURIComponent(card)+'&endpoint=eq.'+encodeURIComponent(endpoint);
}
export async function pushConfig(db:Db){
 let row=(await db('presentar_push_config?id=eq.1&select=*'))[0];if(row)return row;
 const pair=await crypto.subtle.generateKey({name:'ECDSA',namedCurve:'P-256'},true,['sign','verify']);
 const point=new Uint8Array(await crypto.subtle.exportKey('raw',pair.publicKey)),jwk=await crypto.subtle.exportKey('jwk',pair.privateKey);
 const b64=(bytes:Uint8Array)=>btoa(String.fromCharCode(...bytes)).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
 await db('presentar_push_config?on_conflict=id','POST',{id:1,public_key:b64(point),private_key:jwk.d,cron_secret:b64(crypto.getRandomValues(new Uint8Array(32)))},'resolution=ignore-duplicates,return=minimal');
 row=(await db('presentar_push_config?id=eq.1&select=*'))[0];return row;
}
async function ownsCard(db:Db,actor:string,card:string){
 const [row]=await db('tarjetas?id=eq.'+encodeURIComponent(card)+'&usuario_id=eq.'+encodeURIComponent(actor)+'&select=id&limit=1');
 return !!row;
}
export async function handlePushAction(b:any,actor:string,card:string,db:Db,fail:(message:string,status?:number)=>never){
 const endpoint=typeof b.endpoint==='string'?b.endpoint:'';
 if(b.action==='push_status'){
  const config=await pushConfig(db);let row=null;
  if(endpoint&&endpoint.length<=2048)row=(await db('presentar_push_subscriptions?'+subscriptionFilter(actor,card,endpoint)+'&select=enabled,lead_minutes,keys&limit=1'))[0];
  return {publicKey:config.public_key,enabled:row?.enabled||false,leadMinutes:row?.lead_minutes??15,showContactNameOnCalls:row?.keys?.showContactNameOnCalls===true,
   canNotifyNewContacts:await ownsCard(db,actor,card),notifyNewContacts:row?.keys?.notifyNewContacts===true};
 }
 if(b.action==='push_subscribe'){
  if(b.origin!==PUSH_ORIGIN)fail('Activá los avisos desde app.presentarstudio.com.');
  if(!validPushSubscription(b.subscription))fail('No se pudo validar este dispositivo. Volvé a activar los avisos.');
  const lead=b.leadMinutes??15;if(![0,5,15,30,60,1440].includes(lead))fail('Elegí una anticipación válida.');
  if(b.showContactNameOnCalls!==undefined&&typeof b.showContactNameOnCalls!=='boolean')fail('Revisá la preferencia de avisos de llamada.');
  if(b.notifyNewContacts!==undefined&&typeof b.notifyNewContacts!=='boolean')fail('Revisá la preferencia de nuevos contactos.');
  const deviceEndpoint=b.subscription.endpoint;
  const canNotifyNewContacts=await ownsCard(db,actor,card);
  let previous;
  if(b.showContactNameOnCalls===undefined||b.notifyNewContacts===undefined){
   [previous]=await db('presentar_push_subscriptions?'+subscriptionFilter(actor,card,deviceEndpoint)+'&select=keys&limit=1');
  }
  const showContactNameOnCalls=(b.showContactNameOnCalls ?? previous?.keys?.showContactNameOnCalls)===true;
  const notifyNewContacts=canNotifyNewContacts&&(b.notifyNewContacts ?? previous?.keys?.notifyNewContacts)===true;
  await pushConfig(db);
  const registration=await db('rpc/presentar_push_register','POST',{
   p_actor:actor,p_card:card,p_endpoint:deviceEndpoint,p_lead:lead,
   p_keys:{p256dh:b.subscription.keys.p256dh,auth:b.subscription.keys.auth,showContactNameOnCalls,notifyNewContacts},
  });
  return {...registration,showContactNameOnCalls,canNotifyNewContacts,notifyNewContacts};
 }
 if(!endpoint||endpoint.length>2048)fail('No encontramos este dispositivo.');
 const filter=subscriptionFilter(actor,card,endpoint);
 if(b.action==='push_disable'){
  await db('presentar_push_subscriptions?'+filter,'PATCH',{enabled:false,updated_at:new Date().toISOString()});return {enabled:false};
 }
 if(b.action==='push_test'){
  const now=new Date(),threshold=new Date(now.getTime()-60000).toISOString();
  const rows=await db('presentar_push_subscriptions?'+filter+'&enabled=eq.true&or=(last_test_at.is.null,last_test_at.lt.'+threshold+')','PATCH',{last_test_at:now.toISOString()});
  const sub=rows[0];if(!sub)fail('Activá los avisos o esperá un minuto antes de otra prueba.',429);
  const config=await pushConfig(db);
  try{
   await webPush.sendNotification({endpoint:sub.endpoint,keys:sub.keys},JSON.stringify({title:'PresentAR · Avisos activados',body:'Este dispositivo ya puede recibir recordatorios de tus próximas acciones.',url:PUSH_ORIGIN+'/app.html?section=agenda',tag:'presentar-push-test'}),{TTL:60,urgency:'normal',timeout:8000,vapidDetails:{subject:PUSH_ORIGIN,publicKey:config.public_key,privateKey:config.private_key}});
  }catch(error:any){if([404,410].includes(error?.statusCode))await db('presentar_push_subscriptions?'+filter,'PATCH',{enabled:false,updated_at:now.toISOString()});fail('No se pudo enviar la prueba. Revisá el permiso y volvé a activar los avisos.',502)}
  return {accepted:true};
 }
 fail('Opción de recordatorios no disponible.');
}
