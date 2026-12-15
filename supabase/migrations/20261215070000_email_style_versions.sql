-- Per-client email style (docs/EMAIL_STYLE_UI_PLAN.md, Phase 1: backend).
--
-- A client's style is stored as structured fields, never as a chat log. The chat screen fills
-- them through the wizard-ai "style" action; the n8n writers (WF2, WF19, WF5) read the active
-- version and add one shared "Client style" block to their prompts. Every save is a new
-- version, so a client can go back to an earlier one. No active version means the default
-- prompts, exactly as before this feature.
--
-- Our locked rules (real facts only, subject rules, footer and unsubscribe, language) stay in
-- the shared prompt and in code. A style only sets tone, angle, offer, ask, length and sign-off.

create table if not exists public.email_style_versions (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references public.clients(id) on delete cascade,
  version integer not null,
  sender_name text,
  style_prompt text not null default '',
  offer text,
  ask_type text not null default 'reply'
    check (ask_type in ('reply', 'call', 'meeting', 'link', 'other')),
  ask_value text,
  length text not null default 'standard' check (length in ('short', 'standard', 'long')),
  example_email text,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  is_active boolean not null default false,
  constraint email_style_versions_client_version_uniq unique (client_id, version),
  constraint email_style_versions_sender_len check (sender_name is null or char_length(sender_name) <= 40),
  constraint email_style_versions_prompt_len check (char_length(style_prompt) <= 4000),
  constraint email_style_versions_offer_len check (offer is null or char_length(offer) <= 300),
  constraint email_style_versions_ask_len check (ask_value is null or char_length(ask_value) <= 300),
  constraint email_style_versions_example_len check (example_email is null or char_length(example_email) <= 4000)
);

create unique index if not exists email_style_versions_one_active
  on public.email_style_versions (client_id) where is_active;

alter table public.email_style_versions enable row level security;

drop policy if exists admin_all_email_style_versions on public.email_style_versions;
create policy admin_all_email_style_versions on public.email_style_versions
  for all using (public.is_admin()) with check (public.is_admin());

drop policy if exists client_read_email_style_versions on public.email_style_versions;
create policy client_read_email_style_versions on public.email_style_versions
  for select using (client_id = public.current_client_id() or client_id = public.impersonating_client_id());
-- Clients write only through save/activate/reset below, which check permission themselves.

alter table public.messages
  add column if not exists style_version_id uuid references public.email_style_versions(id) on delete set null;

-- The active style for a client, or null. Used by the sign-off trigger and by n8n.
create or replace function public.active_email_style(p_client_id uuid)
returns public.email_style_versions
language sql stable security definer set search_path = public as $$
  select * from public.email_style_versions where client_id = p_client_id and is_active limit 1;
$$;

-- Who may change a client's style: admins (not while viewing as a client), the backend,
-- or the client themselves. Same rule as save_client_icp.
create or replace function public.can_edit_email_style(p_client_id uuid)
returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(public.is_admin() or public.is_trusted_backend()
                  or (p_client_id is not null and p_client_id = public.current_client_id()), false);
$$;

create or replace function public.get_email_style(p_client_id uuid)
returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.can_manage_client(p_client_id) then
    return jsonb_build_object('ok', false, 'error', 'not_permitted');
  end if;
  return jsonb_build_object(
    'ok', true,
    'can_edit', public.can_edit_email_style(p_client_id),
    'active', (select to_jsonb(v) from public.email_style_versions v
                where v.client_id = p_client_id and v.is_active),
    'versions', coalesce((select jsonb_agg(jsonb_build_object(
                    'id', v.id, 'version', v.version, 'sender_name', v.sender_name,
                    'created_at', v.created_at, 'is_active', v.is_active) order by v.version desc)
                  from public.email_style_versions v where v.client_id = p_client_id), '[]'::jsonb));
end; $$;

-- Saves a new version and makes it the active one. p_style keys: sender_name, style_prompt,
-- offer, ask_type, ask_value, length, example_email. Unknown keys are refused.
create or replace function public.save_email_style(p_client_id uuid, p_style jsonb)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_key text;
  v_allowed text[] := array['sender_name','style_prompt','offer','ask_type','ask_value','length','example_email'];
  v_next integer;
  v_row public.email_style_versions;
begin
  if not public.can_edit_email_style(p_client_id) then
    return jsonb_build_object('ok', false, 'error', 'not_permitted');
  end if;
  if p_style is null or jsonb_typeof(p_style) <> 'object' then
    return jsonb_build_object('ok', false, 'error', 'style_must_be_object');
  end if;
  for v_key in select jsonb_object_keys(p_style) loop
    if not (v_key = any(v_allowed)) then
      return jsonb_build_object('ok', false, 'error', 'unknown_field', 'field', v_key);
    end if;
  end loop;

  -- One save at a time per client, so two quick saves cannot both take the same version number.
  perform pg_advisory_xact_lock(hashtext('email_style:' || p_client_id::text));
  select coalesce(max(version), 0) + 1 into v_next from public.email_style_versions where client_id = p_client_id;
  update public.email_style_versions set is_active = false where client_id = p_client_id and is_active;

  insert into public.email_style_versions
    (client_id, version, sender_name, style_prompt, offer, ask_type, ask_value, length, example_email, created_by, is_active)
  values (
    p_client_id, v_next,
    nullif(btrim(p_style->>'sender_name'), ''),
    coalesce(btrim(p_style->>'style_prompt'), ''),
    nullif(btrim(p_style->>'offer'), ''),
    coalesce(nullif(p_style->>'ask_type', ''), 'reply'),
    nullif(btrim(p_style->>'ask_value'), ''),
    coalesce(nullif(p_style->>'length', ''), 'standard'),
    nullif(btrim(p_style->>'example_email'), ''),
    (select id from public.profiles where id = auth.uid()),
    true)
  returning * into v_row;

  return jsonb_build_object('ok', true, 'style', to_jsonb(v_row));
