import webPush from 'npm:web-push@3.6.7';
import {validPushSubscription,reminderPayload,PUSH_ORIGIN} from '../_shared/presentar-push.ts';
const base=Deno.env.get('SUPABASE_URL')!,secret=Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
async function db(path:string,method='GET',body?:unknown){const r=await fetch(base+'/rest/v1/'+path,{method,headers:{apikey:secret,Authorization:'Bearer '+secret,'Content-Type':'application/json',Prefer:'return=representation'},body:body===undefined?undefined:JSON.stringify(body)});if(!r.ok)throw Error('Database request failed');return await r.json().catch(()=>null)}
const reply=(data:unknown,status=200)=>new Response(JSON.stringify(data),{status,headers:{'Content-Type':'application/json','Cache-Control':'no-store'}});
function equal(a:string,b:string){if(!a||a.length!==b.length)return false;let difference=0;for(let i=0;i<a.length;i++)difference|=a.charCodeAt(i)^b.charCodeAt(i);return difference===0}
async function nameForCallReminder(job:any){
 if(job.type!=='call'||job.subscription.keys.showContactNameOnCalls!==true)return '';
 try{
  const [device]=await db('presentar_push_subscriptions?id=eq.'+encodeURIComponent(job.subscriptionId)+
   '&endpoint=eq.'+encodeURIComponent(job.subscription.endpoint)+'&enabled=eq.true&select=tarjeta_id,keys&limit=1');
  if(!device||device.keys?.showContactNameOnCalls!==true)return '';
  const [contact]=await db('contactos?id=eq.'+encodeURIComponent(job.contactId)+
   '&tarjeta_id=eq.'+encodeURIComponent(device.tarjeta_id)+'&select=nombre&limit=1');
  return typeof contact?.nombre==='string'?contact.nombre:'';
 }catch{return ''}
}
Deno.serve(async req=>{
 if(req.method!=='POST')return reply({error:'Method not allowed'},405);
 const credential=req.headers.get('x-presentar-cron')||'';if(!/^[A-Za-z0-9_-]{43}$/.test(credential))return reply({error:'Unauthorized'},401);
 try{
  const config=(await db('presentar_push_config?id=eq.1&select=*'))[0];if(!config||!equal(credential,config.cron_secret))return reply({error:'Unauthorized'},401);
  const jobs=await db('rpc/presentar_push_claim','POST',{p_limit:20});const counts={accepted:0,failed:0,cancelled:0};
  async function process(job:any){
   const jobFilter='id=eq.'+encodeURIComponent(job.id)+'&lease_token=eq.'+encodeURIComponent(job.leaseToken)+'&state=eq.sending';
   const valid=await db('rpc/presentar_push_validate','POST',{p_id:job.id,p_lease:job.leaseToken});
   if(!valid||!validPushSubscription(job.subscription)){await db('presentar_push_deliveries?'+jobFilter,'PATCH',{state:'cancelled',lease_until:null,lease_token:null});counts.cancelled++;return}
   let code=0;
   try{
    const contactName=await nameForCallReminder(job);
    const now=Date.now();
    const lifetime=job.type==='card_contact'?900000:300000;
    const ttl=Math.max(0,Math.min(86400,Math.floor((Date.parse(job.at)+lifetime-now)/1000)));
    const result=await webPush.sendNotification(job.subscription,JSON.stringify(reminderPayload(job,now,contactName)),{TTL:ttl,urgency:'normal',timeout:8000,vapidDetails:{subject:PUSH_ORIGIN,publicKey:config.public_key,privateKey:config.private_key}});
    code=result.statusCode;await db('presentar_push_deliveries?'+jobFilter,'PATCH',{state:'sent',sent_at:new Date().toISOString(),last_status:code,lease_until:null,lease_token:null});counts.accepted++;
   }catch(error:any){
    code=Number(error?.statusCode)||0;const gone=[404,410].includes(code),permanent=gone||[400,401,403,413].includes(code);
    if(gone)await db('presentar_push_subscriptions?id=eq.'+encodeURIComponent(job.subscriptionId),'PATCH',{enabled:false,updated_at:new Date().toISOString()});
    await db('presentar_push_deliveries?'+jobFilter,'PATCH',{state:permanent?'failed':'pending',last_status:code,lease_token:null,lease_until:new Date(Date.now()+60000).toISOString()});counts.failed++;
   }
  }
  for(let i=0;i<jobs.length;i+=4)await Promise.all(jobs.slice(i,i+4).map(process));
  return reply(counts);
 }catch{return reply({error:'Could not process reminders'},500)}
});
