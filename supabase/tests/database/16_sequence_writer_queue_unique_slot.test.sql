-- sequence_writer_queue (migration 20261215120000): WF19 is only offered a follow-up step it can
-- actually save. Any row that messages_prospect_type_active_uniq would collide with keeps the
-- step out of the queue; a failed follow-up used to slip through and loop forever.
begin;
select plan(7);

select tests.client() as client_id \gset
select tests.campaign(:'client_id', null, true) as campaign_id \gset
select tests.prospect(:'campaign_id') as p \gset
select tests.message(:'p', 'initial', 'approved') as initial \gset
select tests.sent(:'initial', now() - interval '1 day');

select ok(exists (select 1 from public.sequence_writer_queue where prospect_id = :'p' and message_type = 'follow_up_d3'),
          'With only the first email sent, follow-up 1 is queued for writing');

-- Follow-up 1 was written, approved, and then failed to send.
select tests.upfront_draft(:'p', 'follow_up_d3') as fu1 \gset
update public.messages set approval_status = 'approved', send_status = 'failed' where id = :'fu1';

select ok(not exists (select 1 from public.sequence_writer_queue where prospect_id = :'p' and message_type = 'follow_up_d3'),
          'A failed, non-rejected follow-up keeps that step out of the queue');
select throws_ok(
  format($$insert into public.messages (prospect_id, campaign_id, client_id, subject, body, message_type, approval_status, send_status)
           select id, campaign_id, client_id, 's', 'b', 'follow_up_d3', 'pending', 'not_sent' from public.prospects where id = %L$$, :'p'),
  '23505', null, 'because the unique index would refuse a second one');
select ok(exists (select 1 from public.sequence_writer_queue where prospect_id = :'p' and message_type = 'follow_up_d7'),
          'The other steps are still queued');

-- No step the queue offers collides with the unique index.
select is((select count(*)::int from public.sequence_writer_queue q
            where q.prospect_id = :'p'
              and exists (select 1 from public.messages m
                           where m.prospect_id = q.prospect_id and m.message_type = q.message_type
                             and m.approval_status <> 'rejected' and m.send_status <> 'sent')),
          0, 'Nothing queued would hit messages_prospect_type_active_uniq');

-- Rejecting the failed follow-up frees the step again.
update public.messages set approval_status = 'rejected' where id = :'fu1';
select ok(exists (select 1 from public.sequence_writer_queue where prospect_id = :'p' and message_type = 'follow_up_d3'),
          'Once the failed follow-up is rejected, the step is queued again');

-- A sent follow-up still counts as written.
select tests.upfront_draft(:'p', 'follow_up_d3') as fu1b \gset
select tests.sent(:'fu1b');
select ok(not exists (select 1 from public.sequence_writer_queue where prospect_id = :'p' and message_type = 'follow_up_d3'),
          'A sent follow-up still keeps the step out of the queue');

select * from finish();
rollback;
