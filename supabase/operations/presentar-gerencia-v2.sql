-- Columna opcional para el interés del contacto. La consulta de agenda
-- está en 20261211045336_presentar_gerencia_solo_consulta.sql.
alter table public.contactos add column if not exists interes text
    check (char_length(interes) <= 250);
