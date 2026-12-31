import { claimSms, resetSmsClaims, smsKey } from '../src/services/smsDedupe';

describe('smsDedupe', () => {
  beforeEach(() => resetSmsClaims());

  it('claims a key once within the window and again once it has expired', () => {
    const key = smsKey('+34611111111', 'Hola', 1760000000000);

    expect(claimSms(key, 0)).toBe(true);
    expect(claimSms(key, 9_000)).toBe(false);
    expect(claimSms(key, 20_001)).toBe(true);
  });

  it('treats a different body or timestamp as a different SMS', () => {
    expect(claimSms(smsKey('+34611111111', 'Hola', 1), 0)).toBe(true);
    expect(claimSms(smsKey('+34611111111', 'Adiós', 1), 0)).toBe(true);
    expect(claimSms(smsKey('+34611111111', 'Hola', 2), 0)).toBe(true);
  });
});
