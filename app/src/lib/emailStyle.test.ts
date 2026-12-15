import { describe, expect, it } from 'vitest';
import {
  changedParagraphs, describeStyle, initialOf, paragraphs, pickFields, sameStyle, styleErrorMessage, suggestions,
  summaryParts, type StyleFields,
} from './emailStyle';

const base: StyleFields = {
  sender_name: 'Nat',
  style_prompt: 'Never open with PostKing. No links.\nFollow-up subject: marketing help for {business}',
  offer: 'A free 30-minute audit with a marketing expert',
  ask_type: 'reply',
  ask_value: 'interested',
  length: 'standard',
  example_email: null,
};

describe('pickFields and sameStyle', () => {
  it('keeps only the style fields of a saved row', () => {
    const row = { ...base, id: 'x', version: 3, client_id: 'c', is_active: true } as unknown as StyleFields;
    expect(pickFields(row)).toEqual(base);
    expect(pickFields(null)).toBeNull();
  });
  it('treats null and empty text as the same, and notices real changes', () => {
    expect(sameStyle(base, { ...base, example_email: '' as unknown as null })).toBe(true);
    expect(sameStyle(base, { ...base, length: 'short' })).toBe(false);
    expect(sameStyle(null, null)).toBe(true);
    expect(sameStyle(base, null)).toBe(false);
  });
});

describe('summaryParts', () => {
  it('turns the AI summary into short tappable parts', () => {
    const parts = summaryParts({ signed_by: 'Nat, PostKing', asks_for: 'a reply saying "interested"', length: 'medium, 65 to 95 words', offer: 'A free audit' });
    expect(parts.map((p) => p.text)).toEqual(['signed by Nat, PostKing', 'asks for a reply saying "interested"', 'offers a free audit', 'medium']);
    expect(parts[0].prompt).toBe('Sign the emails as ');
  });
  it('leaves the offer out when there is none', () => {
    expect(summaryParts({ signed_by: 'Acme', asks_for: 'a reply', length: 'short, 40 to 70 words', offer: '' }).map((p) => p.key)).toEqual(['sender_name', 'ask', 'length']);
    expect(summaryParts(null)).toEqual([]);
  });
});

describe('describeStyle', () => {
  it('describes a saved style without the AI', () => {
    expect(describeStyle(base, { business_name: 'PostKing', representative_name: 'Dite' }))
      .toBe('Signed by Nat · offer a free 30-minute audit with a marketing expert · ask them to reply "interested" · medium length');
  });
  it('falls back to the representative, then the business', () => {
    expect(describeStyle({ ...base, sender_name: null, offer: null, ask_type: 'call' }, { business_name: 'Acme', representative_name: 'Sam' }))
      .toBe('Signed by Sam · ask for a short call · medium length');
    expect(describeStyle(null, { business_name: 'Acme', representative_name: null }))
      .toBe('Our standard emails: friendly and plain, signed by Acme.');
  });
});

describe('suggestions', () => {
  it('only suggests what the style does not do yet, at most four', () => {
    const labels = suggestions(base, 'initial').map((c) => c.label);
    expect(labels).toContain('Shorter');
    expect(labels).not.toContain('No links');
    expect(labels).not.toContain('Just ask for a reply');
    expect(labels.length).toBeLessThanOrEqual(4);
  });
  it('offers a follow-up suggestion first on the follow-up', () => {
    expect(suggestions(base, 'follow_up')[0].label).toBe('Shorter follow-ups');
    expect(suggestions({ ...base, style_prompt: '', ask_value: null, length: 'short' }, 'initial').map((c) => c.label))
      .toEqual(['Open with their problem', 'Just ask for a reply', 'No links', 'Friendlier']);
    expect(suggestions(null, 'initial')).toEqual([]);
  });
});

describe('paragraphs and changedParagraphs', () => {
  const before = 'Hello,\n\nBreathe Pilates is new in town.\n\nJust reply "interested".\n\nBest,\nNat\nPostKing';
  it('splits on blank lines and keeps the sign-off together', () => {
    expect(paragraphs(before)).toEqual(['Hello,', 'Breathe Pilates is new in town.', 'Just reply "interested".', 'Best,\nNat\nPostKing']);
  });
  it('marks only the paragraphs that are new', () => {
    const after = paragraphs('Hello,\n\nBreathe Pilates is new in town.\n\nWe can keep your posts going.\n\nBest,\nNat\nPostKing');
    expect(changedParagraphs(paragraphs(before), after)).toEqual([false, false, true, false]);
    expect(changedParagraphs(null, after)).toEqual([false, false, false, false]);
  });
});

describe('small helpers', () => {
  it('initialOf and styleErrorMessage', () => {
    expect(initialOf('nat, PostKing')).toBe('N');
    expect(initialOf('  ')).toBe('?');
    expect(styleErrorMessage('rate_limited')).toMatch(/last hour/);
    expect(styleErrorMessage('weird')).toBe('Something went wrong (weird). Try again.');
  });
});
