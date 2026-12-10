-- Saved people, one tap rebook, £45 service fees, Wise as a pay method,
-- and referral codes.
-- Rewards are tracked for the team. They are not taken off Stripe automatically.
-- £10 for both people becomes ready only when the new client's first job
-- is completed and paid. One reward per new client. No self referral.
-- Safe to re-run.

begin;

-- ---------- 1. People the client looks after in Zimbabwe ----------
create table if not exists public.saved_people (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references public.profiles(id) on delete cascade,
  name text not null,
  relationship text,
  phone text,
  town text,
  notes text,
  usual_service text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists saved_people_client_idx on public.saved_people (client_id);

alter table public.saved_people enable row level security;

drop policy if exists "Clients read own people" on public.saved_people;
create policy "Clients read own people" on public.saved_people
  for select using (client_id = auth.uid() or public.is_admin());

drop policy if exists "Clients insert own people" on public.saved_people;
create policy "Clients insert own people" on public.saved_people
  for insert with check (client_id = auth.uid() or public.is_admin());

drop policy if exists "Clients update own people" on public.saved_people;
create policy "Clients update own people" on public.saved_people
  for update using (client_id = auth.uid() or public.is_admin())
  with check (client_id = auth.uid() or public.is_admin());

drop policy if exists "Clients delete own people" on public.saved_people;
create policy "Clients delete own people" on public.saved_people
  for delete using (client_id = auth.uid() or public.is_admin());

create or replace function public.prepare_saved_person()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if public.is_service_role() or public.is_admin() then
    new.updated_at := now();
    return new;
  end if;
  if tg_op = 'INSERT' then
    new.client_id := auth.uid();
  else
    new.client_id := old.client_id;
  end if;
  new.updated_at := now();
  return new;
end $$;

drop trigger if exists trg_prepare_saved_person on public.saved_people;
create trigger trg_prepare_saved_person before insert or update on public.saved_people
  for each row execute function public.prepare_saved_person();

-- ---------- 2. Requests remember the person, and proof is a separate step ----------
alter table public.requests add column if not exists person_id uuid references public.saved_people(id) on delete set null;
alter table public.requests add column if not exists person_name text;
alter table public.requests add column if not exists person_phone text;
alter table public.requests add column if not exists person_relationship text;
alter table public.requests add column if not exists proof_sent_at timestamptz;

-- Fixed price help is a £45 service fee. Extra costs stay outside this fee.
update public.services
set base_fee = 45,
    fee_note = '£45 service fee. Any extra costs are agreed with you before the job goes ahead.',
    updated_at = now()
where id in ('property', 'land', 'family', 'errand', 'shopping', 'documents', 'urgent', 'funeral');

update public.services
set fee_note = '£45 service fee. Official or additional fees are extra and agreed with you before the job goes ahead.',
    updated_at = now()
where id = 'documents';

update public.services
set fee_note = '£45 service fee. The cost of goods is extra and agreed with you before the job goes ahead.',
    updated_at = now()
where id = 'shopping';

-- ---------- 3. New requests: allow Wise as well as card, bank and PayPal ----------
create or replace function public.prepare_new_request()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_fee numeric;
begin
  new.payment_ref := 'DD-' || upper(substr(replace(new.id::text, '-', ''), 1, 6));
  if public.is_service_role() or public.is_admin() then
    if new.fee is null and not public.service_is_quote(new.category) then
      new.fee := public.service_price(new.category);
    end if;
    return new;
  end if;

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
  new.proof_sent_at := null;

  if public.service_is_quote(new.category) then
    new.fee := null;
    new.pay_method := null;
    new.status := 'quote_requested';
    return new;
  end if;

  v_fee := public.service_price(new.category);
  if v_fee is null then raise exception 'That service is not available right now.'; end if;
  if coalesce(new.pay_method, '') not in ('card', 'bank', 'paypal', 'wise') then
    raise exception 'Please choose how you would like to pay.';
  end if;
  new.fee := v_fee;
  new.status := case new.pay_method when 'card' then 'pending_payment' else 'awaiting_transfer' end;
  return new;
end $$;

-- ---------- 4. Lock money, person and proof ----------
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

  if auth.uid() = old.client_id then
    new.agent_id := old.agent_id;
    new.person_id := old.person_id;
    new.person_name := old.person_name;
    new.person_phone := old.person_phone;
    new.person_relationship := old.person_relationship;
    new.proof_sent_at := old.proof_sent_at;
    if old.status = 'quoted' and new.status in ('pending_payment', 'awaiting_transfer') then
      if new.status = 'pending_payment' then
        new.pay_method := 'card';
      elsif coalesce(new.pay_method, '') not in ('bank', 'paypal', 'wise') then
        new.pay_method := 'bank';
      end if;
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

  -- Agents
  new.pay_method := old.pay_method;
  new.title := old.title; new.description := old.description;
  new.city := old.city; new.country := old.country;
  new.person_id := old.person_id;
  new.person_name := old.person_name;
  new.person_phone := old.person_phone;
  new.person_relationship := old.person_relationship;
  if new.proof_sent_at is distinct from old.proof_sent_at then
    if old.proof_sent_at is not null or coalesce(new.status, old.status) <> 'completed' then
      new.proof_sent_at := old.proof_sent_at;
    else
      new.proof_sent_at := now();
    end if;
  end if;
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

-- ---------- 5. Referral codes ----------
alter table public.profiles add column if not exists referral_code text;
create unique index if not exists profiles_referral_code_key
  on public.profiles (referral_code) where referral_code is not null;

create or replace function public.lock_referral_code()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if public.is_service_role() or public.is_admin() then
    return new;
  end if;
  if tg_op = 'UPDATE' then
    new.referral_code := coalesce(old.referral_code, new.referral_code);
  end if;
  return new;
end $$;

drop trigger if exists trg_lock_referral_code on public.profiles;
create trigger trg_lock_referral_code before update on public.profiles
  for each row execute function public.lock_referral_code();

create or replace function public.ensure_referral_code()
returns text language plpgsql security definer set search_path = public as $$
declare
  v_existing text;
  v_name text;
  v_first text;
  v_code text;
  i int;
begin
  if auth.uid() is null then
    raise exception 'Please sign in again.';
  end if;
  select referral_code, full_name into v_existing, v_name
  from public.profiles where id = auth.uid();
  if v_existing is not null and v_existing <> '' then
    return v_existing;
  end if;
  v_first := upper(regexp_replace(split_part(coalesce(nullif(trim(v_name), ''), 'Friend'), ' ', 1), '[^A-Za-z]', '', 'g'));
  if v_first is null or v_first = '' then
    v_first := 'FRIEND';
  end if;
  for i in 1..25 loop
    v_code := v_first || lpad((floor(random() * 100))::int::text, 2, '0');
    begin
      update public.profiles
      set referral_code = v_code
      where id = auth.uid() and referral_code is null;
      if found then
        return v_code;
      end if;
      select referral_code into v_existing from public.profiles where id = auth.uid();
      if v_existing is not null then
        return v_existing;
      end if;
    exception when unique_violation then
      null;
    end;
  end loop;
  raise exception 'We could not create a referral code. Please try again.';
end $$;

create table if not exists public.referrals (
  id uuid primary key default gen_random_uuid(),
  referrer_id uuid not null references public.profiles(id) on delete cascade,
  referred_id uuid not null references public.profiles(id) on delete cascade,
  code text not null,
  request_id uuid references public.requests(id) on delete set null,
  status text not null default 'pending',
  reward_gbp numeric not null default 10,
  referrer_name text,
  referred_name text,
  created_at timestamptz not null default now(),
  ready_at timestamptz,
  rewarded_at timestamptz,
  constraint referrals_no_self check (referrer_id <> referred_id),
  constraint referrals_status_check check (status in ('pending', 'ready', 'rewarded'))
);

create unique index if not exists referrals_one_new_client on public.referrals (referred_id);

alter table public.referrals enable row level security;

drop policy if exists "Read own referrals" on public.referrals;
create policy "Read own referrals" on public.referrals
  for select using (public.is_admin() or referrer_id = auth.uid() or referred_id = auth.uid());

drop policy if exists "Admin updates referrals" on public.referrals;
create policy "Admin updates referrals" on public.referrals
  for update using (public.is_admin()) with check (public.is_admin());

create or replace function public.redeem_referral_code(p_code text, p_request_id uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_code text := upper(regexp_replace(coalesce(p_code, ''), '[^A-Za-z0-9]', '', 'g'));
  v_referrer uuid;
  v_referrer_name text;
  v_referred_name text;
  v_request public.requests%rowtype;
  v_row public.referrals%rowtype;
begin
  if auth.uid() is null then
    raise exception 'Please sign in again.';
  end if;
  if v_code = '' then
    raise exception 'Enter your friend''s code.';
  end if;

  select * into v_request from public.requests where id = p_request_id;
  if v_request.id is null or v_request.client_id is distinct from auth.uid() then
    raise exception 'We could not find that booking.';
  end if;
  if v_request.paid_at is not null then
    raise exception 'A friend''s code has to be entered before you pay.';
  end if;
  if exists (
    select 1 from public.requests r
    where r.client_id = auth.uid()
      and r.paid_at is not null
      and r.id <> p_request_id
  ) then
    raise exception 'A friend''s code can only be used before your first paid job.';
  end if;

  select id, full_name into v_referrer, v_referrer_name
  from public.profiles where referral_code = v_code;
  if v_referrer is null then
    raise exception 'That code is not recognised.';
  end if;
  if v_referrer = auth.uid() then
    raise exception 'You cannot use your own code.';
  end if;

  select full_name into v_referred_name from public.profiles where id = auth.uid();

  if exists (select 1 from public.referrals where referred_id = auth.uid() and status <> 'pending') then
    raise exception 'A referral is already saved on your account.';
  end if;

  insert into public.referrals as r (
    referrer_id, referred_id, code, request_id, status, reward_gbp, referrer_name, referred_name
  ) values (
    v_referrer, auth.uid(), v_code, p_request_id, 'pending', 10, v_referrer_name, v_referred_name
  )
  on conflict (referred_id) do update set
    referrer_id = excluded.referrer_id,
    code = excluded.code,
    request_id = excluded.request_id,
    referrer_name = excluded.referrer_name,
    referred_name = excluded.referred_name
  where r.status = 'pending'
  returning * into v_row;
  if not found then
    raise exception 'A referral is already saved on your account.';
  end if;

  return jsonb_build_object(
    'id', v_row.id,
    'code', v_row.code,
    'status', v_row.status,
    'referrer_name', v_row.referrer_name,
    'reward_gbp', v_row.reward_gbp
  );
end $$;

create or replace function public.mark_referral_ready()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.status = 'completed' and new.paid_at is not null
     and (old.status is distinct from 'completed' or old.paid_at is null)
     and not exists (
       select 1 from public.requests r
       where r.client_id = new.client_id
         and r.id <> new.id
         and r.status = 'completed'
         and r.paid_at is not null
     )
  then
    update public.referrals
    set status = 'ready',
        ready_at = now(),
        request_id = new.id
    where referred_id = new.client_id
      and status = 'pending';
  end if;
  return new;
end $$;

drop trigger if exists trg_referral_ready on public.requests;
create trigger trg_referral_ready after update on public.requests
  for each row execute function public.mark_referral_ready();

grant select, insert, update, delete on public.saved_people to authenticated;
grant select, update on public.referrals to authenticated;
grant execute on function public.ensure_referral_code() to authenticated;
grant execute on function public.redeem_referral_code(text, uuid) to authenticated;

commit;
