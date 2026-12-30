import {
  evaluateRecovery,
  type RecoveryOutcome,
  type RecoverySuggestion,
  type ValidationReport,
} from './environmentRecovery';

export type RecoveryExecutionResult =
  | {
      status: 'confirmation-required';
      outcome: null;
      report: null;
    }
  | {
      status: 'completed';
      outcome: RecoveryOutcome;
      report: ValidationReport;
    }
  | {
      status: 'failed';
      outcome: 'recovery-failed';
      report: null;
      error: unknown;
    };

export interface RecoveryExecutionHandlers {
  redeployDesign: (resources: RecoverySuggestion['resources']) => Promise<void>;
  reviewUnhealthy: (resources: RecoverySuggestion['resources']) => Promise<void>;
  waitForEnvironment: () => Promise<void>;
  revalidate: () => Promise<ValidationReport>;
}

const DEFAULT_MAX_VALIDATION_ATTEMPTS = 3;

function shouldRetryValidation(outcome: RecoveryOutcome): boolean {
  return outcome === 'environment-unavailable' || outcome === 'validation-inconclusive';
}

export async function executeRecoverySuggestion(input: {
  suggestion: RecoverySuggestion;
  before: ValidationReport;
  confirmed: boolean;
  handlers: RecoveryExecutionHandlers;
  maxValidationAttempts?: number;
}): Promise<RecoveryExecutionResult> {
  const {
    suggestion,
    before,
    confirmed,
    handlers,
    maxValidationAttempts = DEFAULT_MAX_VALIDATION_ATTEMPTS,
  } = input;

  if (suggestion.requiresConfirmation && !confirmed) {
    return {
      status: 'confirmation-required',
      outcome: null,
      report: null,
    };
  }

  if (
    !Number.isInteger(maxValidationAttempts) ||
    maxValidationAttempts < 1 ||
    maxValidationAttempts > 5
  ) {
    throw new RangeError('maxValidationAttempts must be an integer between 1 and 5.');
  }

  try {
    // Execute the selected recovery action exactly once.
    switch (suggestion.action) {
      case 'redeploy-design':
        await handlers.redeployDesign(suggestion.resources);
        break;

      case 'review-unhealthy':
        await handlers.reviewUnhealthy(suggestion.resources);
        break;

      case 'wait-for-environment':
        await handlers.waitForEnvironment();
        break;

      case 'retry-validation':
        break;
    }

    // Retry validation only. Never repeat the recovery action.
    let report: ValidationReport | null = null;
    let outcome: RecoveryOutcome = 'validation-inconclusive';

    for (let attempt = 1; attempt <= maxValidationAttempts; attempt += 1) {
      report = await handlers.revalidate();
      outcome = evaluateRecovery({ before, after: report });

      if (!shouldRetryValidation(outcome)) {
        break;
      }
    }

    if (!report) {
      throw new Error('Recovery validation did not produce a report.');
    }

    return {
      status: 'completed',
      outcome,
      report,
    };
  } catch (error) {
    return {
      status: 'failed',
      outcome: 'recovery-failed',
      report: null,
      error,
    };
  }
}
