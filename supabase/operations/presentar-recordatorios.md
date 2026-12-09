# Recordatorios de Agenda

La Agenda muestra las reuniones de las próximas 24 horas. Cada dispositivo puede recibir un aviso al comenzar la acción o con 5, 15, 30, 60 minutos o un día de anticipación. La configuración inicial es de 15 minutos y requiere el permiso del dispositivo. En iPhone, abrí la app desde la pantalla de inicio.

En **Mi perfil → Recordatorios** podés elegir que los avisos de llamada muestren el nombre del contacto. Esta preferencia es por dispositivo y se guarda con **Guardar preferencias**.

Las solicitudes enviadas por WhatsApp desde la tarjeta pública generan un recordatorio cuando se carga la reunión en Agenda.

El titular puede activar **Avisar cuando alguien complete el formulario de mi tarjeta** en Mi perfil → Recordatorios. La preferencia es por dispositivo. Los avisos de formulario abren la ficha y omiten los datos del contacto en el texto de la notificación.

## Publicación

1. Aplicá la migración de avisos de esta actualización en el proyecto de Supabase de PresentAR. Usa las tablas que ya existen para Contactos y Agenda.
2. Desplegá `presentar-contact-tools` con verificación JWT habilitada. Desplegá `presentar-push-reminders` con `--no-verify-jwt`. El procesador de recordatorios acepta el secreto interno que usa la tarea programada.
3. Ejecutá `presentar-push-cron.sql` en el editor SQL del proyecto. Crea la tarea por minuto. Las claves de notificaciones se generan en Supabase al consultar la configuración desde una cuenta Pro y quedan en una tabla con acceso de servicio.
4. Publicá el frontend actualizado de `app.presentarstudio.com`, incluida la aplicación instalable. Entrá con una cuenta Pro, abrí **Mi perfil → Recordatorios**, activalos y tocá **Enviar prueba**. Después agendá una reunión próxima y verificá la recepción con la app cerrada.

Para pausar el envío automático, ejecutá `select cron.unschedule('presentar-push-reminders');`. Para reactivarlo, ejecutá nuevamente `presentar-push-cron.sql`.
