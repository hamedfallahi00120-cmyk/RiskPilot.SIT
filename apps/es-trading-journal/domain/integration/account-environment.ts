import type { TradingEnvironment } from '@domain/trading/types';
import type { IntegrationAccountKind } from './types';

/**
 * The only two account environments an MT5 import may target. The journal deliberately
 * rejects every other classification instead of guessing one.
 */
export type AccountEnvironmentClass = 'real' | 'demo';

export type AccountEnvironmentRejectionCode =
  | 'CONTEST_ACCOUNT_REJECTED'
  | 'UNKNOWN_ACCOUNT_REJECTED'
  | 'ACCOUNT_ENVIRONMENT_CONTRADICTION'
  | 'REAL_SOURCE_TO_DEMO_DESTINATION'
  | 'DEMO_SOURCE_TO_REAL_DESTINATION';

export type AccountEnvironmentValidation =
  | { ok: true; isDemo: boolean }
  | { ok: false; code: AccountEnvironmentRejectionCode; message: string };

export interface DestinationAccountEnvironment {
  isDemo: boolean;
  environment: TradingEnvironment;
}

const REAL_ENVIRONMENTS: ReadonlySet<TradingEnvironment> = new Set(['live', 'prop']);

function contradiction(message: string): Extract<AccountEnvironmentValidation, { ok: false }> {
  return { ok: false, code: 'ACCOUNT_ENVIRONMENT_CONTRADICTION', message };
}

/**
 * The single authoritative gate for MT5 account environment matching.
 *
 * `sourceAccountKind` comes from the event (`account_kind`). Legacy `mt5-riskpilot/1.0`
 * events carry no account kind; their classification is taken from the explicitly mapped
 * destination account, which is the approved legacy policy.
 *
 * A destination is authoritative only through its explicit `isDemo` designation. Its
 * `environment` label is used to detect contradictions, never to infer the designation.
 */
export function validateAccountEnvironmentMatch(
  sourceAccountKind: IntegrationAccountKind | null | undefined,
  destination: DestinationAccountEnvironment,
): AccountEnvironmentValidation {
  if (sourceAccountKind === 'contest') {
    return {
      ok: false,
      code: 'CONTEST_ACCOUNT_REJECTED',
      message: 'Contest account events cannot be imported into the journal.',
    };
  }
  if (sourceAccountKind === 'unknown') {
    return {
      ok: false,
      code: 'UNKNOWN_ACCOUNT_REJECTED',
      message: 'Events with an unknown account kind cannot be imported into the journal.',
    };
  }
  if (destination.environment === 'demo' && !destination.isDemo) {
    return contradiction(
      'The mapped account has a demo environment label but is not designated as a demo account.',
    );
  }
  if (REAL_ENVIRONMENTS.has(destination.environment) && destination.isDemo) {
    return contradiction(
      'The mapped account is designated as a demo account but has a live environment label.',
    );
  }
  if (sourceAccountKind === 'real' && destination.isDemo) {
    return {
      ok: false,
      code: 'REAL_SOURCE_TO_DEMO_DESTINATION',
      message: 'A real MT5 account cannot be imported into a demo journal account.',
    };
  }
  if (sourceAccountKind === 'demo' && !destination.isDemo) {
    return {
      ok: false,
      code: 'DEMO_SOURCE_TO_REAL_DESTINATION',
      message: 'A demo MT5 account cannot be imported into a real journal account.',
    };
  }
  return { ok: true, isDemo: destination.isDemo };
}
