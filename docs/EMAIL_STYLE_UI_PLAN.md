# Email style: UI plan

Dec 15, 2026. Plan only, nothing built yet.

## Goal

Every client gets an **Email style** section in Shorty Harris. What they save there shapes how all their cold emails are written: first emails and follow-ups. They no longer need us to edit prompts by hand.

PostKing already runs on a hardcoded version of this in n8n (see `docs/POSTKING_INTERIM_STYLE.md`). This feature replaces it, and PostKing becomes the first client on the real setting.

## What has to exist before the screen works

The screen is useless until the writers read what it saves, so a small backend step comes first. This is Phase 1 of the build plan.

1. **Database:**
   - A table `email_style_versions` with these columns: `client_id`, `version`, `sender_name`, `style_prompt`, `offer`, `ask_type`, `ask_value`, `example_email`, `created_by`, `created_at`, `is_active`.
   - A column `messages.style_version_id`.
   - The `sign_off_first_name` trigger reads `sender_name` first and falls back to `representative_name`.
2. **RPCs:**
   - `get_email_style(client_id)` returns the active version and the history.
   - `save_email_style(client_id, payload)` creates a new version and makes it active.
   - `activate_email_style(client_id, version)` makes an older version active again.
   - `reset_email_style(client_id)` turns the custom style off, so the default prompt is used.
   - Only the client or an admin can call these. Row security follows the same pattern as `client_icp`.
3. **n8n:**
   - WF2, WF19 and WF5 load the active style and add one shared "Client style" block to the prompt.
   - A shared after-writing check holds back bad emails. If a styled email fails twice, it is written with the default prompt and flagged "style skipped".
   - The PostKing-only nodes are removed. PostKing's current rules are saved as their version 1, so nothing changes for them on the day of the switch.
4. **Preview webhook:** WF27 Email Preview takes an unsaved style draft and one prospect. It returns the current email and the new email. Nothing is saved or sent.

## Where it goes

The new section sits on the **Targeting profile** page (`app/src/screens/client/TargetingProfile.tsx`), directly under "How we pitch you". The offer and problems the client already gives us feed the emails, so the client reads the two sections together.

The same section shows in admin "View as client":
- In edit mode, an admin can set a style for a client. This is how we set PostKing's style.
- In read-only mode it shows the saved values only.

## Layout

```
┌──────────────────────────────────────────────────────────────┐
│ ✉  How your emails are written                               │
│    Tone, offer and ask for every email we write for you.     │
│                                [Custom style · v3] [Default] │
├──────────────────────────────────────────────────────────────┤
│ Name in emails                                               │
│ [ Nat                     ]                                  │
│ Emails sign off with this name. Your real name stays on      │
│ invoices and alerts.                                         │
├──────────────────────────────────────────────────────────────┤
│ How your emails should sound                     312 / 1500  │
│ ┌──────────────────────────────────────────────────────────┐ │
│ │ Open with the reader's problem, not our product.         │ │
│ │ Friendly, plain, no jargon...                            │ │
│ └──────────────────────────────────────────────────────────┘ │
│ We always keep: real facts only, 40 to 90 words, subject     │
│ rules, your footer and unsubscribe link.   [What's locked?]  │
├──────────────────────────────────────────────────────────────┤
│ What you offer them                                          │
│ [ A free 30-minute audit with a marketing expert          ]  │
├──────────────────────────────────────────────────────────────┤
│ Ask at the end                                               │
│ (•) Reply with a word   [ interested ]                       │
│ ( ) Book a call         [ https://cal.com/...  ]             │
│ ( ) Ask for a quote                                          │
│ ( ) My own line         [                       ]            │
├──────────────────────────────────────────────────────────────┤
│ ▸ Example email you like (optional)                          │
├──────────────────────────────────────────────────────────────┤
│ Preview  [ Breathe Pilates, Ooltewah        ▾ ] [Preview]    │
│ ┌─ Current email ─────────┐  ┌─ With your new style ───────┐ │
│ │ ...                     │  │ ...                         │ │
│ └─────────────────────────┘  └─────────────────────────────┘ │
│ First email  |  Follow-up                                    │
├──────────────────────────────────────────────────────────────┤
│ Unsaved changes                [Discard]  [Save style]       │
├──────────────────────────────────────────────────────────────┤
│ ▸ History (3 versions)                                       │
│   v3  Dec 15  Marcus   "Open with the reader's problem..."   │
│   v2  Dec 14  Martin   "..."              [Use this again]   │
├──────────────────────────────────────────────────────────────┤
│ Go back to the default style                     [Reset]     │
└──────────────────────────────────────────────────────────────┘
```

