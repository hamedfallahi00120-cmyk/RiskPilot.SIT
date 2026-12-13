import { describe, expect, it } from 'vitest';
import { validateAccountEnvironmentMatch } from '@domain/integration/account-environment';

const REAL_DESTINATION = { isDemo: false, environment: 'live' } as const;
const DEMO_DESTINATION = { isDemo: true, environment: 'demo' } as const;

describe('validateAccountEnvironmentMatch', () => {
  it('accepts exact real-to-real and demo-to-demo matches', () => {
    expect(validateAccountEnvironmentMatch('real', REAL_DESTINATION)).toEqual({
      ok: true,
      isDemo: false,
    });
    expect(validateAccountEnvironmentMatch('demo', DEMO_DESTINATION)).toEqual({
      ok: true,
      isDemo: true,
    });
  });

  it('rejects both cross-environment directions', () => {
    expect(validateAccountEnvironmentMatch('real', DEMO_DESTINATION)).toMatchObject({
      ok: false,
      code: 'REAL_SOURCE_TO_DEMO_DESTINATION',
    });
    expect(validateAccountEnvironmentMatch('demo', REAL_DESTINATION)).toMatchObject({
      ok: false,
      code: 'DEMO_SOURCE_TO_REAL_DESTINATION',
    });
  });

  it('rejects contest and unknown account kinds for every destination', () => {
    for (const kind of ['contest', 'unknown'] as const) {
      const code = kind === 'contest' ? 'CONTEST_ACCOUNT_REJECTED' : 'UNKNOWN_ACCOUNT_REJECTED';
      expect(validateAccountEnvironmentMatch(kind, REAL_DESTINATION)).toMatchObject({
        ok: false,
        code,
      });
      expect(validateAccountEnvironmentMatch(kind, DEMO_DESTINATION)).toMatchObject({
        ok: false,
        code,
      });
    }
  });

  it('rejects contradictory destination account metadata', () => {
    expect(
      validateAccountEnvironmentMatch('real', { isDemo: true, environment: 'live' }),
    ).toMatchObject({ ok: false, code: 'ACCOUNT_ENVIRONMENT_CONTRADICTION' });
    expect(
      validateAccountEnvironmentMatch('demo', { isDemo: false, environment: 'demo' }),
    ).toMatchObject({ ok: false, code: 'ACCOUNT_ENVIRONMENT_CONTRADICTION' });
  });

  it('classifies legacy events from the explicit destination designation', () => {
    expect(validateAccountEnvironmentMatch(null, REAL_DESTINATION)).toEqual({
      ok: true,
      isDemo: false,
    });
    expect(validateAccountEnvironmentMatch(null, DEMO_DESTINATION)).toEqual({
      ok: true,
      isDemo: true,
    });
  });

  it('does not leak account identifiers in rejection messages', () => {
    const result = validateAccountEnvironmentMatch('real', DEMO_DESTINATION);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.message).not.toMatch(/mt5fp1_|fingerprint|login/i);
    }
  });
});
