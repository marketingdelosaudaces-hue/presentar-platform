create function presentar_internal.card_alias_base(p_name text, p_detail text)
returns text language sql immutable security invoker set search_path = pg_catalog
as $$
  select coalesce(nullif(trim(both '-' from left(regexp_replace(
    lower(translate(
      normalize(concat_ws(' ', p_name, p_detail), NFKD),
      (select string_agg(chr(codepoint), '') from generate_series(768, 879) as marks(codepoint)),
      ''
    ) collate "C"),
    '[^a-z0-9]+', '-', 'g'
  ), 100)), ''), 'tarjeta');
$$;
revoke all on function presentar_internal.card_alias_base(text,text) from public, anon, authenticated;

create or replace function presentar_internal.assign_card_alias()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog
as $$
declare
  base_alias text;
  alias_candidate text;
  previous_alias_to_keep text;
  suffix integer := 1;
begin
  if tg_op = 'UPDATE' then
    if current_setting('presentar.edit_card_alias', true) = 'on' then
      return new;
    end if;

    -- A new card can receive its first role after it was created. Preserve
    -- its first generated link, and leave manually edited links alone.
    if nullif(btrim(old.cargo), '') is null and nullif(btrim(new.cargo), '') is not null
       and not exists (select 1 from presentar_internal.card_alias_history where tarjeta_id = old.id)
       and (
         old.alias_publico is null
         or old.alias_publico ~ ('^' || presentar_internal.card_alias_base(old.nombre, null) || '(-[0-9]+)?$')
         or old.alias_publico ~ ('^' || presentar_internal.card_alias_base(old.nombre, old.empresa) || '(-[0-9]+)?$')
       ) then
      previous_alias_to_keep := old.alias_publico;
    elsif old.alias_publico is not null or session_user <> (
      select pg_get_userbyid(relowner) from pg_class where oid = tg_relid
    ) then
      new.alias_publico := old.alias_publico;
      return new;
    end if;
  end if;

  base_alias := presentar_internal.card_alias_base(new.nombre, new.cargo);
  alias_candidate := base_alias;

  perform pg_advisory_xact_lock(686725910, 1);
  if previous_alias_to_keep is not null then
    insert into presentar_internal.card_alias_history(alias, tarjeta_id)
      values (previous_alias_to_keep, old.id) on conflict (alias) do nothing;
  end if;
  while exists (select 1 from public.tarjetas where alias_publico = alias_candidate)
     or exists (select 1 from presentar_internal.card_alias_history where alias = alias_candidate) loop
    suffix := suffix + 1;
    alias_candidate := base_alias || '-' || suffix;
  end loop;

  new.alias_publico := alias_candidate;
  return new;
end;
$$;

create or replace function presentar_internal.edit_card_alias(p_card uuid, p_alias text)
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
  select alias_publico into previous_alias from public.tarjetas
    where id = p_card and usuario_id = actor for update;
  if not found then
    raise sqlstate 'PT403' using message='Solo el titular puede editar el enlace.';
  end if;
  if previous_alias = p_alias then return p_alias; end if;
  perform pg_advisory_xact_lock(686725910, 1);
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

drop trigger assign_card_alias on public.tarjetas;
create trigger assign_card_alias
before insert or update of alias_publico, cargo on public.tarjetas
for each row execute function presentar_internal.assign_card_alias();
