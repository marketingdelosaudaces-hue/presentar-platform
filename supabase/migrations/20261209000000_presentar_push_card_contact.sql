alter table public.presentar_push_subscriptions
  add column notify_new_contacts boolean not null default false;

create or replace function public.presentar_push_eligible(p_subscription uuid,p_contact uuid,p_at timestamptz,p_type text,p_now timestamptz)
returns boolean language sql security invoker set search_path='' as $$
 select case when p_type='card_contact' then exists(
  select 1 from public.presentar_push_subscriptions s
  join public.usuarios u on u.id=s.usuario_id and u.activo
  join public.tarjetas t on t.id=s.tarjeta_id and t.usuario_id=s.usuario_id
  join public.contactos c on c.id=p_contact and c.tarjeta_id=t.id and c.origen='Formulario de tarjeta'
  left join public.presentar_app_contact_settings m on m.contacto_id=c.id
  where s.id=p_subscription and s.enabled and s.notify_new_contacts
   and t.activa is distinct from false and lower(t.plan) in ('pro','business','corporate')
   and m.archived_at is null and not coalesce(m.do_not_contact,false)
   and p_at<=p_now and p_at+interval '15 minutes'>p_now
 ) else exists(
  select 1 from public.presentar_push_subscriptions s
  join public.usuarios u on u.id=s.usuario_id and u.activo=true
  join public.tarjetas t on t.id=s.tarjeta_id and t.activa is distinct from false and lower(t.plan) in ('pro','business','corporate')
  join public.contactos c on c.id=p_contact and c.tarjeta_id=t.id
  join public.presentar_app_agenda a on a.contacto_id=c.id and a.tarjeta_id=t.id
  left join public.presentar_app_contact_settings m on m.contacto_id=c.id
  where s.id=p_subscription and s.enabled
   and (t.usuario_id=s.usuario_id or exists(select 1 from public.organizacion_miembros om where om.usuario_id=s.usuario_id and om.tarjeta_id=t.id and om.estado='activo'))
   and m.archived_at is null and not coalesce(m.do_not_contact,false)
   and a.next_action->>'type'=p_type and (a.next_action->>'at')::timestamptz=p_at
   and p_at-make_interval(mins=>s.lead_minutes)<=p_now and p_at+interval '5 minutes'>p_now
 ) end;
$$;

create or replace function public.presentar_push_register(p_actor uuid,p_card uuid,p_endpoint text,p_keys jsonb,p_lead integer)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare result public.presentar_push_subscriptions%rowtype;
begin
 perform 1 from public.usuarios where id=p_actor and activo=true for update;
 if not found or not exists(select 1 from public.tarjetas t where t.id=p_card and t.activa is distinct from false and lower(t.plan) in ('pro','business','corporate')
  and (t.usuario_id=p_actor or exists(select 1 from public.organizacion_miembros om where om.usuario_id=p_actor and om.tarjeta_id=t.id and om.estado='activo')))
 then raise sqlstate 'PT403' using message='No tenés acceso a esta tarjeta.'; end if;
 if p_lead not in (0,5,15,30,60,1440) then raise sqlstate 'PT400' using message='Elegí una anticipación válida.'; end if;
 if (select count(*) from public.presentar_push_subscriptions where usuario_id=p_actor and endpoint<>p_endpoint and enabled)>=5
 then raise sqlstate 'PT409' using message='Ya activaste cinco dispositivos. Desactivá uno antes de agregar otro.'; end if;
 delete from public.presentar_push_subscriptions where usuario_id=p_actor and not enabled and updated_at<now()-interval '30 days';
 insert into public.presentar_push_subscriptions(usuario_id,tarjeta_id,endpoint,keys,lead_minutes,enabled,updated_at)
 values(p_actor,p_card,p_endpoint,p_keys,p_lead,true,clock_timestamp())
 on conflict(endpoint) do update set usuario_id=excluded.usuario_id,tarjeta_id=excluded.tarjeta_id,keys=excluded.keys,
  lead_minutes=excluded.lead_minutes,enabled=true,updated_at=excluded.updated_at,
  notify_new_contacts=(presentar_push_subscriptions.usuario_id=excluded.usuario_id
   and presentar_push_subscriptions.tarjeta_id=excluded.tarjeta_id
   and presentar_push_subscriptions.notify_new_contacts)
 returning * into result;
 return jsonb_build_object('enabled',true,'leadMinutes',result.lead_minutes);
end;
$$;

-- The original registration remains callable by clients with the prior app version.
create function public.presentar_push_register(
 p_actor uuid, p_card uuid, p_endpoint text, p_keys jsonb, p_lead integer, p_notify_new_contacts boolean
)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare
 registration jsonb;
