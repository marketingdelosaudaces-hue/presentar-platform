create table public.presentar_push_config (
 id integer primary key check(id=1),
 public_key text not null,
 private_key text not null,
 cron_secret text not null,
 created_at timestamptz not null default now()
);
create table public.presentar_push_subscriptions (
 id uuid primary key default gen_random_uuid(),
 usuario_id uuid not null references public.usuarios(id) on delete cascade,
 tarjeta_id uuid not null references public.tarjetas(id) on delete cascade,
 endpoint text not null unique check(length(endpoint)<=2048),
 keys jsonb not null,
 enabled boolean not null default true,
 lead_minutes integer not null default 15 check(lead_minutes in (0,5,15,30,60,1440)),
 last_test_at timestamptz,
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now()
);
create index presentar_push_subscriptions_owner_idx on public.presentar_push_subscriptions(usuario_id,tarjeta_id);
create index presentar_push_subscriptions_card_idx on public.presentar_push_subscriptions(tarjeta_id);
create index presentar_push_subscriptions_active_idx on public.presentar_push_subscriptions(tarjeta_id) where enabled;
create table public.presentar_push_deliveries (
 id uuid primary key default gen_random_uuid(),
 subscription_id uuid not null references public.presentar_push_subscriptions(id) on delete cascade,
 contacto_id uuid not null references public.contactos(id) on delete cascade,
 action_at timestamptz not null,
 action_type text not null,
 state text not null default 'pending' check(state in ('pending','sending','sent','cancelled','failed')),
 attempts integer not null default 0,
 lease_token uuid,
 lease_until timestamptz,
 last_status integer,
 sent_at timestamptz,
 created_at timestamptz not null default now(),
 unique(subscription_id,contacto_id,action_at,action_type)
);
create index presentar_push_deliveries_contact_idx on public.presentar_push_deliveries(contacto_id);
create index presentar_push_deliveries_pending_idx on public.presentar_push_deliveries(state,lease_until) where state in ('pending','sending');
alter table public.presentar_push_config enable row level security;
alter table public.presentar_push_subscriptions enable row level security;
alter table public.presentar_push_deliveries enable row level security;
revoke all on public.presentar_push_config,public.presentar_push_subscriptions,public.presentar_push_deliveries from public,anon,authenticated;
grant all on public.presentar_push_config,public.presentar_push_subscriptions,public.presentar_push_deliveries to service_role;

create function public.presentar_push_eligible(p_subscription uuid,p_contact uuid,p_at timestamptz,p_type text,p_now timestamptz)
returns boolean language sql security invoker set search_path='' as $$
 select exists(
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
 );
$$;

create function public.presentar_push_register(p_actor uuid,p_card uuid,p_endpoint text,p_keys jsonb,p_lead integer)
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
  lead_minutes=excluded.lead_minutes,enabled=true,updated_at=excluded.updated_at returning * into result;
 return jsonb_build_object('enabled',true,'leadMinutes',result.lead_minutes);
end;
$$;

create function public.presentar_push_claim(p_limit integer default 20,p_now timestamptz default now())
returns setof jsonb language plpgsql security invoker set search_path='' as $$
declare job public.presentar_push_deliveries%rowtype; sub public.presentar_push_subscriptions%rowtype; slug_text text;
begin
 insert into public.presentar_push_deliveries(subscription_id,contacto_id,action_at,action_type)
 select s.id,a.contacto_id,(a.next_action->>'at')::timestamptz,a.next_action->>'type'
 from public.presentar_push_subscriptions s join public.presentar_app_agenda a on a.tarjeta_id=s.tarjeta_id
 where s.enabled and a.next_action is not null
  and public.presentar_push_eligible(s.id,a.contacto_id,(a.next_action->>'at')::timestamptz,a.next_action->>'type',p_now)
 on conflict(subscription_id,contacto_id,action_at,action_type) do update set state='pending',lease_until=null,lease_token=null where presentar_push_deliveries.state='cancelled';
 for job in select * from public.presentar_push_deliveries
  where state in ('pending','sending') and (lease_until is null or lease_until<=p_now)
  order by created_at,id limit least(greatest(p_limit,1),20) for update skip locked
 loop
  if job.attempts>=3 or not public.presentar_push_eligible(job.subscription_id,job.contacto_id,job.action_at,job.action_type,p_now) then
   update public.presentar_push_deliveries set state=case when job.attempts>=3 then 'failed' else 'cancelled' end,lease_token=null,lease_until=null where id=job.id;
   continue;
  end if;
  update public.presentar_push_deliveries set state='sending',attempts=attempts+1,lease_token=gen_random_uuid(),lease_until=p_now+interval '90 seconds' where id=job.id returning * into job;
  select * into sub from public.presentar_push_subscriptions where id=job.subscription_id;
  select slug into slug_text from public.tarjetas where id=sub.tarjeta_id;
  return next jsonb_build_object('id',job.id,'leaseToken',job.lease_token,'subscriptionId',sub.id,'subscription',jsonb_build_object('endpoint',sub.endpoint,'keys',sub.keys),
   'contactId',job.contacto_id,'slug',slug_text,'at',job.action_at,'type',job.action_type);
 end loop;
 delete from public.presentar_push_deliveries where state in ('sent','cancelled','failed') and created_at<p_now-interval '30 days';
end;
$$;

create function public.presentar_push_validate(p_id uuid,p_lease uuid,p_now timestamptz default now())
returns boolean language sql security invoker set search_path='' as $$
 select exists(select 1 from public.presentar_push_deliveries d where d.id=p_id and d.lease_token=p_lease and d.state='sending' and d.lease_until>p_now
  and public.presentar_push_eligible(d.subscription_id,d.contacto_id,d.action_at,d.action_type,p_now));
$$;

revoke all on function public.presentar_push_eligible(uuid,uuid,timestamptz,text,timestamptz),public.presentar_push_register(uuid,uuid,text,jsonb,integer),public.presentar_push_claim(integer,timestamptz),public.presentar_push_validate(uuid,uuid,timestamptz) from public,anon,authenticated;
grant execute on function public.presentar_push_eligible(uuid,uuid,timestamptz,text,timestamptz),public.presentar_push_register(uuid,uuid,text,jsonb,integer),public.presentar_push_claim(integer,timestamptz),public.presentar_push_validate(uuid,uuid,timestamptz) to service_role;
