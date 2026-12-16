# n8n workflow code

`code/` holds the JavaScript of the n8n Code nodes that carry business rules, one file per
node, exactly as it runs live. Automated tests (`app/src/n8n/*.test.ts`) run these files with
sample data on every pull request, so a change to sending or follow-up logic is tested before
it goes live.

| File | Workflow > node |
| --- | --- |
| `code/wf2.5-compute-per-client-send-batch.js` | WF2.5 - Approval Trigger > Compute Per-Client Send Batch |
| `code/wf3-schedule-next-follow-up.js` | WF3 - Send Outreach Message > Schedule Next Follow-up |
| `code/client-style.js` | WF2, WF19, WF5 > Client Style and Client Style Check (built into node code by `code/build-client-style-nodes.js`, see below) |
| `code/wf2-template-instruction.js` | WF2 - Message Generation and WF5 - Follow-up Engine > Build Template Instruction (new, Campaign Wizard) |

**Changing one of these nodes:** edit the file here, run the tests (`cd app && npx vitest run src/n8n`),
then paste the same code into the node (in a `-dev` copy first, see `docs/SANDBOX.md`). The
file and the live node must stay identical.

**Full workflow export:** `N8N_API_KEY=... node scripts/export-n8n-workflows.mjs` writes every
workflow to this folder as JSON (secrets redacted). It must be run from a machine that can
reach n8n.shortyharris.com; the cloud sessions used for development cannot.

## Backend-only calls (WF3a)

`claim_message_for_send` and `release_message_claim` can only be called by the backend
(service role) since 2026-11-07; the public key is refused. WF3's **Claim Send** and
**Release Claim** nodes therefore call **WF3a - Send Claim (backend)** (`zBzxccx9CMq5Qkzq`),
whose single HTTP node uses the n8n "Supabase account" credential. Inputs: `action`
(`claim` or `release`), `message_id`, `error`. Do not switch these calls back to the
publishable key: they would fail with "permission denied".

## Campaign Wizard: emails follow the campaign template (manual step)

Wizard campaigns store a four-email template in `campaigns.sequence`. To have the AI
personalise that template instead of writing from scratch, add two nodes to the **-dev**
copies of WF2 and WF5 first (see `docs/SANDBOX.md`), test, then copy to the live workflows:

1. **Template Input** (Set node), just before the Gemini node, with these fields:
   `message_type` (initial in WF2; the follow-up's message_type in WF5), `campaign_sequence`
   (the campaign's `sequence` column; add it to the campaign lookup's select),
   `campaign_language`, `prospect_business`, `prospect_contact`, `sender_name`.
2. **Build Template Instruction** (Code node) after it, with the code of
   `code/wf2-template-instruction.js` pasted in unchanged.
3. In the Gemini prompt, append `{{ $json.prompt_instruction }}` at the end. It is empty for
   campaigns without a template, so their emails are written exactly as today.
4. Optional: if the Gemini call fails and `has_template` is true, use `prefilled_subject` /
   `prefilled_body` (placeholders already filled) instead of skipping the prospect.

Sandbox check: create a wizard campaign for a sandbox client, launch it, and confirm the first
email in Approvals follows the template's subject and offer, with names filled in. Then do
the same for a manual campaign and confirm its emails look as they did before.

## WF3 sends the claimed copy (2026-11-13)

`claim_message_for_send` only claims an email that is still `approved`, and returns its `subject`
and `body`. WF3's **Build HTML Body** reads them from **Claim Send** (falling back to **Get Message**)
and outputs `subject`, `body` and `html_body`; **Send Via Client Gmail** sends those. This is what
makes edits, Move back to pending and Cancel in the send queue (Approvals > Approved, admin
Send queue) take effect up to the moment of sending. Do not point the Gmail node back at
**Get Message** for the subject or body.


## Per-client email style (Client Style nodes)

A client's saved style (the active row in `email_style_versions`) shapes every email the AI writes
for them. Three workflows carry it:

| Workflow | Nodes |
| --- | --- |
| WF2 | Build Personalization Brief → **Get Email Style** → **Client Style** → Generate Message; Localize Copy → **Client Style Check** → Check Message Has Content; Insert Message saves `style_version_id` |
| WF19 | Get Sequence Settings → **Get Email Style** → **Client Style** → Write Follow Up; Localize Copy → **Client Style Check**; Save Follow Up saves `style_version_id` |
| WF5 | Get Platform Settings → **Get Email Style** → **Client Style** → Generate Follow Up; Localize Copy → **Client Style Check**; Queue Follow Up saves `style_version_id` |

A client with no active style gets exactly the prompts they had before; the nodes pass through.
In WF2 the style replaces the prompt for English campaigns and adds a style block for other
languages. The check holds an email back (the same path as a truncated one, so it is retried)
for a wrong sign-off, a missing reply word, a call request when the ask is a reply, a link when
the style says no links (or more than one otherwise), a placeholder, the client's contact named
in the body, or opening with the product when the style forbids it. Length only warns.

n8n Code nodes cannot import files, so the node code is generated:

```bash
node n8n/code/build-client-style-nodes.js /tmp/nodes
```

It writes `wf2-client-style.js`, `wf2-client-style-check.js`, `followup-client-style.js` and
`followup-client-style-check.js`, each carrying only the functions it calls. Paste each into the
node of that name (the follow-up files go into both WF19 and WF5). Tests:
`app/src/n8n/client-style.test.ts`.

The Email style page's sample emails (`wizard-ai`'s `style` action) use the same code. After any
change to `client-style.js`, also regenerate its copy and redeploy `wizard-ai`:

```bash
node n8n/code/build-client-style-nodes.js --edge
```

This writes `supabase/functions/_shared/clientStyle.generated.js`. A test fails if the copy is out of date.

In `style_prompt`, a line starting `Follow-up subject:` is the follow-up subject template, with
`{business}` for the recipient's business name; it is not sent to the writer as a rule.