begin
 registration := public.presentar_push_register(p_actor,p_card,p_endpoint,p_keys,p_lead);
 update public.presentar_push_subscriptions
 set notify_new_contacts=coalesce(p_notify_new_contacts,false)
 where usuario_id=p_actor and tarjeta_id=p_card and endpoint=p_endpoint;
 return registration || jsonb_build_object('notifyNewContacts',coalesce(p_notify_new_contacts,false));
end;
$$;

revoke all on function public.presentar_push_register(uuid,uuid,text,jsonb,integer,boolean) from public,anon,authenticated;
grant execute on function public.presentar_push_register(uuid,uuid,text,jsonb,integer,boolean) to service_role;

-- A public submission can only create a new contact for an eligible card.
-- The submission ID makes retries idempotent without returning private data.
create function public.presentar_submit_card_contact(
 p_tarjeta_id uuid, p_contacto_id uuid, p_nombre text, p_empresa text, p_email text, p_celular text
)
returns void language plpgsql security definer set search_path='' as $$
declare
 inserted_contact uuid;
begin
 if p_contacto_id is null or coalesce(char_length(btrim(p_nombre)),0) not between 1 and 180
  or coalesce(char_length(btrim(p_email)),0) not between 3 and 254
  or btrim(p_email) !~ '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$'
  or char_length(coalesce(p_empresa,''))>180 or char_length(coalesce(p_celular,''))>40
 then
  raise sqlstate 'PT400' using message='Revisá el nombre y el email.';
 end if;

 insert into public.contactos(id,tarjeta_id,nombre,empresa,email,celular,estado,origen)
 select p_contacto_id,t.id,btrim(p_nombre),btrim(coalesce(p_empresa,'')),lower(btrim(p_email)),
  btrim(coalesce(p_celular,'')),'new','Formulario de tarjeta'
 from public.tarjetas t
 where t.id=p_tarjeta_id and t.activa is distinct from false and lower(t.plan) in ('pro','business','corporate')
 on conflict(id) do nothing
 returning id into inserted_contact;

 if inserted_contact is null then
  -- A successful retry returns the same response and never enqueues another notice.
  if exists(select 1 from public.contactos
   where id=p_contacto_id and tarjeta_id=p_tarjeta_id and origen='Formulario de tarjeta')
  then return; end if;
  raise sqlstate 'PT404' using message='El formulario no está disponible.';
 end if;

 insert into public.presentar_push_deliveries(subscription_id,contacto_id,action_at,action_type)
 select s.id,inserted_contact,now(),'card_contact'
 from public.presentar_push_subscriptions s
 join public.tarjetas t on t.id=s.tarjeta_id and t.usuario_id=s.usuario_id
 join public.usuarios u on u.id=s.usuario_id and u.activo
 where s.tarjeta_id=p_tarjeta_id and s.enabled and s.notify_new_contacts;
end;
$$;

revoke all on function public.presentar_submit_card_contact(uuid,uuid,text,text,text,text) from public;
grant execute on function public.presentar_submit_card_contact(uuid,uuid,text,text,text,text) to anon,authenticated;

create or replace function public.presentar_push_tick()
returns bigint language plpgsql security invoker set search_path='' as $$
declare config public.presentar_push_config%rowtype; request_id bigint;
begin
 select * into config from public.presentar_push_config where id=1;
 if not found then return null; end if;
 update public.presentar_push_deliveries d set state='cancelled',lease_token=null,lease_until=null
  where state in ('pending','sending') and not public.presentar_push_eligible(d.subscription_id,d.contacto_id,d.action_at,d.action_type,now());
 if not exists(
  select 1 from public.presentar_push_subscriptions s join public.presentar_app_agenda a on a.tarjeta_id=s.tarjeta_id
  where s.enabled and a.next_action is not null and public.presentar_push_eligible(s.id,a.contacto_id,(a.next_action->>'at')::timestamptz,a.next_action->>'type',now())
  and not exists(select 1 from public.presentar_push_deliveries d where d.subscription_id=s.id and d.contacto_id=a.contacto_id
   and d.action_at=(a.next_action->>'at')::timestamptz and d.action_type=a.next_action->>'type'
   and (d.state in ('sent','failed') or (d.state in ('pending','sending') and d.lease_until>now())))
 ) and not exists(
  select 1 from public.presentar_push_deliveries d
  where d.action_type='card_contact' and d.state in ('pending','sending')
   and (d.lease_until is null or d.lease_until<=now())
 ) then return null; end if;
 select net.http_post(
  url:='https://eldiuxxqqxjpwjtrxqfg.supabase.co/functions/v1/presentar-push-reminders',
  headers:=jsonb_build_object('Content-Type','application/json','x-presentar-cron',config.cron_secret),
  body:='{}'::jsonb,timeout_milliseconds:=60000
 ) into request_id;
 return request_id;
end;
$$;
revoke all on function public.presentar_push_tick() from public,anon,authenticated;
