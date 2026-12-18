-- Sales agent (AI closer) switch, per client. Additive: nothing existing changes behaviour.
-- NOT APPLIED YET. When it is applied, rename this file to the version the database records.
--
-- sales_agent_enabled     the on/off switch shown in Settings > Outreach (admins only for now)
-- sales_agent_enabled_at  set each time the switch goes on; the hand-off poller only passes
--                         hot leads created after this moment, so old leads are never picked up
-- sales_agent_mode        how the closer may send: auto_safe (default: it replies by itself when it
--                         is sure, and tells the owner when it is stuck), drafts_only (every reply
--                         waits for the owner), full_auto (reserved, not used).
-- sales_agent_goal        what the agent works towards. First version: book_meetings only (taking
--                         payments and sending quotes come later).
-- sales_agent_booking_link the link the agent sends when a lead is ready to book. Set in the
--                         "Turn on" dialog, prefilled from the email style's booking link.

alter table public.clients
  add column if not exists sales_agent_enabled boolean not null default false,
  add column if not exists sales_agent_enabled_at timestamptz,
  add column if not exists sales_agent_mode text not null default 'auto_safe',
  add column if not exists sales_agent_goal text not null default 'book_meetings',
  add column if not exists sales_agent_booking_link text;

alter table public.clients
  drop constraint if exists clients_sales_agent_mode_check;
alter table public.clients
  add constraint clients_sales_agent_mode_check
  check (sales_agent_mode in ('drafts_only', 'auto_safe', 'full_auto'));

alter table public.clients
  drop constraint if exists clients_sales_agent_goal_check;
alter table public.clients
  add constraint clients_sales_agent_goal_check check (sales_agent_goal in ('book_meetings'));

alter table public.clients
  drop constraint if exists clients_sales_agent_booking_link_check;
alter table public.clients
  add constraint clients_sales_agent_booking_link_check
  check (sales_agent_booking_link is null
         or (sales_agent_booking_link ~ '^https?://[^\s<>"]+$' and char_length(sales_agent_booking_link) <= 500));

-- The switch cannot be on without a booking link: it is what the agent sends.
alter table public.clients
  drop constraint if exists clients_sales_agent_needs_link_check;
alter table public.clients
  add constraint clients_sales_agent_needs_link_check
  check (not sales_agent_enabled or sales_agent_booking_link is not null);

-- Same guard as before (latest version: campaign_wizard_foundation), plus the sales agent
-- fields: only an admin can change them (for now).
create or replace function public.protect_client_admin_fields()
returns trigger
language plpgsql
as $function$
begin
  if not public.is_admin() then
    new.status := old.status;
    new.monthly_prospect_limit := old.monthly_prospect_limit;
    new.max_campaigns := old.max_campaigns;
    new.auto_approve_campaigns := old.auto_approve_campaigns;
    new.allow_generic_mailboxes := old.allow_generic_mailboxes;
    new.is_internal := old.is_internal;
    new.is_sandbox := old.is_sandbox;
    new.wizard_enabled := old.wizard_enabled;
    new.sales_agent_enabled := old.sales_agent_enabled;
    new.sales_agent_enabled_at := old.sales_agent_enabled_at;
    new.sales_agent_mode := old.sales_agent_mode;
    new.sales_agent_goal := old.sales_agent_goal;
    new.sales_agent_booking_link := old.sales_agent_booking_link;
  end if;
  return new;
end;
$function$;

-- Stamps sales_agent_enabled_at when the switch goes from off to on.
create or replace function public.stamp_sales_agent_enabled_at()
returns trigger
language plpgsql
as $function$
begin
  if new.sales_agent_enabled and not coalesce(old.sales_agent_enabled, false) then
    new.sales_agent_enabled_at := now();
  end if;
  return new;
end;
$function$;

revoke all on function public.stamp_sales_agent_enabled_at() from public, anon, authenticated;

drop trigger if exists trg_stamp_sales_agent_enabled_at on public.clients;
-- Named to run after trg_protect_client_admin_fields (triggers fire in name order).
create trigger trg_stamp_sales_agent_enabled_at
  before update of sales_agent_enabled on public.clients
  for each row execute function public.stamp_sales_agent_enabled_at();

-- True when a Gmail thread belongs to a hot lead of this client: a thread Shorty Harris itself
-- started for that client's prospect, and that prospect has a hot lead. gmail-client's sales
-- agent actions refuse every other thread. Backend only.
create or replace function public.sales_agent_thread_allowed(p_client_id uuid, p_thread_id text)
returns boolean
language sql
stable
security definer
set search_path to 'public'
as $function$
  select exists (
    select 1
    from public.messages m
    join public.hot_leads h on h.prospect_id = m.prospect_id and h.client_id = m.client_id
    where m.client_id = p_client_id
      and m.gmail_thread_id = p_thread_id
      and m.send_status = 'sent'
  );
$function$;

revoke all on function public.sales_agent_thread_allowed(uuid, text) from public, anon, authenticated;
grant execute on function public.sales_agent_thread_allowed(uuid, text) to service_role;
