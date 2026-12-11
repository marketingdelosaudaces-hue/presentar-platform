(function () {
  const C = window.PRESENTAR_CONFIG;
  const T = C.tablas;
  const sb = window.supabase.createClient(C.supabaseUrl, C.supabaseAnonKey);
  const pageSize = 500;
  let context;

  async function result(query) {
    const { data, error } = await query;
    if (error) throw error;
    return data;
  }

  async function rows(query) {
    const all = [];
    for (let start = 0; ; start += pageSize) {
      const page = await result(query().range(start, start + pageSize - 1));
      all.push(...page);
      if (page.length < pageSize) return all;
    }
  }

  // Limit each REST URL by sending a group of cards at a time.
  async function byCards(ids, query) {
    const all = [];
    for (let start = 0; start < ids.length; start += 100) {
      const group = ids.slice(start, start + 100);
      all.push(...await rows(() => query(group)));
    }
    return all;
  }

  const utc = value => {
    const input = String(value || '').replace(' ', 'T');
    return /^\d{4}-\d{2}-\d{2}T[\d:.]+$/.test(input) ? input + 'Z' : input;
  };

  const stateLabel = value => {
    switch (String(value || '').trim().toLowerCase()) {
      case 'active': case 'contactado': case 'replied': case 'en gestión': return 'Contactado';
      case 'oportunidad': case 'opportunity': case 'interesado': return 'Oportunidad';
      case 'vendido': case 'ganado': case 'convertido': return 'Ganado';
      case 'no interesado': case 'perdido': return 'Perdido';
      default: return 'Nuevo';
    }
  };

  function imageUrl(value) {
    try {
      const url = new URL(value);
      return url.protocol === 'https:' ? url.href : '';
    } catch { return ''; }
  }

  function interaction(row, owner) {
    const type = String(row.tipo || '').toLowerCase();
    const saved = /^(vcard|guardado|guardar|save)(?:_|$)/.test(type);
    const origin = saved ? type.split('_')[1] : type;
    return {
      usuario: owner,
      tipo: saved ? 'guardado' : 'visita',
      origen: ['nfc', 'qr', 'link'].includes(origin) ? origin : null,
      fecha: utc(row.created_at)
    };
  }

  function readContact(row, owner) {
    return {
      id: row.id, usuario: owner, nombre: row.nombre, empresa: row.empresa,
      email: row.email, telefono: row.celular, origen: row.origen,
      estado: stateLabel(row.estado), rawStatus: row.estado, fecha: utc(row.created_at),
      interes: row.interes || /^Interés: ([^\r\n]+)/i.exec(row.notas || '')?.[1] || '',
      formulario: /^formulario(?:\s|$)/i.test(row.origen?.trim() || '')
    };
  }

  async function exigirGerencia() {
    const { data, error } = await sb.auth.getUser();
    if (error && ![400, 401, 403].includes(error.status) && error.name !== 'AuthSessionMissingError') throw error;
    if (!data?.user) { location.replace(C.rutas.login); return null; }

    const authUser = data.user;
    const [user, membership] = await Promise.all([
      result(sb.from(T.usuarios).select('id,nombre,rol,activo').eq('id', authUser.id).maybeSingle()),
      result(sb.from(T.miembros).select('organizacion_id,nombre,rol,estado').eq('usuario_id', authUser.id).maybeSingle())
    ]);
    if (!user?.activo || !C.rolesGerencia.includes(user.rol) || membership?.estado !== 'activo'
      || !C.rolesGerencia.includes(membership.rol)) {
      location.replace(C.rutas.sinAcceso);
      return null;
    }
    const organization = await result(sb.from(T.organizaciones).select('id,nombre').eq('id', membership.organizacion_id).maybeSingle());
    if (!organization) { location.replace(C.rutas.sinAcceso); return null; }
    context = { usuario: { id: authUser.id, email: authUser.email, nombre: membership.nombre || user.nombre }, organizacion: organization };
    return context;
  }

  const tipoAgenda = {
    call: 'llamada', llamada: 'llamada', whatsapp: 'whatsapp', email: 'email',
    visit: 'reunion', meeting: 'reunion', reunion: 'reunion', other: 'otra'
  };
  const missingRpc = error => error.code === 'PGRST202' || error.code === '42883';
  let interestColumn;

  async function readContacts(ids) {
    const columns = 'id,tarjeta_id,nombre,empresa,email,celular,origen,estado,created_at,notas';
    const read = extra => byCards(ids, group => sb.from(T.contactos).select(columns + extra)
      .in('tarjeta_id', group).order('created_at', { ascending: false }).order('id'));
    if (interestColumn !== false && ids.length) {
      try {
        const contacts = await read(',interes');
        interestColumn = true;
        return contacts;
      } catch (error) {
        if (!['42703', 'PGRST204'].includes(error.code)) throw error;
        interestColumn = false;
      }
    }
    return read('');
  }

  async function readAgenda(ids) {
    try {
      return { available: true, records: await byCards(ids, group =>
        sb.rpc(C.rpcAgenda, { p_tarjetas: group }).order('contacto_id')) };
    } catch (error) {
      return { available: false, records: [], needsSetup: missingRpc(error) };
    }
  }

  function adaptAgenda(rows, owners, contacts) {
    const asFollowup = (row, action, event = null) => {
      if (!action || !Number.isFinite(Date.parse(action.at))) return null;
      const specs = Array.isArray(action.especificaciones) ? action.especificaciones : [];
      const topics = Array.isArray(action.temas) ? action.temas : [];
      const duration = Number(action.duracion_min);
      return {
        id: row.contacto_id + ':' + (event?.at || 'pendiente'),
        leadId: row.contacto_id, memberId: owners.get(row.tarjeta_id), version: row.updated_at,
        eventAt: event?.at ?? null, completedAt: event?.at ?? null,
        type: Object.hasOwn(tipoAgenda, action.type) ? tipoAgenda[action.type] : 'otra',
        start: action.at, duration: Number.isInteger(duration) && duration > 0 ? duration : null,
        place: typeof action.lugar === 'string' ? action.lugar : '',
        summary: typeof action.resumen === 'string' ? action.resumen : '',
        specs: specs.filter(item => item && typeof item === 'object').map(item =>
          ({ k: item.k ?? item.clave ?? item[0] ?? '', v: item.v ?? item.valor ?? item[1] ?? '' })),
        topics: topics.filter(topic => typeof topic === 'string'),
        next: action.proxima_accion || (!event ? action.note : '') || '', done: Boolean(event)
      };
    };
    return rows.filter(row => contacts.has(row.contacto_id) && owners.has(row.tarjeta_id)).flatMap(row => {
      const events = Array.isArray(row.history) ? row.history : [];
      const reopened = new Set(events.filter(event => event?.reabre).map(event => event.reabre));
      return [asFollowup(row, row.next_action), ...events
        .filter(event => event?.kind === 'realizada' && event.at && !reopened.has(event.at))
        .map(event => asFollowup(row, event.action, event))].filter(Boolean);
    });
  }

  async function cambiarSeguimiento(followup, operation, start = null) {
    if (!context || !followup?.version) throw Error('El seguimiento ya no está disponible.');
    return result(sb.rpc(C.rpcAgendaCambio, {
      p_contacto: followup.leadId, p_version: followup.version, p_evento: followup.eventAt,
      p_operacion: operation, p_inicio: start?.toISOString() ?? null
    }));
  }

  async function snapshot(orgId, start, end) {
    if (!context || context.organizacion.id !== orgId) throw Error('Tu cuenta no tiene acceso a esta empresa.');
    const members = await rows(() => sb.from(T.miembros)
      .select('id,usuario_id,tarjeta_id,nombre,email,rol,area,estado')
      .eq('organizacion_id', orgId).in('rol', C.rolesEquipo).neq('usuario_id', context.usuario.id).order('id'));
    const cardsToOwners = new Map(members.filter(member => member.tarjeta_id).map(member => [member.tarjeta_id, member.id]));
    const ids = [...cardsToOwners.keys()];
    const [cards, visits, contacts, agenda] = await Promise.all([
      byCards(ids, group => sb.from(T.tarjetas).select('id,slug,alias_publico,nombre,cargo,logo_url,activa').in('id', group).order('id')),
      byCards(ids, group => sb.from(T.actividad).select('id,tarjeta_id,tipo,created_at').in('tarjeta_id', group)
        .gte('created_at', start.toISOString()).lt('created_at', end.toISOString()).order('created_at').order('id')),
      readContacts(ids),
      readAgenda(ids)
    ]);
    const byId = new Map(cards.map(card => [card.id, card]));
    const records = contacts.map(row => readContact(row, cardsToOwners.get(row.tarjeta_id)))
      .sort((a, b) => b.fecha.localeCompare(a.fecha) || a.id.localeCompare(b.id));
    const scopedLeads = records.filter(contact => contact.formulario);
    return {
      integrantes: members.map(member => {
        const card = byId.get(member.tarjeta_id);
        return {
          id: member.id, nombre: member.nombre, email: member.email, cargo: member.area,
          activo: member.estado === 'activo' && card?.activa !== false,
          tarjeta: card && { nombre: card.nombre, cargo: card.cargo, slug: card.slug, alias: card.alias_publico, foto: imageUrl(card.logo_url) }
        };
      }),
      interacciones: visits.map(visit => interaction(visit, cardsToOwners.get(visit.tarjeta_id))),
      leads: scopedLeads,
      contactos: records.filter(contact => !contact.formulario),
      seguimientos: adaptAgenda(agenda.records, cardsToOwners, new Set(records.map(row => row.id))),
      agendaAvailable: agenda.available,
      agendaNotice: agenda.available ? '' : agenda.needsSetup
        ? 'La agenda de gerencia está pendiente de conectar con la agenda del equipo.'
        : 'No pudimos cargar la agenda del equipo. Volvé a intentar.'
    };
  }

  async function cambiarEstadoLead(id, label, expected, fromForm) {
    if (!context || !Object.hasOwn(C.estadoLead, label)) throw Error('El lead o el estado no está disponible.');
    const value = C.estadoLead[label];
    const routine = fromForm ? 'presentar_estado_lead_empresa' : 'presentar_estado_contacto_empresa';
    const persisted = await result(sb.rpc(routine, {
      p_contacto: id, p_estado: value, p_estado_anterior: expected ?? null
    }));
    if (persisted !== value) throw Error('No se guardó el estado.');
  }

  async function invitar(orgId, actorId, data) {
    if (context?.organizacion.id !== orgId || context.usuario.id !== actorId) throw Error('Tu cuenta no tiene acceso a esta empresa.');
    const base = {
      organizacion_id: orgId, nombre: data.nombre.trim(), email: data.email.trim().toLowerCase(), cargo: data.cargo.trim()
    };
    const options = { rol_solicitado: data.rol, tipo_tarjeta: data.tarjeta, copiar_datos_empresa: data.copiarEmpresa };
    const { error } = await sb.from(T.solicitudes).insert({ ...base, ...options });
    if (!error) return;
    if (error.code === '23505') throw Error('Ya hay una solicitud pendiente para ese email.');
    if (error.code !== 'PGRST204') throw error;

    // Existing installations can queue the standard request while the optional fields are pending.
    if (data.rol !== 'integrante' || data.tarjeta !== 'nueva' || !data.copiarEmpresa) {
      throw Error('Esta combinación necesita gestión manual. Comunicásela a Administración.');
    }
    try { await result(sb.from(T.solicitudes).insert(base)); }
    catch (problem) {
      if (problem.code === '23505') throw Error('Ya hay una solicitud pendiente para ese email.');
      throw problem;
    }
  }

  async function avisarme(actorId, feature) {
    if (context?.usuario.id !== actorId || feature !== 'eventos') throw Error('Esta opción no está disponible.');
    const { error } = await sb.from(T.intereses).insert({ funcion: feature });
    if (error && error.code !== '23505') throw error;
  }

  async function intereses() {
    const data = await result(sb.from(T.intereses).select('funcion').eq('usuario_id', context.usuario.id).eq('funcion', 'eventos'));
    return data.map(row => row.funcion);
  }

  async function cerrarSesion() {
    const { error } = await sb.auth.signOut({ scope: 'local' });
    if (error) throw error;
    localStorage.removeItem('presentar_user');
    location.replace(C.rutas.login);
  }

  window.PresentarAPI = { exigirGerencia, snapshot, cambiarEstadoLead, cambiarSeguimiento, invitar, avisarme, intereses, cerrarSesion };
})();
