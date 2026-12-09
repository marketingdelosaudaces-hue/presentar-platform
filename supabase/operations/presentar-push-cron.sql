create extension if not exists pg_cron;
create extension if not exists pg_net with schema extensions;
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
select cron.schedule('presentar-push-reminders','* * * * *','select public.presentar_push_tick();');
