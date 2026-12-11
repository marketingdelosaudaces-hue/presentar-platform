(() => {
  const { company, team } = JSON.parse(document.getElementById('demo-equipo').textContent);
  const base = '/demo-empresas';
  const memoryKey = 'presentar-demo-horizonte-v1';
  const organizer = { id: 'horizonte-demo', nombre: company };
  const person = { id: 'gerencia-demo', nombre: 'Valentina' };
  const zone = 'America/Argentina/Buenos_Aires';
  const dayFormat = new Intl.DateTimeFormat('en-CA', { timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit' });
  const publicCard = slug => base + '/tarjeta?perfil=' + encodeURIComponent(slug);

  window.PRESENTAR_CONFIG = Object.freeze({
    zonaHoraria: zone,
    diasAtraso: 3,
    avancePorEstado: { Nuevo: 1, Contactado: 2, Oportunidad: 3, Ganado: 4, Perdido: 2 },
    rutas: { tarjetaPublica: publicCard, editorEquipo: () => null }
  });

  const now = new Date();
  const today = dayFormat.format(now);
  const date = (offset, hour = '10:00') => {
    const day = new Date(Date.parse(today + 'T12:00:00Z') + offset * 864e5).toISOString().slice(0, 10);
    return new Date(day + 'T' + hour + ':00-03:00').toISOString();
  };
  const dayOfWeek = new Date(today + 'T12:00:00Z').getUTCDay();
  const monday = -((dayOfWeek + 6) % 7);
  const sourceNames = ['nfc', 'qr', 'link'];

  const contacts = [
    ['Sofía Herrera', 'Punto Verde', 'Propuesta para sucursales', 'Oportunidad', -8, 0, true],
    ['Bruno Acosta', 'Estudio Álamo', 'Consulta inicial', 'Nuevo', -2, 1, true],
    ['Julia Benítez', 'Casa Cauce', 'Comparar opciones', 'Contactado', -5, 2, true],
    ['Mateo Vidal', 'Grupo Ladera', 'Ampliar el servicio', 'Oportunidad', -12, 3, true],
    ['Ariadna Silva', 'Mercado Origen', 'Evaluar un piloto', 'Ganado', -20, 0, true],
    ['Joaquín Molina', 'Taller Delta', 'Solicitó información', 'Contactado', -6, 1, false],
    ['Elena Funes', 'Nodo Creativo', 'Revisión de propuesta', 'Oportunidad', -16, 2, false],
    ['Diego Paz', 'Alto Sur', 'Presupuesto para el equipo', 'Nuevo', -1, 3, true],
    ['Marina Ortiz', 'Oficina Roble', 'Implementación inicial', 'Ganado', -25, 1, true],
    ['Lautaro Gil', 'Espacio Pasaje', 'Consulta de plazos', 'Perdido', -19, 2, false],
    ['Agustina Roca', 'Pórtico Norte', 'Presentación del servicio', 'Contactado', -10, 3, true],
    ['Iván Costa', 'Trama Estudio', 'Reunión de exploración', 'Nuevo', -3, 0, true]
  ].map(([nombre, empresa, interes, estado, offset, index, formulario], i) => ({
    id: 'cliente-' + (i + 1), usuario: team[index].id, nombre, empresa, interes, estado,
    origen: formulario ? 'Formulario de tarjeta' : 'Carga manual', fecha: date(offset),
    formulario, rawStatus: estado
  }));

  function followup(leadIndex, start, type, done = false) {
    const lead = contacts[leadIndex];
    const id = 'seguimiento-' + (leadIndex + 1) + (done ? '-hecho' : '-pendiente');
    return {
      id, leadId: lead.id, memberId: lead.usuario, type, start, duration: type === 'reunion' ? 45 : 20,
      place: type === 'reunion' ? 'Videollamada' : '',
      summary: leadIndex === 0
        ? 'Sofía quiere empezar por dos sucursales. Pidió una propuesta con plazos y opciones de implementación.'
        : done ? 'Se revisaron los objetivos y quedó acordado el siguiente paso.' : '',
      specs: leadIndex === 0 ? [{ k: 'Alcance', v: 'Dos sucursales' }, { k: 'Modalidad', v: 'Implementación por etapas' }] : [],
      topics: leadIndex === 0 ? ['Confirmar fechas', 'Revisar opciones con el equipo del cliente'] : [],
      next: leadIndex === 0 ? 'Enviar la propuesta con dos alternativas.' : 'Confirmar el próximo contacto.',
      done, version: start, completedAt: done ? start : null, eventAt: done ? start : null
    };
  }

  function initial() {
    return {
      day: today,
      contacts,
      follows: [
        followup(0, date(0, '15:00'), 'reunion'),
        followup(1, date(0, '16:00'), 'llamada'),
        followup(2, date(monday + 2, '11:00'), 'llamada'),
        followup(3, date(monday + 3, '14:00'), 'reunion'),
        followup(4, date(monday, '10:00'), 'reunion', true),
        followup(5, date(Math.min(-1, monday + 1), '13:00'), 'email', true),
        followup(6, date(monday + 4, '10:00'), 'reunion'),
        followup(7, date(1, '10:00'), 'whatsapp'),
        followup(8, date(Math.min(-1, monday + 2), '15:00'), 'llamada', true),
        followup(10, date(monday + 4, '16:00'), 'llamada'),
        followup(11, date(monday + 5, '11:00'), 'email'),
        followup(0, date(-2, '10:00'), 'llamada', true)
      ],
      events: false
    };
  }

  function restore() {
    try {
      const saved = JSON.parse(sessionStorage.getItem(memoryKey) || 'null');
      if (saved?.day === today && Array.isArray(saved.contacts) && Array.isArray(saved.follows)) return saved;
    } catch {}
    return initial();
  }
  const sample = restore();
  function persist() {
    try { sessionStorage.setItem(memoryKey, JSON.stringify(sample)); }
    catch {}
  }

  const interactions = [];
  for (let day = 0; day < 180; day++) {
    for (const [index, member] of team.entries()) {
      const visits = ((day * 7 + index * 3) % 10) + 1;
      for (let i = 0; i < visits; i++) {
        interactions.push({ usuario: member.id, tipo: 'visita', origen: sourceNames[(i + day + index) % 3], fecha: date(-day, '09:00') });
      }
      if ((day + index) % 5 === 0) interactions.push({ usuario: member.id, tipo: 'guardado', origen: 'qr', fecha: date(-day, '09:30') });
    }
  }

  window.PresentarAPI = Object.freeze({
    async exigirGerencia() { return { usuario: person, organizacion: organizer }; },
    async snapshot(org, start, end) {
      const records = [...sample.contacts].sort((a, b) => b.fecha.localeCompare(a.fecha));
      return {
        integrantes: team.map(member => ({ ...member, activo: true, tarjeta: { slug: member.id, cargo: member.cargo } })),
        interacciones: interactions.filter(row => {
          const at = Date.parse(row.fecha);
          return at >= start.getTime() && at < end.getTime();
        }),
        leads: records.filter(row => row.formulario),
        contactos: records.filter(row => !row.formulario),
        seguimientos: sample.follows.map(row => ({ ...row })),
        agendaAvailable: true
      };
    },
    async cambiarEstadoLead(id, label) {
      const contact = sample.contacts.find(row => row.id === id);
      if (!contact) throw Error('El cliente de prueba ya no está disponible.');
      contact.estado = label;
      contact.rawStatus = label;
      persist();
    },
    async cambiarSeguimiento(followup, operation, start) {
      const item = sample.follows.find(row => row.id === followup.id);
      if (!item) throw Error('El seguimiento de prueba ya no está disponible.');
      const version = new Date().toISOString();
      if (operation === 'reschedule') item.start = start.toISOString();
      item.done = operation === 'complete';
      item.version = version;
      item.completedAt = item.done ? version : null;
      item.eventAt = item.completedAt;
      persist();
      return version;
    },
    async invitar() {},
    async avisarme() { sample.events = true; persist(); },
    async intereses() { return sample.events ? ['eventos'] : []; },
    async cerrarSesion() {
      const response = await fetch(base + '/salir', { method: 'POST' });
      if (!response.ok) throw Error('No se pudo cerrar la demo.');
      try { sessionStorage.removeItem(memoryKey); } catch {}
      location.assign(base);
    }
  });
})();
