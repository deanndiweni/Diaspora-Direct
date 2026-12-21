-- WhatsApp and email follow ups (21 Dec 2026)
-- Adds email rows to the communication timeline, a follow ups toggle, and a
-- history table so automated reminders are not sent twice.
-- Safe to re-run.

begin;

alter table public.whatsapp_messages add column if not exists channel text not null default 'whatsapp';
alter table public.whatsapp_messages drop constraint if exists whatsapp_messages_channel_check;
alter table public.whatsapp_messages add constraint whatsapp_messages_channel_check
  check (channel in ('whatsapp', 'email'));
alter table public.whatsapp_messages add column if not exists email_to text;
alter table public.whatsapp_messages add column if not exists email_subject text;

alter table public.whatsapp_messages drop constraint if exists whatsapp_messages_origin_check;
alter table public.whatsapp_messages add constraint whatsapp_messages_origin_check
  check (origin in ('api', 'automated', 'auto_reply', 'whatsapp_business_app', 'admin', 'followup'));

alter table public.whatsapp_settings add column if not exists followups_enabled boolean not null default false;

alter table public.whatsapp_threads add column if not exists last_followup_at timestamptz;
alter table public.whatsapp_threads add column if not exists last_followup_kind text;

create table if not exists public.client_followups (
  id uuid primary key default gen_random_uuid(),
  client_id uuid references public.profiles(id) on delete set null,
  request_id uuid references public.requests(id) on delete set null,
  phone_e164 text,
  email text,
  kind text not null check (kind in ('unanswered_enquiry', 'unpaid_request', 'completed_checkin', 'manual')),
  channel text not null check (channel in ('whatsapp', 'email')),
  body text,
  created_at timestamptz not null default now()
);

create index if not exists client_followups_client_idx
  on public.client_followups (client_id, created_at desc);
create index if not exists client_followups_request_idx
  on public.client_followups (request_id, kind, created_at desc);
create index if not exists client_followups_phone_idx
  on public.client_followups (phone_e164, kind, created_at desc);

alter table public.client_followups enable row level security;
drop policy if exists "Admins read client follow ups" on public.client_followups;
create policy "Admins read client follow ups" on public.client_followups
  for select using (public.is_admin());

commit;