exception
  when check_violation then
    return jsonb_build_object('ok', false, 'error', 'invalid_value', 'detail', sqlerrm);
end; $$;

-- Makes an earlier version the active one again.
create or replace function public.activate_email_style(p_client_id uuid, p_version_id uuid)
returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  if not public.can_edit_email_style(p_client_id) then
    return jsonb_build_object('ok', false, 'error', 'not_permitted');
  end if;
  if not exists (select 1 from public.email_style_versions where id = p_version_id and client_id = p_client_id) then
    return jsonb_build_object('ok', false, 'error', 'version_not_found');
  end if;
  perform pg_advisory_xact_lock(hashtext('email_style:' || p_client_id::text));
  update public.email_style_versions set is_active = false where client_id = p_client_id and is_active;
  update public.email_style_versions set is_active = true where id = p_version_id;
  return jsonb_build_object('ok', true);
end; $$;

-- Back to the default prompts. Versions are kept, so the client can switch back later.
create or replace function public.reset_email_style(p_client_id uuid)
returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  if not public.can_edit_email_style(p_client_id) then
    return jsonb_build_object('ok', false, 'error', 'not_permitted');
  end if;
  update public.email_style_versions set is_active = false where client_id = p_client_id and is_active;
  return jsonb_build_object('ok', true);
end; $$;

revoke all on function public.active_email_style(uuid) from public, anon;
revoke all on function public.can_edit_email_style(uuid) from public, anon;
revoke all on function public.get_email_style(uuid) from public, anon;
revoke all on function public.save_email_style(uuid, jsonb) from public, anon;
revoke all on function public.activate_email_style(uuid, uuid) from public, anon;
revoke all on function public.reset_email_style(uuid) from public, anon;
grant execute on function public.active_email_style(uuid) to authenticated, service_role;
grant execute on function public.can_edit_email_style(uuid) to authenticated, service_role;
grant execute on function public.get_email_style(uuid) to authenticated, service_role;
grant execute on function public.save_email_style(uuid, jsonb) to authenticated, service_role;
grant execute on function public.activate_email_style(uuid, uuid) to authenticated, service_role;
grant execute on function public.reset_email_style(uuid) to authenticated, service_role;

-- The sign-off name now comes from the active style first, then the client's representative.
create or replace function public.messages_ensure_sign_off_name()
returns trigger
language plpgsql security definer set search_path = public as $$
declare v_rep text; v_business text;
begin
  if new.body is null or coalesce(new.channel, 'email') <> 'email' then return new; end if;
  select coalesce(nullif(btrim(s.sender_name), ''), cl.representative_name), cl.business_name
    into v_rep, v_business
    from public.clients cl
    left join public.email_style_versions s on s.client_id = cl.id and s.is_active
   where cl.id = new.client_id;
  new.body := public.ensure_sign_off_name(new.body, v_rep, v_business);
  return new;
end; $$;

-- PostKing's interim rules (n8n/code/postking-interim-style.js, from 2026-12-15) become
-- their version 1, so nothing changes for them when the writers switch to the shared block.
insert into public.email_style_versions
  (client_id, version, sender_name, style_prompt, offer, ask_type, ask_value, length, example_email, is_active)
select 'a89e206c-9359-43b4-8249-581537f37a02', 1, 'Nat',
$prompt$Open with one sentence about the recipient's business, built only from verified research, or from their name, type and town when there is none. Then their problem and the benefit: marketing takes time and freelancers cost a lot, so PostKing keeps their social media posting going and more people visit their website. Say it in plain words; do not describe the software. Never open with PostKing or what it builds. No links, no praise, no hype, no jargon. Sign off "Best," then the sender name, then the company name, each on its own line.
First email: greeting, three short paragraphs, sign-off; 65 to 95 words.
Follow-ups: 2 or 3 short sentences about their problem, reminding them of the free audit.
Subject: lowercase, 3 to 6 words, about the recipient's business, never about what PostKing sells.$prompt$,
  'A free 30-minute audit with a marketing expert', 'reply', 'interested', 'short',
$example$Hello,

Breathe Pilates in Ooltewah is not posting on any social media yet.

Running a Pilates studio leaves little time for marketing, and freelancers cost a lot. We keep your social media posting going, so more people find and visit your website.

We would like to offer you a free 30-minute audit with a marketing expert. Just reply "interested".

Best,
Nat
PostKing$example$,
  true
where exists (select 1 from public.clients where id = 'a89e206c-9359-43b4-8249-581537f37a02')
  and not exists (select 1 from public.email_style_versions where client_id = 'a89e206c-9359-43b4-8249-581537f37a02');
