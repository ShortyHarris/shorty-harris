# Email style: UI plan (chat version)

Dec 15, 2026. This replaces the earlier form-based version. Phases 1 and 2 (the page) are built; see "Order of work".

## The idea

There is no form. The client sees a real email written for one of their own prospects. To change it, they either type what they want in plain words or paste an email they like. We work out the style from that, rewrite the sample straight away, and they keep adjusting it until they like it. Then they press **Use this style**.

The campaign wizard already works like this: its `rewrite` action in `supabase/functions/wizard-ai` takes a typed instruction. This feature reuses that pattern, and it uses the wizard's look too.

## What the client sees

The design was agreed on Dec 15, 2026. The clickable mockup is `docs/email-style-mockup.html`: open it in a browser and tap the suggestions.

It's a full-screen page in the same style as the campaign wizard (`app/src/screens/client/CampaignWizard.tsx`):
- one centred column, white page, big heading;
- a small top bar and a fixed bottom bar;
- the wizard's purple, fonts, rounded corners and button sizes.

```
 [S] Your email style                      Earlier styles   (Save & exit)
 ────────────────────────────────────────────────────────────────────────
            Email style
            How should your emails sound?
            This is a real email we'd send to one of your prospects.
            Tell us what to change, or paste an email you like.

            ✦ What we understood: signed by Nat · opens with their
              business and problem · asks for a free audit · short

            ( First email | Follow-up )   For Breathe Pilates · Try another
            ╭──────────────────────────────────────────────────────╮
            │ (N) Nat · PostKing                                   │
            │     to Breathe Pilates                               │
            │ social media for breathe pilates                     │
            │ Hello,                                               │
            │ Breathe Pilates in Ooltewah is not posting on ...    │
            │ ...                                                  │
            │ Best,                                                │
            │ Nat                                                  │
            │ PostKing                                             │
            │ ┄┄ footer and unsubscribe link are added for you ┄┄  │
            ╰──────────────────────────────────────────────────────╯
                                               [ Offer a free audit ]
            ● It offers the free 30-minute audit. Anything else?
            ╭──────────────────────────────────────────────────────╮
            │ (✦ Sign as Nat) (✦ Shorter) (✦ Open with their ...)  │
            │ Tell us what to change, or paste an email you like…(↑)│
            ╰──────────────────────────────────────────────────────╯
            Nothing changes for your prospects until you press
            Use this style.
 ────────────────────────────────────────────────────────────────────────
 Undo                                     Not saved yet  [Use this style]
```

The pieces, top to bottom:

| Piece | What it is | Wizard part it reuses |
| --- | --- | --- |
| Top bar | Brand mark, "Your email style", an "Earlier styles" menu and "Save & exit" | `Frame` header, `BrandMark` |
| Heading | "How should your emails sound?" with one line under it | `Title` |
| What we understood | One line in a light purple box with a sparkle icon. Whatever just changed is highlighted for a moment. | The sparkle note (`bg-primary/5`) |
| Switch | First email or Follow-up, in a rounded on/off switch. "Try another" shows the same style on a different prospect. | New, small |
| The email | Shown like a real email: sender initial in a circle, sender name, "to [prospect]", subject, body and footer note. Paragraphs that changed flash light purple. | New |
| While the AI works | The email blurs, and a breathing purple orb shows "Rewriting your email…" in shimmer text | `ThinkingOrb`, `AITextLoading` |
| Conversation | Only the last thing they said (right) and the AI's one-line reply (left). No long chat history. | New |
| Composer | One rounded box. The suggestion chips sit inside it, above a text box that grows as they type, with a round send button. Enter sends, Shift+Enter adds a new line. | New |
| Bottom bar | Undo on the left. "Not saved yet" and a big **Use this style** button on the right, greyed out until something changes. | `Frame` footer |
| Saved screen | A tick, "Your style is saved" and "Every new email we write for you uses it from now on". In Phase 3, also: "169 emails are waiting for your approval in the old style. Rewrite them too?", with Rewrite and Keep editing buttons. | The wizard's finish screen |

Items appear with the wizard's short rise-in animation (`Rise`). Every animation is switched off when the device asks for reduced motion.

On a phone it's the same single column. The bottom bar stays fixed, and "Not saved yet" is hidden to make room.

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
8. **Save & exit** with unsaved changes asks: "Keep your changes?" (Use this style, or Discard).

