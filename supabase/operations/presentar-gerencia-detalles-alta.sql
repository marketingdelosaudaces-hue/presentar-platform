-- Propuesta para guardar las preferencias del formulario de altas en Administración.
-- Los registros y permisos existentes conservan sus valores.
alter table public.empresa_solicitudes_alta
    add column if not exists rol_solicitado text
        check (rol_solicitado in ('integrante', 'empresa_gerencia')),
    add column if not exists tipo_tarjeta text
        check (tipo_tarjeta in ('nueva', 'existente', 'digital')),
    add column if not exists copiar_datos_empresa boolean;

grant insert (rol_solicitado, tipo_tarjeta, copiar_datos_empresa)
    on public.empresa_solicitudes_alta to authenticated;
