// INTERIM, PostKing only. Replaced by the per-client "Email style" feature
// (docs/EMAIL_STYLE_BUILD_PLAN.md) once that ships; delete this file then.
//
// Used in: WF2 > Build Personalization Brief (first email), WF19 > Write Follow Up and
// WF5 > follow-up writer (follow-ups), and the one-off PostKing rewrite workflow.
// Our locked rules (subject rules, footer, language, no invented facts) stay in the shared
// prompt and in code; this block sets tone, angle, offer, ask, length and sign-off.
// Style rules from the client, 2026-12-15.

const POSTKING_CLIENT_ID = 'a89e206c-9359-43b4-8249-581537f37a02';

// First email. `observation` is the verified research text (prospects.enrichment.research),
// or empty when none was found. Returns the lines that replace the usual "who the sender is" section.
function postKingFirstEmailLines(observation) {
  const lines = [];
  lines.push('CLIENT STYLE (follow this exactly; it sets tone, angle, offer, ask and length):');
  if (observation) {
    lines.push('- OPENING: one sentence about the recipient\'s business, built from this verified research and nothing else: ' + observation);
  } else {
    lines.push('- OPENING: one sentence about the recipient\'s business, using only the business name, type and town given in the RECIPIENT line. No research was found for this recipient, so say nothing about their website, social pages, followers, content or results.');
  }
  lines.push('- MIDDLE: their problem and the benefit. Marketing takes time and freelancers cost a lot, so PostKing keeps their social media posting going and more people visit their website. Say it in plain words, do not describe the software.');
  lines.push('- ASK: a free 30-minute audit with a marketing expert. They only need to reply "interested". Do not ask for a call, a meeting, a demo or a time.');
  lines.push('- Never open with PostKing or what PostKing builds. No links. No praise, no hype, no jargon.');
  lines.push('- Describe the recipient only with facts in the RECIPIENT line or the research above. Add nothing else about what they do or who they serve.');
  lines.push('- SIGN-OFF: "Best," on its own line, then "Nat", then "PostKing" on the line below. Never any other name.');
  lines.push('');
  lines.push('BODY SHAPE: greeting, then three paragraphs, then the sign-off. Paragraph 1: one sentence about the recipient\'s business (12 to 20 words). Paragraph 2: two or three sentences on the problem and the benefit (25 to 40 words). Paragraph 3: two sentences, the free 30-minute audit with a marketing expert and the "interested" reply (20 to 30 words). The body MUST be 65 to 95 words, not counting the greeting and sign-off; under 60 words is wrong. This length and shape override the shorter limits stated earlier (40 to 80 words, 1 to 2 sentences per paragraph).');
  lines.push('');
  lines.push('SUBJECT: lowercase, 3 to 6 words, about the recipient (their business or type of business), for example "marketing for desert mvmt" or "more visitors for your gym". Never about what PostKing sells.');
  return lines;
}

// Follow-ups. A sentence appended to the existing follow-up prompt.
function postKingFollowUpStyle() {
  return ' CLIENT STYLE (PostKing, follow exactly): exactly 2 or 3 short sentences in the body. Speak to their problem (marketing takes time and freelancers cost a lot) and remind them of the free 30-minute audit with a marketing expert; the only ask is that they reply "interested". Never describe what PostKing builds, never ask for a call or meeting, no links. Sign off with "Best," on its own line, then "Nat", then "PostKing" on the line below. Never any other name. This overrides the 70-word limit and the closing-line wording above.';
}

// Check run after writing. Returns a list of problems; empty means the email is on style.
function postKingStyleProblems(body, messageType) {
  const idx = body.search(/\n\n(--|This is a commercial message)/);
  const main = (idx >= 0 ? body.slice(0, idx) : body).trim();
  const lines = main.split('\n').map(function (l) { return l.trim(); }).filter(Boolean);
  const problems = [];
  if (!/\binterested\b/i.test(main)) problems.push('missing the "interested" ask');
  const tail = lines.slice(-3).join('|');
  if (!/^Best,\|Nat\|PostKing$/.test(tail)) problems.push('sign-off is not Best, / Nat / PostKing');
  if (/\bDite\b|\bGashi\b/i.test(main)) problems.push('real name in the email');
  if (/\b(book|schedule)\b.*\b(call|meeting|demo)\b|\bquick (chat|call)\b|\bhop on a call\b|\bjump on a call\b/i.test(main)) problems.push('asks for a call');
  if (/https?:\/\/|www\./i.test(main)) problems.push('link in the body');
  if (/\[[^\]]*\]/.test(main)) problems.push('placeholder text');
  const bodyOnly = lines.slice(1, -3);
  if (bodyOnly.length && /^(PostKing|We (build|make|offer)|At PostKing)/i.test(bodyOnly[0])) problems.push('opens with the product');
  const words = bodyOnly.join(' ').split(/\s+/).filter(Boolean).length;
  if (messageType === 'initial') {
    if (words < 55 || words > 105) problems.push('word count ' + words);
  } else {
    const sentences = (bodyOnly.join(' ').match(/[.!?](\s|$)/g) || []).length;
    if (sentences < 2 || sentences > 4) problems.push('follow-up has ' + sentences + ' sentences');
  }
  return problems;
}

module.exports = { POSTKING_CLIENT_ID, postKingFirstEmailLines, postKingFollowUpStyle, postKingStyleProblems };
