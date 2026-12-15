-- Two fixes for errors WF19 (Sequence Writer) was catching and hiding.
--
-- 1. The queue and the duplicate rule disagreed about failed follow-ups.
--    sequence_writer_queue treated a follow-up with send_status 'failed' as gone, so it asked
--    WF19 to write that step again. But messages_prospect_type_active_uniq counts every
--    non-rejected row that is not 'sent', so a 'failed' row still blocks a new one. WF19 then
--    wrote a fresh follow-up with Gemini every 15 minutes and the insert was refused every time
--    (The Wrkt Southside, PostKing, from 2026-12-07 on). The queue now skips a step whenever
--    a non-rejected row exists for it, which is exactly when the insert would be refused.
--    A failed follow-up is retried or rejected by a person, not silently rewritten.
--
-- 2. WF19's "Log Sequence Failure" and "Log Save Failure" nodes write
--    source = 'wf19_sequence_writer', which error_logs_source_check did not allow, so every
--    WF19 failure was dropped and never reached error_logs.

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

alter table public.error_logs drop constraint if exists error_logs_source_check;

alter table public.error_logs
  add constraint error_logs_source_check
  check (source = any (array[
    'wf0_discovery','wf1_import','wf2_generation','wf2_5_approval','wf3_send',
    'wf4_classification','wf5_follow_up','wf6_hot_lead','wf19_sequence_writer','stripe_webhook',
    'frontend','edge_function','other'
  ]));
