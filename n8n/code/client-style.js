// Per-client email style. Read from the client's active row in email_style_versions
// (see supabase/migrations/20261215070000_email_style_versions.sql) and used by every writer:
//   WF2  > Client Style        (first email prompt)   uses buildFirstEmailPrompt
//   WF2  > Client Style Check  (after Localize Copy)  uses styleProblems
//   WF19 / WF5 > Client Style  (follow-up prompt)     uses followUpStyle
//   WF19 / WF5 > Client Style Check                   uses styleProblems + followUpSubject
// n8n Code nodes cannot import files, so build-client-style-nodes.js pastes this file
// into each node, followed by that node's own short tail. Edit here, then rebuild and
// update the nodes; never edit the copies in n8n by hand.
//
// A client with no active style gets exactly the old prompts: every function below is
// only called when a style row exists.
//
// Style fields: sender_name, style_prompt, offer, ask_type (reply|call|meeting|link|other),
// ask_value, length (short|standard|long), example_email.
// style_prompt is free text, one rule per line. A line that starts with
// "Follow-up subject:" is not a rule for the writer: it is the subject template for
// follow-ups, with {business} standing for the recipient's business name.

const LENGTHS = {
  short: { words: [40, 70], paragraphs: 'two short paragraphs', fuSentences: '2', fuRange: [1, 3], soft: [30, 85] },
  standard: { words: [65, 95], paragraphs: 'three paragraphs', fuSentences: '2 or 3', fuRange: [2, 4], soft: [50, 115] },
  long: { words: [90, 130], paragraphs: 'three or four paragraphs', fuSentences: '3 or 4', fuRange: [3, 5], soft: [75, 150] }
};

function styleLength(style) {
  return LENGTHS[style && style.length] || LENGTHS.standard;
}

function styleSender(style, client) {
  return String((style && style.sender_name) || (client && client.representative_name) || '').trim();
}

function styleRules(style) {
  return String((style && style.style_prompt) || '')
    .split('\n')
    .map(function (l) { return l.trim().replace(/^[-*•]\s*/, ''); })
    .filter(function (l) { return l && !/^follow-up subject\s*:/i.test(l); });
}

function saysNoLinks(style) {
  return /\bno links?\b|\bnever (include |add )?(a )?links?\b|\bwithout links?\b/i.test(String((style && style.style_prompt) || ''));
}

function saysNeverOpenWithProduct(style) {
  return /\bnever open with\b/i.test(String((style && style.style_prompt) || ''));
}

// One sentence describing the ask, for both first emails and follow-ups.
function askLine(style) {
  const offer = String(style.offer || '').trim().replace(/\.$/, '');
  const value = String(style.ask_value || '').trim();
  const lead = offer ? offer + '. ' : '';
  switch (style.ask_type) {
    case 'call': return lead + 'Ask for a short call' + (value ? ' (' + value + ')' : '') + '. One clear ask, no pressure.';
    case 'meeting': return lead + 'Ask for a meeting' + (value ? ' (' + value + ')' : '') + '. One clear ask, no pressure.';
    case 'link': return lead + (value ? 'Point them to ' + value + ' as the one next step.' : 'One clear next step.');
    case 'other': return lead + (value ? value.replace(/\.?$/, '.') : 'One clear next step.');
    default: // reply
      return lead + (value ? 'They only need to reply "' + value + '". ' : 'They only need to reply. ') + 'Do not ask for a call, a meeting, a demo or a time.';
  }
}

// What the last paragraph carries, in words, for the BODY SHAPE line.
function closingDesc(style) {
  const offer = String(style.offer || '').trim().replace(/\.$/, '');
  const value = String(style.ask_value || '').trim();
  const ask = (style.ask_type || 'reply') === 'reply' && value ? 'the "' + value + '" reply' : 'the ask';
  return offer ? offer.replace(/^an? /i, 'the ') + ' and ' + ask : 'the offer and ' + ask;
}

function signOffLine(style, client) {
  const sender = styleSender(style, client);
  const biz = String((client && client.business_name) || '').trim();
  if (sender) return 'SIGN-OFF: "Best," on its own line, then "' + sender + '", then "' + biz + '" on the line below. Never any other name.';
  return 'SIGN-OFF: "Best," on its own line, then "' + biz + '" on the line below. Never a person\'s name.';
}

