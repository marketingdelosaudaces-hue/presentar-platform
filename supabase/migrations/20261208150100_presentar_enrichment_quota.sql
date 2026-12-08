create table public.presentar_enrichment_quota (
  usuario_id uuid primary key references public.usuarios(id) on delete cascade,
  day date not null,
  requests integer not null check (requests between 1 and 20)
);

alter table public.presentar_enrichment_quota enable row level security;
revoke all on public.presentar_enrichment_quota from public, anon, authenticated;
grant select, insert, update on public.presentar_enrichment_quota to service_role;

create function public.presentar_claim_enrichment(p_actor uuid)
returns boolean
language plpgsql
security invoker
set search_path = ''
as $$
declare
  today date := (now() at time zone 'America/Argentina/Buenos_Aires')::date;
begin
  insert into public.presentar_enrichment_quota as quota (usuario_id, day, requests)
  values (p_actor, today, 1)
  on conflict (usuario_id) do update
    set day = today, requests = case when quota.day < today then 1 else quota.requests + 1 end
    where quota.day < today or (quota.day = today and quota.requests < 20);
  return found;
end;
$$;

revoke all on function public.presentar_claim_enrichment(uuid) from public, anon, authenticated;
grant execute on function public.presentar_claim_enrichment(uuid) to service_role;
