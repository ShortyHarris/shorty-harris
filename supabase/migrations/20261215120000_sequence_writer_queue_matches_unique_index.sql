-- WF19 (Sequence Writer) looped on the same prospect every 15 minutes: the queue offered
-- a follow-up step that the database would never accept, so each run paid for a Gemini call
-- and then "Save Follow Up For Approval" failed with
--   duplicate key value violates unique constraint "messages_prospect_type_active_uniq".
--
-- The cause is two different ideas of "this step already has an email":
--   messages_prospect_type_active_uniq blocks a new row while one exists with
--     approval_status <> 'rejected' and send_status <> 'sent'
--   sequence_writer_queue only treated a step as written when one existed with
--     approval_status <> 'rejected' and send_status <> 'failed'
-- So a follow-up that was approved (or pending) but failed to send was invisible to the queue,
-- yet it still holds the unique slot. The queue asked for a new draft, the insert was refused,
-- and the same row came back next run, forever.
--
-- The queue now treats any non-rejected follow-up of that step as written, whatever its send
-- status. That covers every row the index blocks (all non-rejected, unsent rows, failed
-- included) plus sent ones (already excluded before). A failed follow-up is no longer
-- rewritten here: it has to be retried or rejected first, which is also what the index
-- already required. Rejecting it frees the step and the queue picks it up again.
--
-- Only the follow-up check changes; columns and everything else are as in
-- 20261104122305_sequence_writer_queue_respect_pause.
create or replace view public.sequence_writer_queue as
  select p.id as prospect_id, p.client_id, p.campaign_id, p.business_name,
         p.category, p.contact_name, p.unsubscribe_token,
         s.step as message_type, s.day_label
  from (prospects p
        join campaigns c
          on c.id = p.campaign_id and c.upfront_sequence = true and c.status = 'active')
       cross join (values ('follow_up_d3', 3), ('follow_up_d7', 7), ('follow_up_d14', 14))
         s(step, day_label)
  where coalesce(p.is_sandbox, false) = false
    and coalesce(p.sequence_paused, false) = false
    and coalesce(p.followups_stopped, false) = false
    and p.pipeline_status <> all (array['replied','hot_lead','won','lost','called','bounced','generation_failed','new','generating'])
    and exists (select 1 from messages i
                 where i.prospect_id = p.id and i.message_type = 'initial'
                   and i.approval_status <> 'rejected' and i.send_status <> 'failed')
    and not exists (select 1 from messages f
                     where f.prospect_id = p.id and f.message_type = s.step
                       and f.approval_status <> 'rejected')
    and not exists (select 1 from do_not_contact d
                     where lower(d.email) = lower(p.email));
