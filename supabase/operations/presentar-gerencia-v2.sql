-- Propuesta para conectar gerencia con la misma agenda que usa la app del vendedor.
-- Agrega el interés opcional y consultas acotadas por empresa. La agenda existente
-- conserva el historial y sigue siendo el origen de los recordatorios.
begin;

alter table public.contactos add column if not exists interes text
    check (char_length(interes) <= 250);

create function presentar_private.gerencia_puede_editar_tarjeta(p_tarjeta uuid)
returns boolean language sql stable security invoker set search_path = ''
as $$
    select auth.uid() is not null and exists (
        select 1
        from public.organizacion_miembros manager
        join public.usuarios cuenta on cuenta.id = manager.usuario_id
        join public.organizacion_miembros vendedor on vendedor.organizacion_id = manager.organizacion_id
        where manager.usuario_id = auth.uid()
          and manager.rol in ('empresa_gerencia', 'empresa_admin') and manager.estado = 'activo'
          and cuenta.activo and cuenta.rol in ('empresa_gerencia', 'empresa_admin')
          and vendedor.rol = 'empresa_colaborador' and vendedor.tarjeta_id = p_tarjeta
    )
$$;

create function presentar_private.gerencia_seguimientos(p_tarjetas uuid[])
returns table (contacto_id uuid, tarjeta_id uuid, next_action jsonb, history jsonb, updated_at timestamptz)
language sql stable security definer set search_path = ''
as $$
    select a.contacto_id, a.tarjeta_id, a.next_action, a.history, a.updated_at
    from public.presentar_app_agenda a
    join public.contactos c on c.id = a.contacto_id and c.tarjeta_id = a.tarjeta_id
    where a.tarjeta_id = any(p_tarjetas)
      and presentar_private.gerencia_puede_editar_tarjeta(a.tarjeta_id)
$$;

create function public.presentar_seguimientos_empresa(p_tarjetas uuid[])
returns table (contacto_id uuid, tarjeta_id uuid, next_action jsonb, history jsonb, updated_at timestamptz)
language sql stable security invoker set search_path = ''
as $$ select * from presentar_private.gerencia_seguimientos(p_tarjetas) $$;

create function presentar_private.gerencia_actualizar_seguimiento(
    p_contacto uuid, p_version timestamptz, p_evento text, p_operacion text, p_inicio timestamptz
)
returns timestamptz language plpgsql security definer set search_path = ''
as $$
declare
    agenda public.presentar_app_agenda%rowtype;
    accion jsonb;
    nuevo jsonb;
    evento jsonb;
    eventos jsonb;
    ahora timestamptz := clock_timestamp();
    clase text;