Other things they can do:
- The "Earlier styles" menu in the top bar lists saved versions by date and has a "Go back to default" option.
- In Phase 3, the saved screen offers to rewrite emails that are **waiting for approval**. Emails the client has already approved are never rewritten. Their approval stands, and they go out as approved.

## What happens behind it

- **The style is stored as structured data,** with sender name, tone notes, offer, ask type and value, length, and example email. The client never sees these fields. The AI fills them from the conversation. This keeps the n8n writers simple and safe, because they get clean values, not a chat log.
- **Each message is one request to the `style` action** in the `wizard-ai` edge function, which already has rate limits, logging and the Gemini key. It makes up to two AI calls:
  - The first takes the current style and the client's message, and returns the updated style and a one-line reply.
  - The second writes a fresh sample for one of the client's real prospects, preferring researched ones. It uses the same prompt and the same after-writing check as WF2 (first email) and WF19 (follow-up), so the preview matches what will really go out. If the sample fails the check, it is written once more.
  - "Try another" and the First email / Follow-up switch skip the first call.
  - The action never saves. The app saves through the `save_email_style` RPC.
  - Unlike the other wizard actions, `style` works for every client, not only those with the campaign wizard switched on.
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

- **Entry point:** a small "Your emails" card on the **Targeting profile** page, under "How we pitch you". It shows the "What we understood" line and one button, **Change how your emails sound**.
- **The button** opens the full-screen style page, like "New campaign" opens the wizard.
- **Route:** `targeting/email-style`, so it's `/app/targeting/email-style` for clients. The page survives a reload and can be linked to later, for example from Approvals.
- **Admin route:** added in edit mode only, as `campaigns/wizard` is.
- **Save & exit** goes back to the Targeting profile.
- **Admin "View as client":**
  - Edit mode opens the same page and lets us set a client's style.
  - Read-only mode shows the card only, without the button.

## Files

- `app/src/screens/client/EmailStyle.tsx` (new): the full-screen page, with the top bar, heading, summary line, switch, email, composer, bottom bar and saved screen.
- `app/src/components/wizard/WizardParts.tsx`: `WizardFrame`, `Title`, `Rise`, `Working`, `Orb` and `NextButton`, moved out of `CampaignWizard.tsx` so both screens share them.
- `app/src/lib/emailStyle.ts`: the page's pure logic (summary line, suggestions, which paragraphs changed).
- `app/src/hooks/useEmailStyle.ts` (new): load, send a message, save, activate and reset.
- `app/src/screens/client/TargetingProfile.tsx`: add the "Your emails" card.
- `app/src/App.tsx`: add the `targeting/email-style` route to the client routes, and to the admin "View as client" routes in edit mode only.
- `supabase/functions/wizard-ai/index.ts`: the `style` action.
- `supabase/functions/_shared/emailStyle.ts`: its prompts and parsing (tests: `app/src/lib/emailStyleAi.test.ts`).
- `supabase/functions/_shared/clientStyle.generated.js`: the n8n style code, generated from `n8n/code/client-style.js` with `node n8n/code/build-client-style-nodes.js --edge`. Never edit it by hand.
- `supabase/migrations/2026121x_email_style_versions.sql` (new).
- n8n: WF2, WF19 and WF5, tested on `-dev` copies first as described in `docs/SANDBOX.md`.

## Order of work

1. Migration and RPCs, with PostKing seeded as version 1. **Done.**
2. n8n reads the saved style, and the PostKing-only nodes are removed. **Done.**
3. The `style` action in `wizard-ai`. **Done, deployed.**
4. Move the shared wizard parts into `components/wizard/`, then build the full-screen page and the Targeting profile card. **Done.** Tests: `app/src/lib/emailStyle.test.ts` and `app/e2e/email-style.spec.ts`.
   - Not built yet from the list above: learning from edits made in Approvals (see open question 3), and the Phase 3 rewrite offer on the saved screen.
5. Later phases: rewrite the queue (Phase 3) and reply rate per style (Phase 4).

## Open questions

1. Can both the client and admins change the style? The suggestion is both.
2. One style per client, not per campaign? The suggestion is yes, for now.
3. Should we learn from their Approvals edits on day one, or add that later? The suggestion is later, starting from the Targeting profile.
4. One style for every language, with the email written in the campaign's language?
