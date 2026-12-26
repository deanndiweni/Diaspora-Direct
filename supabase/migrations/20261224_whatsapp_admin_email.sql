-- WhatsApp admin email throttle (24 Dec 2026)
-- Routine inbound WhatsApp messages no longer email the admin inbox.
-- These timestamps let the webhook send at most one escalation email, or one
-- opt in all message email, per conversation during the cooldown window.
-- Safe to re-run.

begin;

alter table public.whatsapp_threads add column if not exists last_admin_email_at timestamptz;
alter table public.whatsapp_threads add column if not exists last_escalation_email_at timestamptz;

commit;
