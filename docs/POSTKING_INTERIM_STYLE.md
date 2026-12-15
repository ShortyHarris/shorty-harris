# PostKing interim email style (live since 2026-12-15)

> **Replaced the same day by the per-client email style.** PostKing's rules are now row v1 in
> `email_style_versions`, and WF2, WF19 and WF5 read them through the shared **Client Style** /
> **Client Style Check** nodes (`n8n/code/client-style.js`). No node holds PostKing's id any more.
> To change PostKing's style, change that row (or, once the UI ships, the Email style page).
> The rest of this page is history, kept for the WF29 rewrite and the research notes.

A stop-gap until the per-client "Email style" feature (see the build plan) ships. It is
hardcoded to PostKing's client id `a89e206c-9359-43b4-8249-581537f37a02`; every other client passes
through unchanged. Style rules from the client: sign "Best, Nat, PostKing"; open with one
sentence about their business (research if there is any, otherwise only the business name, type
and town); problem and benefit in the middle; free 30-minute audit with a marketing expert; reply
"interested"; 60 to 100 words, no links; follow-ups 2 or 3 sentences; lowercase subjects of 3 to 6
words about the recipient.

## What changed

| Where | Change | Undo |
| --- | --- | --- |
| `clients.representative_name` (PostKing) | "Dite" to "Nat". Needed because the database adds the representative's first name to every new draft's sign-off (`sign_off_first_name`). Also changes the name on alerts and invoices. | Set it back to "Dite" (then the style's sign-off would get "Dite" added). |
| WF2 (`2xVC9AVP3QOyMnaM`) | New node **PostKing Style Override** between Build Personalization Brief and Generate Message; new node **PostKing Style Check** between Localize Copy and Check Message Has Content. | Delete both nodes, reconnect the two original links, publish. |
| WF19 (`NGvx6pbviqcs2VbL`) | **Write Follow Up** prompt appends the style for PostKing and drops the website-link line for PostKing; new node **PostKing Style Check** before Sequence Content OK?. | Restore the previous version in n8n version history. |
| WF5 (`ZYpReg1R5vdExWux`) | Same two changes on **Generate Follow Up** and a **PostKing Style Check** before Follow Up Content OK?. | Restore the previous version. |
| WF29 (`evPOV8jE6tMTfSzp`) | One-off rewrite of PostKing's unsent first emails still waiting for approval. Not scheduled. | See below. |

The style check treats a wrong sign-off, a missing "interested", a call request, a link, a
placeholder or the real name as a failed generation (the same path as a truncated email), so the
email is retried instead of saved. Word count and sentence count only warn.

## The one-off rewrite (WF29)

- Rewrites only PostKing emails that are `initial`, `approval_status = pending`, `send_status = not_sent`,
  not claimed for sending and not edited by hand. Approved emails are not touched. They stay Pending.
- Keeps each email's footer and unsubscribe link exactly as written. Skips non-English campaigns.
- Saves the old subject and body in the n8n data table `postking_rewrite_backup`
  (`dPy163faFBzbn82g`) before writing the new copy. `result` is `rewritten`, `failed` or `skipped`.
- To put an email back: copy `old_subject` and `old_body` for its `message_id` into the message.
- Safe to run again: it skips emails that already end in "Best, Nat, PostKing".

## Known gaps

- No PostKing prospect has research yet (`enrichment` is empty), so openers use the business name,
  type and town only. Running WF25 (research batch) for PostKing, then WF29 again after clearing
  the sign-off on the emails to redo, would give research-based openers.
- Follow-ups the client already approved (not yet claimed for sending) still carry the old style and
  the name "Dite". They were left alone because the client approved those exact words.
- ~~The style text lives in several workflow nodes.~~ Done: moved to `email_style_versions`, see the note at the top.

## Research (added 2026-12-15)

- WF25 (Research Batch Runner) was started once for PostKing to research every existing PostKing prospect.
- WF30 "PostKing Research Schedule (interim)" (`HSvpLotIHZikvbj8`) runs every hour at :20. It starts WF25 for PostKing, and WF25 skips prospects that already have research, so only new prospects cost a call.
- WF2 already uses `enrichment.research.observation` when it exists, so new PostKing first emails open with that fact.
- Emails written before a prospect's research finishes still use the business name, type and town.
- To undo: unpublish or archive WF30.

## WF29 fix (2026-12-15)

The "Only Old Style" filter now matches the sign-off with or without a blank line after "Best,". Before this, re-runs rewrote some already-rewritten emails again.
