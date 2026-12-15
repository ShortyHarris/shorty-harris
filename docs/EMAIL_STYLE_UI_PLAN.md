# Email style: UI plan (chat version)

Dec 15, 2026. Plan only, nothing built yet. This replaces the earlier form-based version.

## The idea

There is no form. The client sees a real email written for one of their own prospects. To change it, they either type what they want in plain words or paste an email they like. We work out the style from that, rewrite the sample straight away, and they keep adjusting it until they like it. Then they press **Use this style**.

The campaign wizard already works like this: its `rewrite` action in `supabase/functions/wizard-ai` takes a typed instruction. This feature reuses that pattern.

## What the client sees

```
┌──────────────────────────────────────────────────────────────┐
│ ✉  Your emails                                     Default ▾ │
├──────────────────────────────────────────────────────────────┤
│  Example for: Breathe Pilates, Ooltewah        [another ↻]   │
│ ┌──────────────────────────────────────────────────────────┐ │
│ │ subject: social media for Breathe Pilates                │ │
│ │                                                          │ │
│ │ Hello,                                                   │ │
│ │ It looks like Breathe Pilates isn't posting on social... │ │
│ │ ...                                                      │ │
│ │ Best,                                                    │ │
│ │ Nat                                                      │ │
│ │ PostKing                                                 │ │
│ └──────────────────────────────────────────────────────────┘ │
│  First email | Follow-up                                     │
│                                                              │
│  Signs as Nat · Offer: free 30-min audit · Ask: reply        │
│  "interested" · Short and plain                              │
│                                                              │
│  ┌────────────────────────────────────────────────────────┐  │
│  │ Tell us what to change, or paste an email you like...  │  │
│  └────────────────────────────────────────────────── [→] ─┘  │
│  Try: "Shorter"  "Sign as Nat"  "Offer a free audit"         │
│       "Don't mention our product first"                      │
│                                                              │
│                       [Undo]   [Use this style]              │
└──────────────────────────────────────────────────────────────┘
```

How it works:

1. **It starts filled in.**
   - The first sample is written straight away from what we already know: their Targeting profile (offer, problems they solve), their representative name and their website.
   - If they have edited emails in Approvals, we also learn from those edits, for example a different sign-off or shorter copy.
   - The client never starts from a blank box.
2. **They type or paste.** Every message changes the sample within a few seconds. Examples:
   - "Sign as Nat"
   - "Open with their problem, not our product"
   - "Ask them to reply interested for a free audit"
   - Paste a whole email they like, and we copy its tone, length, offer and ask. We never copy it word for word.
3. **The summary line updates itself.** It shows what we understood: the sign-off name, offer, ask, length and tone. Tapping any part of it puts that part in the box to change. It's a readout of what we understood, not a set of fields to fill.
4. **Suggestion chips.** The common requests are one tap, so most clients never need to type at all.
5. **Another prospect, or a follow-up.** One tap shows the same style on a different prospect or on a follow-up. This checks it works beyond one example.
6. **Undo** steps back one change.
7. **Use this style** saves it. New emails use it straight away.

Other things they can do:
- The small "Default ▾" menu at the top shows earlier styles and has a "Go back to default" option.
- In Phase 3, after saving, we offer: "Rewrite 169 unsent emails in this style?"

## What happens behind it

- **The style is stored as structured data,** with sender name, tone notes, offer, ask type and value, length, and example email. The client never sees these fields. The AI fills them from the conversation. This keeps the n8n writers simple and safe, because they get clean values, not a chat log.
- **Each message is one AI call.** It takes the current style and the client's message, and returns the updated style plus a fresh sample.
  - This is a new `style` action in the `wizard-ai` edge function, which already has rate limits, logging and the Gemini key.
  - The sample is written with the same prompt WF2 uses, so the preview matches what will really go out.
- **Locked rules still apply:**
  - Real facts only, length range and subject rules.
  - One link at most, and only to the client's own site or booking link.
  - The footer and unsubscribe link are added in code after writing.
  - If the client asks for something we won't do (for example "say we're the cheapest"), the reply says so in one line and the sample stays within the rules.
- **Saving** creates a new version, so the client can always go back to an earlier one.

## What has to exist first (backend, Phase 1)

1. **Database:**
   - A table `email_style_versions` with these columns: `client_id`, `version`, `sender_name`, `style_prompt`, `offer`, `ask_type`, `ask_value`, `example_email`, `created_by`, `created_at`, `is_active`.
   - A column `messages.style_version_id`.
   - The `sign_off_first_name` trigger reads `sender_name` first.
   - RPCs to get, save, activate and reset a style. Only the client or an admin can call them.
2. **n8n:**
   - WF2, WF19 and WF5 load the active style and add one shared "Client style" block to the prompt.
   - A shared after-writing check holds back bad emails. If a styled email fails twice, it falls back to the default prompt and is flagged "style skipped".
   - PostKing's current rules are seeded as their version 1, and the PostKing-only nodes are removed.
3. **Edge function:** the new `style` action in `wizard-ai`.

## Where it goes

The new section sits on the **Targeting profile** page, under "How we pitch you". It also shows in admin "View as client": edit mode lets us set a style for a client, and read-only mode shows the sample and summary only.

## Files

- `app/src/components/EmailStyleChat.tsx` (new): sample, summary line, input box, chips, Undo and Save.
- `app/src/hooks/useEmailStyle.ts` (new): load, send a message, save, activate and reset.
- `app/src/screens/client/TargetingProfile.tsx`: add the section.
- `supabase/functions/wizard-ai/index.ts` and `supabase/functions/_shared/wizard.ts`: the `style` action and its prompt.
- `supabase/migrations/2026121x_email_style_versions.sql` (new).
- n8n: WF2, WF19 and WF5, tested on `-dev` copies first as described in `docs/SANDBOX.md`.

## Order of work

1. Migration and RPCs, with PostKing seeded as version 1.
2. n8n reads the saved style, and the PostKing-only nodes are removed.
3. The `style` action in `wizard-ai`.
4. The chat section on the Targeting profile page.
5. Later phases: rewrite the queue (Phase 3) and reply rate per style (Phase 4).

## Open questions

1. Can both the client and admins change the style? The suggestion is both.
2. One style per client, not per campaign? The suggestion is yes, for now.
3. Should we learn from their Approvals edits on day one, or add that later? The suggestion is later, starting from the Targeting profile.
4. One style for every language, with the email written in the campaign's language?
