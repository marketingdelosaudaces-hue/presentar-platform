alter table public.tarjetas
  add column alias_publico text,
  add constraint tarjetas_alias_publico_formato check (
    length(alias_publico) <= 120 and alias_publico ~ '^[a-z0-9]+(-[a-z0-9]+)*$'
  ),
  add constraint tarjetas_alias_publico_unique unique (alias_publico);

create schema if not exists presentar_internal;
revoke all on schema presentar_internal from public;

create function presentar_internal.assign_card_alias()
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
    -- The table owner can assign an alias to an existing card once.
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

  -- Serialize allocation so concurrent inserts cannot claim the same alias.
  perform pg_advisory_xact_lock(686725910, 1);
  while exists (select 1 from public.tarjetas where alias_publico = alias_candidate) loop
    suffix := suffix + 1;
    alias_candidate := base_alias || '-' || suffix;
  end loop;

  new.alias_publico := alias_candidate;
  return new;
end;
$$;

revoke all on function presentar_internal.assign_card_alias() from public;

create trigger assign_card_alias
before insert or update of alias_publico on public.tarjetas
for each row execute function presentar_internal.assign_card_alias();