begin
    if p_operacion is null or p_operacion not in ('complete', 'reopen', 'reschedule') then
        raise exception 'Operación inválida.' using errcode = '22023';
    end if;
    -- El CRM bloquea primero el contacto y luego su agenda al guardar.
    perform 1 from public.contactos c
    where c.id = p_contacto and presentar_private.gerencia_puede_editar_tarjeta(c.tarjeta_id)
    for update;
    if not found then raise exception 'Acceso denegado.' using errcode = '42501'; end if;

    select a.* into agenda from public.presentar_app_agenda a
    join public.contactos c on c.id = a.contacto_id and c.tarjeta_id = a.tarjeta_id
    where a.contacto_id = p_contacto for update of a;
    if not found or agenda.updated_at is distinct from p_version then
        raise exception 'El seguimiento cambió. Actualizá la agenda.' using errcode = 'P0002';
    end if;

    if p_evento is null then
        accion := agenda.next_action;
    elsif p_operacion <> 'complete' and agenda.next_action is null then
        select item->'action' into accion from jsonb_array_elements(coalesce(agenda.history, '[]'::jsonb)) item
        where item->>'kind' = 'realizada' and item->>'at' = p_evento
          and not exists (
              select 1 from jsonb_array_elements(coalesce(agenda.history, '[]'::jsonb)) ref
              where ref->>'reabre' = p_evento
          )
        limit 1;
    end if;
    if accion is null or jsonb_typeof(accion) <> 'object' then
        raise exception 'El seguimiento ya no está disponible.' using errcode = 'P0002';
    end if;

    if p_operacion = 'complete' then
        clase := 'realizada';
        nuevo := null;
    else
        if exists (select 1 from public.presentar_app_contact_settings s
            where s.contacto_id = p_contacto and s.tarjeta_id = agenda.tarjeta_id
              and (s.archived_at is not null or s.do_not_contact)) then
            raise exception 'El contacto está archivado o pidió no recibir mensajes.' using errcode = '42501';
        end if;
        if p_operacion = 'reschedule' then
            if p_inicio is null or not isfinite(p_inicio) or p_inicio <= ahora then
                raise exception 'Elegí una fecha futura.' using errcode = '22023';
            end if;
            nuevo := jsonb_set(accion, '{at}', to_jsonb(p_inicio));
        else
            nuevo := accion;
        end if;
        clase := 'programada';
    end if;

    evento := jsonb_strip_nulls(jsonb_build_object('kind', clase, 'action', coalesce(nuevo, accion),
        'at', ahora, 'actor_id', auth.uid(), 'reabre', p_evento));
    select coalesce(jsonb_agg(value order by ord), '[]'::jsonb) into eventos
    from jsonb_array_elements(coalesce(agenda.history, '[]'::jsonb) || jsonb_build_array(evento))
         with ordinality as h(value, ord)
    where ord > greatest(0, jsonb_array_length(coalesce(agenda.history, '[]'::jsonb)) - 99);

    update public.presentar_app_agenda
    set next_action = nuevo, history = eventos, updated_at = ahora
    where contacto_id = p_contacto;
    return ahora;
end
$$;

create function public.presentar_actualizar_seguimiento_empresa(
    p_contacto uuid, p_version timestamptz, p_evento text, p_operacion text, p_inicio timestamptz
)
returns timestamptz language sql security invoker set search_path = ''
as $$ select presentar_private.gerencia_actualizar_seguimiento(p_contacto, p_version, p_evento, p_operacion, p_inicio) $$;

create function public.presentar_estado_contacto_empresa(p_contacto uuid, p_estado text, p_estado_anterior text)
returns text language plpgsql security invoker set search_path = ''
as $$
declare
    estado_guardado text;
begin
    if p_estado is null or p_estado not in ('new', 'contactado', 'oportunidad', 'vendido', 'no interesado') then
        raise exception 'Estado inválido.' using errcode = '22023';
    end if;
    update public.contactos c
    set estado = p_estado, updated_at = now()
    where c.id = p_contacto and c.estado is not distinct from p_estado_anterior
      and presentar_private.gerencia_puede_editar_tarjeta(c.tarjeta_id)
    returning c.estado into estado_guardado;
    if not found then raise exception 'El contacto cambió o ya no está disponible.' using errcode = 'P0002'; end if;
    return estado_guardado;
end
$$;

revoke all on function presentar_private.gerencia_puede_editar_tarjeta(uuid),
    presentar_private.gerencia_seguimientos(uuid[]),
    presentar_private.gerencia_actualizar_seguimiento(uuid,timestamptz,text,text,timestamptz),
    public.presentar_seguimientos_empresa(uuid[]),
    public.presentar_actualizar_seguimiento_empresa(uuid,timestamptz,text,text,timestamptz),
    public.presentar_estado_contacto_empresa(uuid,text,text) from public, anon, authenticated;
grant execute on function presentar_private.gerencia_puede_editar_tarjeta(uuid),
    presentar_private.gerencia_seguimientos(uuid[]),
    presentar_private.gerencia_actualizar_seguimiento(uuid,timestamptz,text,text,timestamptz),
    public.presentar_seguimientos_empresa(uuid[]),
    public.presentar_actualizar_seguimiento_empresa(uuid,timestamptz,text,text,timestamptz),
    public.presentar_estado_contacto_empresa(uuid,text,text) to authenticated;

commit;