// The full first-email prompt for an English campaign with an active style.
// ctx: { style, client, prospect, observation }
function buildFirstEmailPrompt(ctx) {
  const style = ctx.style, c = ctx.client || {}, p = ctx.prospect || {};
  const L = styleLength(style);
  const biz = String(c.business_name || '').trim();
  const sender = styleSender(style, c);
  const lines = [];
  lines.push('Write the outreach email: first a SUBJECT line, then the body.');
  lines.push('');
  lines.push('SENDER: ' + biz + ' (' + (c.business_type || '') + ', ' + (c.location || '') + ').');
  lines.push(sender ? 'Sender representative name: ' + sender + '.' : 'Sender representative name: (none provided, sign off with the business name only).');
  lines.push('');
  lines.push('RECIPIENT: ' + (p.business_name || '') + ', a ' + (p.category || 'business') + ' in ' + (p.location || '') + '.');
  lines.push('Recipient contact name: ' + (p.contact_name || '(not known)') + '.');
  lines.push('');
  lines.push('CLIENT STYLE (follow this exactly; it sets tone, angle, offer, ask and length):');
  if (ctx.observation) {
    lines.push('- OPENING: one sentence about the recipient\'s business, built from this verified research and nothing else: ' + ctx.observation);
  } else {
    lines.push('- OPENING: one sentence about the recipient\'s business, using only the business name, type and town given in the RECIPIENT line. No research was found for this recipient, so say nothing about their website, social pages, followers, content or results.');
  }
  styleRules(style).forEach(function (r) { lines.push('- ' + r); });
  lines.push('- ASK: ' + askLine(style));
  lines.push('- Describe the recipient only with facts in the RECIPIENT line or the research above. Add nothing else about what they do or who they serve.');
  lines.push('- ' + signOffLine(style, c));
  if (style.example_email) {
    lines.push('');
    lines.push('EXAMPLE OF THE CLIENT\'S VOICE (match the tone and shape; never copy its facts, names or details):');
    lines.push(String(style.example_email).trim());
  }
  lines.push('');
  if ((style.length || 'standard') === 'standard') {
    lines.push('BODY SHAPE: greeting, then three paragraphs, then the sign-off. Paragraph 1: one sentence about the recipient\'s business (12 to 20 words). Paragraph 2: two or three sentences on the problem and the benefit (25 to 40 words). Paragraph 3: two sentences, ' + closingDesc(style) + ' (20 to 30 words). The body MUST be 65 to 95 words, not counting the greeting and sign-off; under 60 words is wrong. This length and shape override the shorter limits stated earlier (40 to 80 words, 1 to 2 sentences per paragraph).');
  } else {
    lines.push('BODY SHAPE: greeting, then ' + L.paragraphs + ', then the sign-off. The first paragraph is the one sentence about the recipient\'s business; the last carries the offer and the ask. The body MUST be ' + L.words[0] + ' to ' + L.words[1] + ' words, not counting the greeting and sign-off. This length and shape override any other limits stated earlier.');
  }
  lines.push('');
  lines.push('SUBJECT: lowercase, 3 to 6 words, about the recipient (their business or type of business), for example "marketing for desert mvmt" or "more visitors for your gym". Never about what ' + (biz || 'the sender') + ' sells.');
  lines.push('');
  lines.push('SUBJECT RULES (always):');
  lines.push('- 3 to 6 words, under 50 characters.');
  lines.push('- All lowercase, except the recipient business name and other proper nouns, which keep their normal capitals.');
  lines.push('- It must read as a complete thought, not a label or a list of words.');
  lines.push('- No exclamation marks, no emoji, no quotation marks, no colons.');
  lines.push('- Never the words free, demo, offer, boost, unlock, grow, transform.');
  lines.push('- Never "quick question" or "a quick idea". Never a fake Re: or Fwd: prefix.');
  lines.push('');
  lines.push('OUTPUT FORMAT (exactly this, nothing else):');
  lines.push('SUBJECT: <the subject line>');
  lines.push('<blank line>');
  lines.push('<the email body>');
  return lines.join('\n');
}

// Extra rules for a non-English first email: appended to the default prompt, which
// already handles the language. The sign-off follows the language's own convention.
function firstEmailStyleAppendix(style, client) {
  const lines = ['', 'CLIENT STYLE (follow this; it sets tone, offer and ask, written in the campaign language):'];
  styleRules(style).forEach(function (r) { lines.push('- ' + r); });
  lines.push('- ASK: ' + askLine(style));
  const sender = styleSender(style, client);
  if (sender) lines.push('- Sign with the name "' + sender + '" and then the business name. Never any other name.');
  return lines.join('\n');
}

