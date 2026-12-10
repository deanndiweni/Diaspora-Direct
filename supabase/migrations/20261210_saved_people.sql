-- Saved people for one tap rebooking.
-- A client keeps the people they look after in Zimbabwe, and the usual
-- service for each of them. A request can point at one of those people.
-- Safe to re-run.

begin;

create table if not exists public.saved_people (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references public.profiles(id) on delete cascade,
  full_name text not null check (char_length(btrim(full_name)) between 1 and 120),
  relationship text not null default '',
  phone text not null default '',
  town text not null default '',
  notes text not null default '',
  usual_service text references public.services(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists saved_people_client_idx
  on public.saved_people (client_id, updated_at desc);

alter table public.requests
  add column if not exists person_id uuid references public.saved_people(id) on delete set null;

create index if not exists requests_person_idx on public.requests (person_id);

create or replace function public.touch_saved_person()
returns trigger
language plpgsql
as $$
begin
  new.updated_at := now();
  return new;
end $$;

drop trigger if exists trg_touch_saved_person on public.saved_people;
create trigger trg_touch_saved_person
  before update on public.saved_people
  for each row execute function public.touch_saved_person();

alter table public.saved_people enable row level security;

drop policy if exists "Clients read own people" on public.saved_people;
create policy "Clients read own people" on public.saved_people
  for select using (client_id = auth.uid() or public.is_admin());

drop policy if exists "Clients add own people" on public.saved_people;
create policy "Clients add own people" on public.saved_people
  for insert with check (client_id = auth.uid());

drop policy if exists "Clients update own people" on public.saved_people;
create policy "Clients update own people" on public.saved_people
  for update using (client_id = auth.uid()) with check (client_id = auth.uid());

drop policy if exists "Clients delete own people" on public.saved_people;
create policy "Clients delete own people" on public.saved_people
  for delete using (client_id = auth.uid());

grant select, insert, update, delete on public.saved_people to authenticated;

-- Document collection: the charged amount stays the service fee from this
-- table. Official or additional fees are not folded into that number.
update public.services
set fee_note = '£45 service fee. Official or additional fees are extra, and only if they apply.',
    updated_at = now()
where id = 'documents';

-- New requests may name one of the client's own people. The fee is still
-- decided here, never by the app.
create or replace function public.prepare_new_request()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_fee numeric;
begin
  new.payment_ref := 'DD-' || upper(substr(replace(new.id::text, '-', ''), 1, 6));
  if public.is_service_role() or public.is_admin() then
    if new.fee is null and not public.service_is_quote(new.category) then
      new.fee := public.service_price(new.category);
    end if;
  else
    new.client_id := auth.uid();
    new.agent_id := null;
    new.agent_fee := null;
    new.completed_at := null;
    new.paid_out_at := null;
    new.paid_at := null;
    new.stripe_session_id := null;
    new.acknowledged_at := null;
    new.quote_note := null;
    new.quoted_at := null;
  end if;

  if new.person_id is not null and not exists (
    select 1 from public.saved_people p
    where p.id = new.person_id and p.client_id = new.client_id
  ) then
    raise exception 'Please choose someone saved on your own list.';
  end if;

  if public.is_service_role() or public.is_admin() then
    return new;
  end if;

  if public.service_is_quote(new.category) then
    new.fee := null;
    new.pay_method := null;
    new.status := 'quote_requested';
    return new;
  end if;

  v_fee := public.service_price(new.category);
  if v_fee is null then raise exception 'That service is not available right now.'; end if;
  if coalesce(new.pay_method, '') not in ('card', 'bank', 'paypal') then
    raise exception 'Please choose card or bank transfer.';
  end if;
  new.fee := v_fee;
  new.status := case new.pay_method when 'card' then 'pending_payment' else 'awaiting_transfer' end;
  return new;
end $$;

-- Clients and agents cannot retarget a request onto a different person.
create or replace function public.lock_request_money()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if public.is_service_role() or public.is_admin() then
    if new.status = 'completed' and old.status is distinct from 'completed' and new.completed_at is null then
      new.completed_at := now();
    end if;
    if new.status = 'quoted' and old.status is distinct from 'quoted' then
      if new.fee is null or new.fee <= 0 then raise exception 'Set a price before sending the quote.'; end if;
      new.quoted_at := now();
    end if;
    return new;
  end if;

  new.fee := old.fee; new.client_id := old.client_id; new.agent_fee := old.agent_fee;
  new.paid_out_at := old.paid_out_at; new.category := old.category;
  new.paid_at := old.paid_at; new.payment_ref := old.payment_ref;
  new.stripe_session_id := old.stripe_session_id; new.acknowledged_at := old.acknowledged_at;
  new.completed_at := old.completed_at;
  new.quote_note := old.quote_note; new.quoted_at := old.quoted_at;
  new.person_id := old.person_id;

  if auth.uid() = old.client_id then
    new.agent_id := old.agent_id;
    if old.status = 'quoted' and new.status in ('pending_payment', 'awaiting_transfer') then
      if new.status = 'pending_payment' then new.pay_method := 'card'; else new.pay_method := 'bank'; end if;
      return new;
    end if;
    new.pay_method := old.pay_method;
    if new.status is distinct from old.status and not (
         (old.status = 'awaiting_transfer' and new.status = 'payment_review')
      or (old.status in ('pending_payment', 'awaiting_transfer', 'quote_requested', 'quoted') and new.status = 'cancelled')
      or (old.status in ('pending_payment', 'awaiting_transfer') and new.status = 'quoted' and old.quoted_at is not null)
    ) then
      raise exception 'Only Diaspora Direct can change the status of this request.';
    end if;
    return new;
  end if;

  new.pay_method := old.pay_method;
  new.title := old.title; new.description := old.description;
  new.city := old.city; new.country := old.country;
  if new.status is distinct from old.status then
    if not (
         (old.status = 'requested' and new.status = 'assigned')
      or (old.status = 'assigned' and new.status = 'in_progress')
      or (old.status = 'in_progress' and new.status = 'completed')
    ) then
      raise exception 'That status change is not allowed.';
    end if;
    if new.status = 'completed' then new.completed_at := now(); end if;
  end if;
  return new;
end $$;

commit;
