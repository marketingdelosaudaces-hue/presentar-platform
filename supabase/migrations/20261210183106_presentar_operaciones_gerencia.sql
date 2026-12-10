create function public.presentar_estado_lead_empresa(
    p_contacto uuid, p_estado text, p_estado_anterior text
)
returns text
language plpgsql
security invoker
set search_path = ''
as $$
declare
    persisted text;
begin
    if (select auth.uid()) is null then
        raise exception 'Iniciá sesión.' using errcode = '42501';
    end if;

    if p_estado is null or p_estado not in ('new', 'contactado', 'oportunidad', 'vendido', 'no interesado') then
        raise exception 'Estado inválido.' using errcode = '22023';
    end if;

    update public.contactos c
    set estado = p_estado, updated_at = now()
    where c.id = p_contacto
      and c.estado is not distinct from p_estado_anterior
      and lower(btrim(c.origen)) ~ '^formulario([[:space:]]|$)'
      and exists (
          select 1
          from public.organizacion_miembros actor
          join public.organizacion_miembros owner on owner.organizacion_id = actor.organizacion_id
          where actor.usuario_id = (select auth.uid())
            and actor.rol = 'empresa_gerencia'
            and actor.estado = 'activo'
            and owner.tarjeta_id = c.tarjeta_id
            and exists (
                select 1 from public.usuarios account
                where account.id = actor.usuario_id and account.activo is true
            )
      )
    returning c.estado into persisted;

    if not found then
        raise exception 'El lead cambió o ya no está disponible.' using errcode = 'P0002';
    end if;
    return persisted;
end;
$$;

revoke all on function public.presentar_estado_lead_empresa(uuid, text, text) from public, anon, authenticated;
grant execute on function public.presentar_estado_lead_empresa(uuid, text, text) to authenticated;

create table public.empresa_solicitudes_alta (
    id uuid primary key default gen_random_uuid(),
    organizacion_id uuid not null references public.organizaciones(id) on delete cascade,
    solicitado_por uuid default auth.uid() references public.usuarios(id) on delete set null,
    nombre text not null check (length(btrim(nombre)) between 2 and 120),
    email text not null check (length(email) <= 254 and email = lower(btrim(email)) and email ~ '^[^@[:space:]]+@[^@[:space:]]+[.][^@[:space:]]+$'),
    cargo text not null default '' check (length(cargo) <= 120),
    estado text not null default 'pendiente' check (estado in ('pendiente', 'gestionada')),
    created_at timestamptz not null default now()
);

create unique index empresa_solicitud_alta_abierta
    on public.empresa_solicitudes_alta (organizacion_id, email) where estado = 'pendiente';

alter table public.empresa_solicitudes_alta enable row level security;
revoke all on public.empresa_solicitudes_alta from public, anon, authenticated;
grant select on public.empresa_solicitudes_alta to authenticated;
grant insert (organizacion_id, nombre, email, cargo) on public.empresa_solicitudes_alta to authenticated;
grant update (estado) on public.empresa_solicitudes_alta to authenticated;

create policy empresa_alta_lectura on public.empresa_solicitudes_alta
    for select to authenticated
    using (
        (select public.presentar_es_admin())
        or exists (
            select 1 from public.organizacion_miembros m
            where m.organizacion_id = empresa_solicitudes_alta.organizacion_id
              and m.usuario_id = (select auth.uid()) and m.estado = 'activo' and m.rol = 'empresa_gerencia'
        )
    );

create policy empresa_alta_ingreso on public.empresa_solicitudes_alta
    for insert to authenticated
    with check (
        solicitado_por = (select auth.uid()) and estado = 'pendiente'
        and exists (
            select 1 from public.organizacion_miembros m
            where m.organizacion_id = empresa_solicitudes_alta.organizacion_id
              and m.usuario_id = (select auth.uid()) and m.estado = 'activo' and m.rol = 'empresa_gerencia'
        )
    );

create policy empresa_alta_gestion on public.empresa_solicitudes_alta
    for update to authenticated
    using (estado = 'pendiente' and (select public.presentar_es_admin()))
    with check (estado = 'gestionada' and (select public.presentar_es_admin()));

create table public.empresa_interes_funciones (
    usuario_id uuid not null default auth.uid() references public.usuarios(id) on delete cascade,
    funcion text not null check (funcion in ('eventos', 'credenciales', 'capacitaciones')),
    created_at timestamptz not null default now(),
    primary key (usuario_id, funcion)
);

alter table public.empresa_interes_funciones enable row level security;
revoke all on public.empresa_interes_funciones from public, anon, authenticated;
grant select on public.empresa_interes_funciones to authenticated;
grant insert (funcion) on public.empresa_interes_funciones to authenticated;

create policy empresa_interes_lectura on public.empresa_interes_funciones
    for select to authenticated
    using (usuario_id = (select auth.uid()) or (select public.presentar_es_admin()));

create policy empresa_interes_ingreso on public.empresa_interes_funciones
    for insert to authenticated
    with check (
        usuario_id = (select auth.uid())
        and exists (
            select 1 from public.organizacion_miembros m
            where m.usuario_id = (select auth.uid()) and m.estado = 'activo' and m.rol = 'empresa_gerencia'
        )
    );
