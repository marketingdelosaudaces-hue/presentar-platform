create table presentar_internal.card_alias_history (
  alias text primary key,
  tarjeta_id uuid not null references public.tarjetas(id) on delete cascade
);
revoke all on table presentar_internal.card_alias_history from public, anon, authenticated;

create or replace function presentar_internal.assign_card_alias()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog
as $$
declare
  base_alias text;
  alias_candidate text;
  suffix integer := 1;
begin
  if tg_op = 'UPDATE' then
    -- Only the scoped RPC may replace an existing public alias.
    if current_setting('presentar.edit_card_alias', true) = 'on' then
      return new;
    end if;
    if old.alias_publico is not null or session_user <> (
      select pg_get_userbyid(relowner) from pg_class where oid = tg_relid
    ) then
      new.alias_publico := old.alias_publico;
      return new;
    end if;
  end if;

  base_alias := trim(both '-' from left(regexp_replace(
    lower(translate(
      normalize(concat_ws(' ', new.nombre, new.empresa), NFKD),
      (select string_agg(chr(codepoint), '') from generate_series(768, 879) as marks(codepoint)),
      ''
    ) collate "C"),
    '[^a-z0-9]+', '-', 'g'
  ), 100));
  base_alias := coalesce(nullif(base_alias, ''), 'tarjeta');
  alias_candidate := base_alias;

  perform pg_advisory_xact_lock(686725910, 1);
  while exists (select 1 from public.tarjetas where alias_publico = alias_candidate)
     or exists (select 1 from presentar_internal.card_alias_history where alias = alias_candidate) loop
    suffix := suffix + 1;
    alias_candidate := base_alias || '-' || suffix;
  end loop;

  new.alias_publico := alias_candidate;
  return new;
end;
$$;

create function presentar_internal.edit_card_alias(p_card uuid, p_alias text)
returns text language plpgsql security definer set search_path = ''
as $$
declare
  previous_alias text;
  actor uuid := auth.uid();
  previous_flag text := current_setting('presentar.edit_card_alias', true);
begin
  if actor is null then
    raise sqlstate 'PT401' using message='Iniciá sesión para editar el enlace.';
  end if;
  if p_alias is null or length(p_alias) > 120 or p_alias !~ '^[a-z0-9]+(-[a-z0-9]+)*$' then
    raise sqlstate 'PT400' using message='Usá letras minúsculas, números y guiones.';
  end if;
  perform pg_advisory_xact_lock(686725910, 1);
  select alias_publico into previous_alias from public.tarjetas
    where id = p_card and usuario_id = actor for update;
  if not found then
    raise sqlstate 'PT403' using message='Solo el titular puede editar el enlace.';
  end if;
  if previous_alias = p_alias then return p_alias; end if;
  if exists (select 1 from public.tarjetas where alias_publico=p_alias and id<>p_card)
    or exists (select 1 from presentar_internal.card_alias_history where alias=p_alias and tarjeta_id<>p_card)
  then
    raise sqlstate 'PT409' using message='Ese enlace ya está en uso.';
  end if;

  if previous_alias is not null then
    insert into presentar_internal.card_alias_history(alias,tarjeta_id)
      values(previous_alias,p_card) on conflict(alias) do nothing;
  end if;
  perform set_config('presentar.edit_card_alias','on',true);
  update public.tarjetas set alias_publico=p_alias where id=p_card and usuario_id=actor;
  perform set_config('presentar.edit_card_alias',coalesce(previous_flag,''),true);
  return p_alias;
end;
$$;

-- A retired link reveals only the stable slug of an active public card.
create function presentar_internal.resolve_previous_card_alias(p_alias text)
returns text language sql stable security definer set search_path = ''
as $$
  select t.slug
  from presentar_internal.card_alias_history h
  join public.tarjetas t on t.id=h.tarjeta_id
  where h.alias=p_alias and t.activa is true;
$$;

create function public.presentar_editar_alias(p_card uuid, p_alias text)
returns text language sql security invoker set search_path = ''
as $$ select presentar_internal.edit_card_alias(p_card,p_alias); $$;

create function public.presentar_resolver_alias_anterior(p_alias text)
returns text language sql stable security invoker set search_path = ''
as $$ select presentar_internal.resolve_previous_card_alias(p_alias); $$;

revoke all on function presentar_internal.edit_card_alias(uuid,text),
  presentar_internal.resolve_previous_card_alias(text),
  public.presentar_editar_alias(uuid,text),
  public.presentar_resolver_alias_anterior(text) from public, anon, authenticated;
grant usage on schema presentar_internal to anon, authenticated;
grant execute on function presentar_internal.edit_card_alias(uuid,text),public.presentar_editar_alias(uuid,text) to authenticated;
grant execute on function presentar_internal.resolve_previous_card_alias(text),public.presentar_resolver_alias_anterior(text) to anon, authenticated;
