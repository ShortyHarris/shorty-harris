import { describe, it, expect } from 'vitest';
import { hasBookingLink, bookingLinkFromStyle, isBookingLink } from './salesAgent';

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

describe('bookingLinkFromStyle', () => {
  it('returns the trimmed link, or null when the ask is not a web link', () => {
    expect(bookingLinkFromStyle({ ask_type: 'call', ask_value: ' https://cal.com/acme ' })).toBe('https://cal.com/acme');
    expect(bookingLinkFromStyle({ ask_type: 'call', ask_value: 'call me on 777 123 456' })).toBeNull();
    expect(bookingLinkFromStyle({ ask_type: 'reply', ask_value: 'https://cal.com/acme' })).toBeNull();
  });
});

describe('isBookingLink', () => {
  it('accepts http(s) links with a real host', () => {
    expect(isBookingLink('https://calendly.com/acme/15min')).toBe(true);
    expect(isBookingLink('http://acme.example/book?x=1')).toBe(true);
  });
  it('rejects other schemes, spaces, bare words and very long links', () => {
    expect(isBookingLink('javascript:alert(1)')).toBe(false);
    expect(isBookingLink('cal.com/acme')).toBe(false);
    expect(isBookingLink('https://cal.com/ac me')).toBe(false);
    expect(isBookingLink('https://localhost')).toBe(false);
    expect(isBookingLink('https://a.co/' + 'x'.repeat(500))).toBe(false);
    expect(isBookingLink('')).toBe(false);
  });
});
