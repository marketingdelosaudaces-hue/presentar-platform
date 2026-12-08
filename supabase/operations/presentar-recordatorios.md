# Recordatorios de Agenda

La Agenda muestra las reuniones de las próximas 24 horas. Cada dispositivo puede recibir un aviso al comenzar la acción o con 5, 15, 30, 60 minutos o un día de anticipación. La configuración inicial es de 15 minutos y requiere el permiso del dispositivo. En iPhone, abrí la app desde la pantalla de inicio.

Las solicitudes enviadas por WhatsApp desde la tarjeta pública generan un recordatorio cuando se carga la reunión en Agenda.

Los titulares pueden activar **Avisar cuando alguien complete el formulario de mi tarjeta** en cada dispositivo. El aviso se pone en cola después de guardar el contacto y, al tocarlo, abre su ficha. La tarea revisa los envíos cada minuto.

## Publicación

1. Aplicá las migraciones de avisos pendientes en el proyecto de Supabase de PresentAR. Usan las tablas de Contactos y Agenda, y agregan el guardado del formulario público con su aviso opcional.
2. Desplegá `presentar-contact-tools` con verificación JWT habilitada. Desplegá `presentar-push-reminders` con `--no-verify-jwt`. El procesador de recordatorios acepta el secreto interno que usa la tarea programada.
3. Para una instalación nueva, ejecutá `presentar-push-cron.sql` en el editor SQL. Si la tarea ya existe, la migración actualiza su función y conserva la programación. Las claves de notificaciones se generan en Supabase al consultar la configuración desde una cuenta Pro y quedan en una tabla con acceso de servicio.
4. Publicá el frontend actualizado de `app.presentarstudio.com`, incluida la aplicación instalable. Entrá con una cuenta Pro, abrí **Mi perfil → Recordatorios**, activalos y tocá **Enviar prueba**. Después agendá una reunión próxima y verificá la recepción con la app cerrada. Para probar el formulario, activá su opción, guardá las preferencias y enviá un contacto ficticio desde la tarjeta pública.

Para pausar el envío automático, ejecutá `select cron.unschedule('presentar-push-reminders');`. Para reactivarlo, ejecutá nuevamente `presentar-push-cron.sql`.
