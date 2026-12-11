window.PRESENTAR_CONFIG = Object.freeze({
  supabaseUrl: 'https://eldiuxxqqxjpwjtrxqfg.supabase.co',
  supabaseAnonKey: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImVsZGl1eHhxcXhqcHdqdHJ4cWZnIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzM1ODYwMjcsImV4cCI6MjA4OTE2MjAyN30.HX35eqm_x_Yz83gXEDZ9q8Bq9Qdwt1ZC2CgKh1NWLFA',
  zonaHoraria: 'America/Argentina/Buenos_Aires',
  diasAtraso: 3,
  avancePorEstado: { Nuevo: 1, Contactado: 2, Oportunidad: 3, Ganado: 4, Perdido: 2 },
  rpcAgenda: 'presentar_seguimientos_empresa',
  rpcAgendaCambio: 'presentar_actualizar_seguimiento_empresa',
  rolesGerencia: ['empresa_gerencia', 'empresa_admin'],
  rolesEquipo: ['empresa_colaborador'],
  rutas: {
    login: 'login.html',
    sinAcceso: 'sin-acceso.html',
    tarjetaPublica: (slug, alias) => alias ? '/t/' + encodeURIComponent(alias) : '/compartir/' + encodeURIComponent(slug),
    editorEquipo: id => 'editor.html?integrante=' + encodeURIComponent(id)
  },
  tablas: {
    usuarios: 'usuarios',
    organizaciones: 'organizaciones',
    miembros: 'organizacion_miembros',
    tarjetas: 'tarjetas',
    actividad: 'visitas',
    contactos: 'contactos',
    solicitudes: 'empresa_solicitudes_alta',
    intereses: 'empresa_interes_funciones'
  },
  estadoLead: { Nuevo: 'new', Contactado: 'contactado', Oportunidad: 'oportunidad', Ganado: 'vendido', Perdido: 'no interesado' }
});
