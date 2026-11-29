import { describe, expect, it } from 'vitest';
import {
  embeddedSignupOptions,
  isTrustedFacebookOrigin,
  parseEmbeddedSignupMessage,
} from '../src/facebook-sdk';

describe('Meta Embedded Signup messages', () => {
  it('uses the single-use state and code response options', () => {
    expect(embeddedSignupOptions('config-1', 'state-1')).toEqual({
      config_id: 'config-1',
      response_type: 'code',
      override_default_response_type: true,
      extras: { setup: {} },
      state: 'state-1',
    });
  });

  it('accepts only HTTPS Facebook origins', () => {
    expect(isTrustedFacebookOrigin('https://facebook.com')).toBe(true);
    expect(isTrustedFacebookOrigin('https://www.facebook.com')).toBe(true);
    expect(isTrustedFacebookOrigin('https://business.facebook.com')).toBe(true);
    expect(isTrustedFacebookOrigin('https://facebook.com.attacker.test')).toBe(false);
    expect(isTrustedFacebookOrigin('http://facebook.com')).toBe(false);
  });

  it('parses only WA Embedded Signup finish, cancel, and error messages', () => {
    expect(
      parseEmbeddedSignupMessage({
        type: 'WA_EMBEDDED_SIGNUP',
        event: 'FINISH',
        data: { phone_number_id: 'phone-1', waba_id: 'waba-1' },
      }),
    ).toEqual({ event: 'FINISH', phoneNumberId: 'phone-1', wabaId: 'waba-1' });
    expect(parseEmbeddedSignupMessage('{"type":"WA_EMBEDDED_SIGNUP","event":"CANCEL"}')).toEqual({
      event: 'CANCEL',
    });
    expect(parseEmbeddedSignupMessage({ type: 'WA_EMBEDDED_SIGNUP', event: 'ERROR' })).toEqual({
      event: 'ERROR',
    });
    expect(parseEmbeddedSignupMessage({ type: 'OTHER', event: 'FINISH' })).toBeNull();
    expect(parseEmbeddedSignupMessage('invalid')).toBeNull();
  });
});
