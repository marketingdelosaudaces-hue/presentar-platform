# Recordatorios y sugerencias de contacto

La Agenda muestra las reuniones de las próximas 24 horas. Cada dispositivo puede recibir un aviso al comenzar la acción o con 5, 15, 30, 60 minutos o un día de anticipación. La configuración inicial es de 15 minutos y requiere el permiso del dispositivo. En iPhone, abrí la app desde la pantalla de inicio.

Las solicitudes enviadas por WhatsApp desde la tarjeta pública generan un recordatorio cuando se carga la reunión en Agenda.

En Contactos, **Completar con IA** propone empresa, cargo y sitio web para campos vacíos. La app permite editar el fragmento de notas antes de enviarlo a Cloudflare. Las sugerencias incluyen la cita de respaldo y pasan por el formulario de edición existente. El límite es de 20 consultas por cuenta y por día, con horario de Buenos Aires.

## Publicación

1. Aplicá las dos migraciones de esta actualización en el proyecto de Supabase de PresentAR. Usan las tablas que ya existen para Contactos y Agenda.
2. Desplegá `presentar-contact-tools` con verificación JWT habilitada. Desplegá `presentar-push-reminders` con `--no-verify-jwt`. El procesador de recordatorios acepta el secreto interno que usa la tarea programada.
3. Si querés habilitar la IA, configurá los secretos `CLOUDFLARE_ACCOUNT_ID` y `CLOUDFLARE_AI_TOKEN` en las Edge Functions. Creá el token en Cloudflare con los permisos de lectura y edición de Workers AI. Podés usar una cuenta sin plan pago y probar dentro de su cuota. Los recordatorios funcionan independientemente de estos secretos. [Documentación de Cloudflare](https://developers.cloudflare.com/workers-ai/get-started/rest-api/)
4. Ejecutá `presentar-push-cron.sql` en el editor SQL del proyecto. Crea la tarea por minuto. Las claves de notificaciones se generan en Supabase al consultar la configuración desde una cuenta Pro y quedan en una tabla con acceso de servicio.
5. Publicá el frontend actualizado de `app.presentarstudio.com`, incluida la aplicación instalable. Entrá con una cuenta Pro, abrí **Mi perfil → Recordatorios**, activalos y tocá **Enviar prueba**. Después agendá una reunión próxima y verificá la recepción con la app cerrada. Probá **Completar con IA** con un contacto de prueba y una nota que mencione su empresa.

Para pausar el envío automático, ejecutá `select cron.unschedule('presentar-push-reminders');`. Para reactivarlo, ejecutá nuevamente `presentar-push-cron.sql`.