// The style block for a follow-up prompt (WF19, WF5), English or not.
function followUpStyle(style, client) {
  const L = styleLength(style);
  const parts = ['CLIENT STYLE (follow exactly): exactly ' + L.fuSentences + ' short sentences in the body.'];
  styleRules(style).forEach(function (r) { const t = r.replace(/^[A-Z][A-Z -]+:\s*/, '').replace(/\.?$/, '.'); parts.push(t.charAt(0).toUpperCase() + t.slice(1)); });
  parts.push('Remind them of the offer: ' + askLine(style));
  const sender = styleSender(style, client);
  const biz = String((client && client.business_name) || '').trim();
  parts.push(sender
    ? 'Sign off with "Best," on its own line, then "' + sender + '", then "' + biz + '" on the line below. Never any other name.'
    : 'Sign off with "Best," on its own line, then "' + biz + '". Never a person\'s name.');
  parts.push('This overrides the 70-word limit, the 2-paragraph rule and the closing-line wording in the system message.');
  return parts.join(' ');
}

// Subject for a styled English follow-up, or '' to keep the default.
function followUpSubject(style, businessName) {
  const m = String((style && style.style_prompt) || '').match(/^\s*[-*•]?\s*follow-up subject\s*:\s*(.+)$/im);
  if (!m) return '';
  const biz = String(businessName || '').trim();
  const t = m[1].trim().replace(/^["']|["']$/g, '');
  const withBiz = t.replace(/\{business\}/gi, biz);
  if (biz && withBiz.split(/\s+/).length <= 6 && withBiz.length <= 50) return withBiz;
  return t.replace(/\{business\}/gi, 'you');
}

// Problems with a finished English email body (footer already attached).
// Returns { hard: [...], soft: [...] }; any hard problem holds the email back.
function styleProblems(body, messageType, style, client) {
  const text = String(body || '');
  const idx = text.search(/\n\n(--|This is a commercial message)/);
  const main = (idx >= 0 ? text.slice(0, idx) : text).trim();
  const lines = main.split('\n').map(function (l) { return l.trim(); }).filter(Boolean);
  const hard = [], soft = [];
  const sender = styleSender(style, client);
  const biz = String((client && client.business_name) || '').trim();
  const L = styleLength(style);

  if ((style.ask_type || 'reply') === 'reply' && style.ask_value) {
    const re = new RegExp('\\b' + String(style.ask_value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\b', 'i');
    if (!re.test(main)) hard.push('missing the "' + style.ask_value + '" ask');
  }
  const tail = sender ? [sender, biz] : [biz];
  const last = lines.slice(-tail.length);
  if (last.join('|').toLowerCase() !== tail.join('|').toLowerCase()) hard.push('sign-off is not ' + tail.join(' / '));
  // Other people's names: the client's own contact, when it is not the sender. Only the
  // text above the sign-off is searched, and words that are part of the business name
  // (a contact named in the company name) do not count.
  const other = String((client && client.contact_name) || '').trim();
  const above = lines.slice(0, -tail.length).join('\n');
  if (other && sender && other.toLowerCase() !== sender.toLowerCase()) {
    other.split(/\s+/).filter(function (w) {
      return w.length > 2 && w.toLowerCase() !== sender.toLowerCase() && biz.toLowerCase().indexOf(w.toLowerCase()) < 0;
    }).forEach(function (w) {
      if (new RegExp('\\b' + w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\b', 'i').test(above)) hard.push('real name in the email');
    });
  }
  if ((style.ask_type || 'reply') === 'reply' && /\b(book|schedule)\b.*\b(call|meeting|demo)\b|\bquick (chat|call)\b|\bhop on a call\b|\bjump on a call\b/i.test(main)) hard.push('asks for a call');
  const links = (main.match(/https?:\/\/|www\./gi) || []).length;
  if (saysNoLinks(style) ? links > 0 : links > 1) hard.push('link in the body');
  if (/\[[^\]]*\]/.test(main)) hard.push('placeholder text');
  const bodyOnly = lines.slice(1, -(tail.length + 1));
  if (saysNeverOpenWithProduct(style) && bodyOnly.length && biz) {
    const b = biz.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    if (new RegExp('^(' + b + '|We (build|make|offer)|At ' + b + ')', 'i').test(bodyOnly[0])) hard.push('opens with the product');
  }
  if (messageType === 'initial') {
    const words = bodyOnly.join(' ').split(/\s+/).filter(Boolean).length;
    if (words < L.soft[0] || words > L.soft[1]) soft.push('word count ' + words);
  } else {
    const sentences = (bodyOnly.join(' ').match(/[.!?](\s|$)/g) || []).length;
    if (sentences < L.fuRange[0] || sentences > L.fuRange[1]) soft.push('follow-up has ' + sentences + ' sentences');
  }
  return { hard: hard.filter(function (v, i, a) { return a.indexOf(v) === i; }), soft: soft };
}

if (typeof module !== 'undefined') {
  module.exports = { buildFirstEmailPrompt, firstEmailStyleAppendix, followUpStyle, followUpSubject, styleProblems, styleLength, styleSender, saysNoLinks };
}