## Fields

| Field | Control | Rules |
| --- | --- | --- |
| Name in emails | Text input | Optional, 40 characters at most. When empty, the first name of the representative is used. |
| How your emails should sound | Textarea with a counter | Optional, 1,500 characters at most. The hint shows a short example. |
| What you offer them | Text input | Optional, 200 characters at most. Kept separate so the model can't drop it. |
| Ask at the end | Radio group with an input | One of: reply with a word (default, word required), book a call (link required, must be `https://`), ask for a quote, or my own line (text required). |
| Example email | Collapsed textarea | Optional, 2,000 characters at most. Used as a guide for tone and length, never copied. |

## Behaviour

- **Explicit Save.** The rest of the page saves when you leave a field. This section uses a Save button instead, because each save creates a new version and changes every new email. The bar shows "Unsaved changes", with Discard and Save. Leaving the page with unsaved changes asks for confirmation, using the existing `confirmDiscard` helper.
- **Save-time checks:**
  - Over-length text is blocked.
  - A soft warning appears when the style text asks for something the locked rules forbid, such as links to other sites, prices or claims like "cheapest", fake "Re:", or a different sign-off name. The client can still save, and the warning explains that this part will be ignored.
- **After saving:**
  - A toast says "Saved. New emails use this style from now on."
  - The badge changes to "Custom style · v4".
  - In Phase 3, a banner offers "Rewrite N unsent emails in your new style?" Until Phase 3 is built, the banner is not shown.
- **Preview:**
  - The prospect picker lists the client's prospects, with researched ones first, so the client sees the best case.
  - Preview runs on the unsaved draft and shows the current and new email side by side, with tabs for the first email and a follow-up.
  - A preview takes about 5 to 15 seconds, so it shows a loading state. On failure it shows "Couldn't make a preview, try again".
  - Preview never saves or sends anything.
- **History:** a collapsed list of versions showing date, who saved it and the first line. "Use this again" asks for confirmation, then activates that version.
- **Reset:** asks for confirmation, then turns the custom style off. History is kept, so the client can switch back.
- **What's locked?:** a small popover lists what the client can't change: real facts only, length range, subject rules, one link at most and only to their own site, the footer and unsubscribe link.

## States to design

- **Default:** no custom style yet. The badge reads "Default style", and the fields are empty with placeholders.
- **Custom style** active.
- **Editing:** unsaved changes.
- **Saving**, and **save failed**.
- **Preview:** loading, result, and error.
- **No prospects yet:** the preview is turned off with "Preview works once your first campaign has prospects".
- **Read-only** (admin view-only): plain text values, with no inputs or buttons.
- **Mobile:** fields stack, and the preview shows one email at a time with a toggle.

## Files

- `app/src/screens/client/TargetingProfile.tsx`: add the section.
- `app/src/components/EmailStyleSection.tsx` (new): the section, kept out of the page file because it has its own save flow.
- `app/src/hooks/useEmailStyle.ts` (new): load, save, activate, reset and preview.
- `app/src/lib/emailStyle.ts` (new): validation and the save-time warnings, with unit tests.
- `supabase/migrations/2026121x_email_style_versions.sql` (new): table, RPCs, row security, and the sign-off trigger change.
- n8n: WF2, WF19, WF5 and WF27, tested first on `-dev` copies as described in `docs/SANDBOX.md`.

## Order of work

1. Migration and RPCs, with PostKing's current rules seeded as version 1.
2. n8n: the shared style block and check in WF2, WF19 and WF5. Then remove the PostKing-only nodes and check that PostKing's emails come out the same.
3. The screen: fields, save, history and reset.
4. Preview through WF27.
5. Later phases: rewriting the queue (Phase 3) and reply rates per version (Phase 4).

## Open questions

1. **Who can edit:** both the client and admins? The suggestion is both.
2. **Per-campaign styles:** the suggestion is one style per client for now.
3. **Follow-up length:** should the client set it (for example "2 or 3 sentences"), or do we keep it locked? The suggestion is locked for now, and the client's text can still ask for shorter.
4. **Other languages:** the style text applies to every language, and the model writes in the campaign's language. Is that OK?
5. **Branch name:** `feature/client-email-style`.
