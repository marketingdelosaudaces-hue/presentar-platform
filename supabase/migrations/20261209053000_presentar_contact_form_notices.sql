create or replace function public.presentar_push_eligible(p_subscription uuid,p_contact uuid,p_at timestamptz,p_type text,p_now timestamptz)
returns boolean language sql security invoker set search_path='' as $$
 select case when p_type='card_contact' then exists(
  select 1 from public.presentar_push_subscriptions s
  join public.usuarios u on u.id=s.usuario_id and u.activo=true
  join public.tarjetas t on t.id=s.tarjeta_id and t.usuario_id=s.usuario_id
  join public.contactos c on c.id=p_contact and c.tarjeta_id=t.id and c.origen='Formulario de tarjeta'
  left join public.presentar_app_contact_settings m on m.contacto_id=c.id
  where s.id=p_subscription and s.enabled and s.keys @> '{"notifyNewContacts":true}'::jsonb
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

-- The existing public insert stays unchanged. Only this private trigger writes the delivery queue.
create function presentar_private.queue_card_contact_notice()
returns trigger language plpgsql security definer set search_path='' as $$
begin
 if current_setting('role',true) is distinct from 'anon' then
  return new;
 end if;
 insert into public.presentar_push_deliveries(subscription_id,contacto_id,action_at,action_type)
 select s.id,new.id,now(),'card_contact'
 from public.presentar_push_subscriptions s
 join public.tarjetas t on t.id=s.tarjeta_id and t.usuario_id=s.usuario_id
 join public.usuarios u on u.id=s.usuario_id and u.activo=true
 where s.tarjeta_id=new.tarjeta_id and s.enabled and s.keys @> '{"notifyNewContacts":true}'::jsonb
   and t.activa is distinct from false and lower(t.plan) in ('pro','business','corporate');
 return new;
exception when others then
 raise log 'PresentAR card contact notice queue failed (%)',sqlstate;
 return new;
end;
$$;

revoke all on function presentar_private.queue_card_contact_notice() from public,anon,authenticated;
create trigger presentar_queue_card_contact_notice
 after insert on public.contactos
 for each row when (new.origen='Formulario de tarjeta' and new.estado='new')
 execute function presentar_private.queue_card_contact_notice();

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
