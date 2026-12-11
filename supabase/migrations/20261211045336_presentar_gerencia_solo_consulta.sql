create function presentar_private.gerencia_puede_ver_tarjeta(p_tarjeta uuid)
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
returns table (contacto_id uuid, tarjeta_id uuid, next_action jsonb, history jsonb)
language sql stable security definer set search_path = ''
as $$
    select a.contacto_id, a.tarjeta_id, a.next_action, a.history
    from public.presentar_app_agenda a
    join public.contactos c on c.id = a.contacto_id and c.tarjeta_id = a.tarjeta_id
    where a.tarjeta_id = any(p_tarjetas)
      and presentar_private.gerencia_puede_ver_tarjeta(a.tarjeta_id)
$$;

create function public.presentar_seguimientos_empresa(p_tarjetas uuid[])
returns table (contacto_id uuid, tarjeta_id uuid, next_action jsonb, history jsonb)
language sql stable security invoker set search_path = ''
as $$ select * from presentar_private.gerencia_seguimientos(p_tarjetas) $$;

revoke all on function presentar_private.gerencia_puede_ver_tarjeta(uuid),
    presentar_private.gerencia_seguimientos(uuid[]),
    public.presentar_seguimientos_empresa(uuid[]) from public, anon, authenticated;

grant execute on function presentar_private.gerencia_puede_ver_tarjeta(uuid),
    presentar_private.gerencia_seguimientos(uuid[]),
    public.presentar_seguimientos_empresa(uuid[]) to authenticated;

-- Los vendedores actualizan contactos desde su app. El panel solo consulta.
revoke execute on function public.presentar_estado_lead_empresa(uuid, text, text)
    from public, anon, authenticated;

revoke insert (organizacion_id, nombre, email, cargo)
    on public.empresa_solicitudes_alta from authenticated;
