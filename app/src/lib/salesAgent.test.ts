import { describe, it, expect } from 'vitest';
import { hasBookingLink } from './salesAgent';

describe('hasBookingLink', () => {
  it('needs a call, meeting or link ask with a value', () => {
    expect(hasBookingLink({ ask_type: 'call', ask_value: 'https://cal.com/acme' })).toBe(true);
    expect(hasBookingLink({ ask_type: 'meeting', ask_value: 'https://calendly.com/acme/15' })).toBe(true);
    expect(hasBookingLink({ ask_type: 'link', ask_value: 'https://acme.example/book' })).toBe(true);
  });
  it('is false for a plain reply ask, an empty value or no style', () => {
    expect(hasBookingLink({ ask_type: 'reply', ask_value: 'https://cal.com/acme' })).toBe(false);
    expect(hasBookingLink({ ask_type: 'call', ask_value: '   ' })).toBe(false);
    expect(hasBookingLink({ ask_type: 'call', ask_value: null })).toBe(false);
    expect(hasBookingLink(null)).toBe(false);
  });
});
