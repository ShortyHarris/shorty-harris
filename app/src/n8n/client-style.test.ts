import { describe, it, expect } from 'vitest';
import { createRequire } from 'node:module';
import { readFileSync, mkdtempSync, readdirSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { tmpdir } from 'node:os';
import { execFileSync } from 'node:child_process';

// Per-client email style (n8n/code/client-style.js), the shared code behind WF2, WF19 and
// WF5's "Client Style" and "Client Style Check" nodes.
const require = createRequire(import.meta.url);
const cs = require('../../../n8n/code/client-style.js');

const client = { id: 'pk', business_name: 'PostKing', business_type: 'marketing agency', location: 'Austin, TX', representative_name: 'Nat', contact_name: 'Dite Gashi' };
const prospect = { business_name: 'Breathe Pilates', category: 'pilates studio', location: 'Denver, CO', contact_name: 'Sarah' };
const style = {
  id: 'v1',
  sender_name: 'Nat',
  style_prompt: [
    'MIDDLE: their problem and the benefit. Marketing takes time and freelancers cost a lot, so PostKing keeps their social media posting going and more people visit their website. Say it in plain words, do not describe the software.',
    'Never open with PostKing or what PostKing builds. No links. No praise, no hype, no jargon.',
    'Follow-up subject: marketing help for {business}',
  ].join('\n'),
  offer: 'a free 30-minute audit with a marketing expert',
  ask_type: 'reply',
  ask_value: 'interested',
  length: 'standard',
  example_email: null,
};
const good = 'Hello Sarah,\n\nBreathe Pilates runs classes across Denver but the Instagram has been quiet since August.\n\nMarketing takes time and freelancers cost a lot. PostKing keeps your posting going so more people visit your website.\n\nWe would like to offer a free 30-minute audit with a marketing expert. Just reply "interested" and we will set it up.\n\nBest,\nNat\nPostKing\n\n--\nPostKing\nAustin';

describe('first email prompt', () => {
  it('builds the PostKing rules from the saved style', () => {
    const p = cs.buildFirstEmailPrompt({ style, client, prospect, observation: 'Their Instagram has not posted since August.' });
    expect(p).toContain('Sender representative name: Nat.');
    expect(p).toContain('- OPENING: one sentence about the recipient\'s business, built from this verified research and nothing else: Their Instagram has not posted since August.');
    expect(p).toContain('- ASK: a free 30-minute audit with a marketing expert. They only need to reply "interested". Do not ask for a call, a meeting, a demo or a time.');
    expect(p).toContain('- SIGN-OFF: "Best," on its own line, then "Nat", then "PostKing" on the line below. Never any other name.');
    expect(p).toContain('Paragraph 3: two sentences, the free 30-minute audit with a marketing expert and the "interested" reply (20 to 30 words).');
    expect(p).not.toMatch(/follow-up subject/i);
  });
  it('says nothing about research when there is none', () => {
    const p = cs.buildFirstEmailPrompt({ style, client, prospect, observation: '' });
    expect(p).toContain('No research was found for this recipient');
  });
  it('uses the length setting for other lengths', () => {
    const p = cs.buildFirstEmailPrompt({ style: { ...style, length: 'short' }, client, prospect, observation: '' });
    expect(p).toContain('The body MUST be 40 to 70 words');
  });
});

describe('follow-up style', () => {
  it('drops rule labels and keeps the ask and sign-off', () => {
    const s = cs.followUpStyle(style, client);
    expect(s).toContain('exactly 2 or 3 short sentences');
    expect(s).toContain('Their problem and the benefit.');
    expect(s).toContain('They only need to reply "interested".');
    expect(s).toContain('then "Nat", then "PostKing"');
  });
  it('fills the follow-up subject template', () => {
    expect(cs.followUpSubject(style, 'Breathe Pilates')).toBe('marketing help for Breathe Pilates');
    expect(cs.followUpSubject(style, 'The Very Long Named Wellness And Pilates Studio')).toBe('marketing help for you');
    expect(cs.followUpSubject({ ...style, style_prompt: 'No links.' }, 'X')).toBe('');
  });
  it('reads "no links" from the style text', () => {
    expect(cs.saysNoLinks(style)).toBe(true);
    expect(cs.saysNoLinks({ ...style, style_prompt: 'Friendly.' })).toBe(false);
  });
});

describe('style check', () => {
  const check = (body: string, type = 'initial') => cs.styleProblems(body, type, style, client);
  it('passes a good email', () => {
    expect(check(good)).toEqual({ hard: [], soft: [] });
  });
  it('catches a wrong sign-off', () => {
    expect(check(good.replace('Nat\nPostKing\n\n--', 'Dite\nPostKing\n\n--')).hard).toContain('sign-off is not Nat / PostKing');
  });
  it('catches the client contact named in the body', () => {
    expect(check(good.replace('Hello Sarah,', 'Hello Sarah, Dite here.')).hard).toContain('real name in the email');
  });
  it('does not count a contact name that is part of the business name', () => {
    const sb = { ...client, business_name: 'Sandbox (Ian Stellmach)', contact_name: 'Ian Stellmach' };
    const st = { ...style, sender_name: 'Ian', ask_value: 'yes please', style_prompt: 'No links.' };
    const body = 'Hello,\n\nA line.\n\nJust reply yes please.\n\nBest,\nIan\nSandbox (Ian Stellmach)\n\nThis is a commercial message';
    expect(cs.styleProblems(body, 'initial', st, sb).hard).toEqual([]);
  });
  it('catches a link, a call ask, a placeholder and opening with the product', () => {
    expect(check(good.replace('website.', 'website at https://x.com.')).hard).toContain('link in the body');
    expect(check(good.replace('Just reply', 'Book a call or reply')).hard).toContain('asks for a call');
    expect(check(good.replace('Hello Sarah,', 'Hello [Name],')).hard).toContain('placeholder text');
    expect(check(good.replace('Breathe Pilates runs', 'PostKing helps')).hard).toContain('opens with the product');
  });
  it('catches a missing ask', () => {
    expect(check(good.replace('"interested"', '"yes"')).hard).toContain('missing the "interested" ask');
  });
  it('only warns on length', () => {
    const fu = 'Hello,\n\nOne. Two. Three. Four. Five. Reply interested.\n\nBest,\nNat\nPostKing';
    expect(check(fu, 'follow_up_d3')).toEqual({ hard: [], soft: ['follow-up has 6 sentences'] });
  });
});

describe('generated n8n node code', () => {
  it('builds every node file and each one parses', () => {
    const out = mkdtempSync(join(tmpdir(), 'cs-nodes-'));
    execFileSync('node', [resolve(__dirname, '../../../n8n/code/build-client-style-nodes.js'), out]);
    const files = readdirSync(out);
    expect(files.sort()).toEqual(['followup-client-style-check.js', 'followup-client-style.js', 'wf2-client-style-check.js', 'wf2-client-style.js']);
    for (const f of files) {
      const code = readFileSync(join(out, f), 'utf8');
      expect(() => new Function('$', '$input', code)).not.toThrow();
    }
  });
});
