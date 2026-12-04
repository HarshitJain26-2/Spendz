import { describe, it, expect } from 'vitest';
import {
  generateInviteCode,
  createInvitePayload,
  parseInviteCodeFromUrlOrInput,
  SPENDZ_INVITE_PREFIX,
} from '@/utils/inviteCode';

describe('Group Invite Code & Deep Link Parsing', () => {
  it('generates formatted invite codes with group prefix', () => {
    const code = generateInviteCode('Goa Trip');
    expect(code).toMatch(/^GT-[23456789ABCDEFGHJKLMNPQRSTUVWXYZ]{6}$/);
  });

  it('creates valid spendz:// deep link payload', () => {
    const payload = createInvitePayload('gt-7k4p9x');
    expect(payload).toBe(`${SPENDZ_INVITE_PREFIX}GT-7K4P9X`);
  });

  it('parses direct codes, spendz:// URLs, and https URLs', () => {
    expect(parseInviteCodeFromUrlOrInput('gt-7k4p9x')).toBe('GT-7K4P9X');
    expect(parseInviteCodeFromUrlOrInput('spendz://group-invite/GT-7K4P9X')).toBe('GT-7K4P9X');
    expect(parseInviteCodeFromUrlOrInput('https://spendz.app/group-invite/GP-9X2M4K?foo=1')).toBe('GP-9X2M4K');
    expect(parseInviteCodeFromUrlOrInput('not-a-valid-code!')).toBeNull();
  });
});
