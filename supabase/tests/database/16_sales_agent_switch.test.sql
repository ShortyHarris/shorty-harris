-- Sales agent switch (migration sales_agent_switch): only an admin can turn it on or off, the
-- moment it goes on is stamped, it starts in auto_safe (sends by itself when sure), and the thread check used by
-- gmail-client only allows threads Shorty Harris sent to that client's own hot leads.
begin;
select plan(13);

select tests.user(null, 'admin') as admin_user \gset

select tests.client() as client_a \gset
select tests.user(:'client_a') as user_a \gset
select tests.campaign(:'client_a') as campaign_a \gset
select tests.prospect(:'campaign_a') as prospect_a \gset
select tests.message(:'prospect_a') as msg_a \gset

select tests.client('CZ', 'Europe/Prague', true, 'Client B') as client_b \gset
select tests.campaign(:'client_b') as campaign_b \gset
select tests.prospect(:'campaign_b') as prospect_b \gset
select tests.message(:'prospect_b') as msg_b \gset

-- Both outreach emails were sent, each in its own Gmail thread.
select tests.sent(:'msg_a');
select tests.sent(:'msg_b');
update public.messages set gmail_thread_id = 'thread-a' where id = :'msg_a';
update public.messages set gmail_thread_id = 'thread-b' where id = :'msg_b';

select is((select sales_agent_enabled from public.clients where id = :'client_a'), false, 'The sales agent starts off');
select is((select sales_agent_mode from public.clients where id = :'client_a'), 'auto_safe', 'and set to reply by itself when sure');

-- A client cannot turn it on for themselves (admins only for now).
select tests.claims_client(:'user_a');
set local session authorization authenticated;
update public.clients set sales_agent_enabled = true, sales_agent_mode = 'full_auto', sales_agent_booking_link = 'https://cal.com/x' where id = :'client_a';
reset session authorization;
select is((select sales_agent_enabled from public.clients where id = :'client_a'), false, 'A client cannot turn the sales agent on');
select is((select sales_agent_mode from public.clients where id = :'client_a'), 'auto_safe', 'nor change how it sends');

-- An admin can, and the moment is stamped.
select tests.claims_client(:'admin_user');
set local session authorization authenticated;
select throws_ok(format($$ update public.clients set sales_agent_enabled = true where id = %L $$, :'client_a'), '23514', null,
                 'It cannot go on without a booking link');
select throws_ok(format($$ update public.clients set sales_agent_booking_link = 'javascript:alert(1)' where id = %L $$, :'client_a'), '23514', null,
                 'The booking link must be a web link');
update public.clients set sales_agent_enabled = true, sales_agent_booking_link = 'https://cal.com/tutel/15' where id = :'client_a';
select is((select sales_agent_goal from public.clients where id = :'client_a'), 'book_meetings', 'The goal is booking meetings');
select throws_ok(format($$ update public.clients set sales_agent_mode = 'send_everything' where id = %L $$, :'client_a'), '23514', null,
                 'Only the three known send modes are allowed');
reset session authorization;
select is((select sales_agent_enabled from public.clients where id = :'client_a'), true, 'An admin can turn it on');
select isnt((select sales_agent_enabled_at from public.clients where id = :'client_a'), null, 'and the time it went on is saved');

-- Thread check: no hot lead yet, so not even client A's own thread is allowed.
select is(public.sales_agent_thread_allowed(:'client_a', 'thread-a'), false, 'A thread without a hot lead is refused');

insert into public.hot_leads (prospect_id, client_id, campaign_id, status)
values (:'prospect_a', :'client_a', :'campaign_a', 'new');

select is(public.sales_agent_thread_allowed(:'client_a', 'thread-a'), true, 'A hot lead''s own outreach thread is allowed');
select is(public.sales_agent_thread_allowed(:'client_a', 'thread-b'), false, 'Another client''s thread is refused');

select * from finish();
rollback;
