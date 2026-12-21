-- Telnyx WhatsApp Business messages (21 Dec 2026)
-- Stores inbound client and agent WhatsApp messages, automated order updates,
-- WhatsApp Business App echoes (coexistence), delivery status, enquiry threads
-- and the admin auto reply toggle.
-- Only the server (service role) writes message rows. Admins can read them
-- in the app and change the auto reply / pause flags.
-- Safe to re-run.

begin;

create table if not exists public.whatsapp_messages (
  id uuid primary key default gen_random_uuid(),
  telnyx_event_id text,
  telnyx_message_id text,
  wamid text,
  direction text not null check (direction in ('inbound', 'outbound')),
  origin text not null default 'api' check (origin in ('api', 'automated', 'auto_reply', 'whatsapp_business_app', 'admin')),
  from_number text,
  to_number text,
  body text,
  message_type text,
  status text,
  error text,
  client_id uuid references public.profiles(id) on delete set null,
  agent_id uuid references public.agents(id) on delete set null,
  request_id uuid references public.requests(id) on delete set null,
  payload jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index if not exists whatsapp_messages_event_id_uidx
  on public.whatsapp_messages (telnyx_event_id)
  where telnyx_event_id is not null;

create unique index if not exists whatsapp_messages_telnyx_id_uidx
  on public.whatsapp_messages (telnyx_message_id)
  where telnyx_message_id is not null;

create index if not exists whatsapp_messages_request_idx
  on public.whatsapp_messages (request_id, created_at);

create index if not exists whatsapp_messages_client_idx
  on public.whatsapp_messages (client_id, created_at desc);

create index if not exists whatsapp_messages_from_idx
  on public.whatsapp_messages (from_number, created_at desc);

create index if not exists whatsapp_messages_created_idx
  on public.whatsapp_messages (created_at desc);

alter table public.whatsapp_messages enable row level security;

drop policy if exists "Admins read WhatsApp messages" on public.whatsapp_messages;
create policy "Admins read WhatsApp messages" on public.whatsapp_messages
  for select using (public.is_admin());

-- One row per WhatsApp conversation, keyed by the other party's number.
create table if not exists public.whatsapp_threads (
  phone_e164 text primary key,
  client_id uuid references public.profiles(id) on delete set null,
  agent_id uuid references public.agents(id) on delete set null,
  request_id uuid references public.requests(id) on delete set null,
  auto_reply_paused boolean not null default false,
  paused_reason text,
  paused_at timestamptz,
  last_inbound_at timestamptz,
  last_outbound_at timestamptz,
  enquiry_need text,
  enquiry_city text,
  enquiry_timeline text,
  updated_at timestamptz not null default now()
);

alter table public.whatsapp_threads enable row level security;
drop policy if exists "Admins read WhatsApp threads" on public.whatsapp_threads;
create policy "Admins read WhatsApp threads" on public.whatsapp_threads
  for select using (public.is_admin());
drop policy if exists "Admins update WhatsApp threads" on public.whatsapp_threads;
create policy "Admins update WhatsApp threads" on public.whatsapp_threads
  for update using (public.is_admin()) with check (public.is_admin());

-- Global auto reply switch. Starts off. The environment variable
-- TELNYX_WHATSAPP_AUTO_REPLY_ENABLED must also be true before any reply is sent.
create table if not exists public.whatsapp_settings (
  id int primary key default 1 check (id = 1),
  auto_reply_enabled boolean not null default false,
  updated_at timestamptz not null default now()
);
insert into public.whatsapp_settings (id, auto_reply_enabled)
values (1, false)
on conflict (id) do nothing;

alter table public.whatsapp_settings enable row level security;
drop policy if exists "Admins read WhatsApp settings" on public.whatsapp_settings;
create policy "Admins read WhatsApp settings" on public.whatsapp_settings
  for select using (public.is_admin());
drop policy if exists "Admins update WhatsApp settings" on public.whatsapp_settings;
create policy "Admins update WhatsApp settings" on public.whatsapp_settings
  for update using (public.is_admin()) with check (public.is_admin());

-- New requests should notify the same way status changes already do, so the
-- client can get a WhatsApp acknowledgement when a booking or quote starts.
create or replace function public.post_request_event()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_table_name = 'requests' then
    if tg_op = 'UPDATE' and new.status is not distinct from old.status then
      return null;
    end if;
  end if;
  perform net.http_post(
    url := 'https://app.diaspora-direct.com/api/request-events',
    body := jsonb_build_object('table', tg_table_name, 'id', new.id),
    headers := jsonb_build_object('Content-Type', 'application/json')
  );
  return null;
end $$;

drop trigger if exists trg_request_created on public.requests;
create trigger trg_request_created after insert on public.requests
  for each row execute function public.post_request_event();

commit;
