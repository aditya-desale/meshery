import { describe, expect, it, vi } from 'vitest';
import { executeRecoverySuggestion } from './environmentRecoveryExecution';
import type { ValidationReport } from './environmentRecovery';

const before: ValidationReport = {
  status: 'partial',
  checks: [],
  problems: [],
  affectedSteps: [],
  unresolvedResources: [],
};

const ready: ValidationReport = {
  status: 'ready',
  checks: [],
  problems: [],
  affectedSteps: [],
  unresolvedResources: [],
};

const unavailable: ValidationReport = {
  status: 'environment-unavailable',
  checks: [],
  problems: [],
  affectedSteps: [],
  unresolvedResources: [],
};

const handlers = () => ({
  redeployDesign: vi.fn().mockResolvedValue(undefined),
  reviewUnhealthy: vi.fn().mockResolvedValue(undefined),
  waitForEnvironment: vi.fn().mockResolvedValue(undefined),
  revalidate: vi.fn().mockResolvedValue(ready),
});

describe('executeRecoverySuggestion', () => {
  it('requires confirmation before redeploying a design', async () => {
    const actions = handlers();

    const result = await executeRecoverySuggestion({
      suggestion: {
        action: 'redeploy-design',
        resources: [{ kind: 'Deployment', name: 'nginx' }],
        requiresConfirmation: true,
      },
      before,
      confirmed: false,
      handlers: actions,
    });

    expect(result.status).toBe('confirmation-required');
    expect(actions.redeployDesign).not.toHaveBeenCalled();
    expect(actions.revalidate).not.toHaveBeenCalled();
  });

  it('redeploys only once after confirmation and revalidates', async () => {
    const actions = handlers();
    const resources = [{ kind: 'Deployment', name: 'nginx' }];

    const result = await executeRecoverySuggestion({
      suggestion: {
        action: 'redeploy-design',
        resources,
        requiresConfirmation: true,
      },
      before,
      confirmed: true,
      handlers: actions,
    });

    expect(actions.redeployDesign).toHaveBeenCalledOnce();
    expect(actions.redeployDesign).toHaveBeenCalledWith(resources);
    expect(actions.revalidate).toHaveBeenCalledOnce();
    expect(result.status).toBe('completed');

    if (result.status === 'completed') {
      expect(result.outcome).toBe('recovered');
      expect(result.report.status).toBe('ready');
    }
  });

  it('does not report success when redeployment fails', async () => {
    const actions = handlers();
    actions.redeployDesign.mockRejectedValue(new Error('Deployment failed'));

    const result = await executeRecoverySuggestion({
      suggestion: {
        action: 'redeploy-design',
        resources: [{ kind: 'Deployment', name: 'nginx' }],
        requiresConfirmation: true,
      },
      before,
      confirmed: true,
      handlers: actions,
    });

    expect(result.status).toBe('failed');
    expect(actions.redeployDesign).toHaveBeenCalledOnce();
    expect(actions.revalidate).not.toHaveBeenCalled();
  });

  it('retries unavailable environment validation and stops when ready', async () => {
    const actions = handlers();

    actions.revalidate.mockResolvedValueOnce(unavailable).mockResolvedValueOnce(ready);

    const result = await executeRecoverySuggestion({
      suggestion: {
        action: 'retry-validation',
        resources: [],
        requiresConfirmation: false,
      },
      before,
      confirmed: false,
      handlers: actions,
    });

    expect(actions.revalidate).toHaveBeenCalledTimes(2);
    expect(result.status).toBe('completed');

    if (result.status === 'completed') {
      expect(result.outcome).toBe('recovered');
    }
  });

  it('stops after the maximum validation attempts', async () => {
    const actions = handlers();
    actions.revalidate.mockResolvedValue(unavailable);

    const result = await executeRecoverySuggestion({
      suggestion: {
        action: 'retry-validation',
        resources: [],
        requiresConfirmation: false,
      },
      before,
      confirmed: false,
      handlers: actions,
      maxValidationAttempts: 3,
    });

    expect(actions.revalidate).toHaveBeenCalledTimes(3);
    expect(result.status).toBe('completed');

    if (result.status === 'completed') {
      expect(result.outcome).toBe('environment-unavailable');
    }
  });

  it('never repeats deployment during validation retries', async () => {
    const actions = handlers();
    actions.revalidate
      .mockResolvedValueOnce(unavailable)
      .mockResolvedValueOnce(unavailable)
      .mockResolvedValueOnce(ready);

    await executeRecoverySuggestion({
      suggestion: {
        action: 'redeploy-design',
        resources: [{ kind: 'Deployment', name: 'nginx' }],
        requiresConfirmation: true,
      },
      before,
      confirmed: true,
      handlers: actions,
    });

    expect(actions.redeployDesign).toHaveBeenCalledOnce();
    expect(actions.revalidate).toHaveBeenCalledTimes(3);
  });

  it('rejects invalid retry limits', async () => {
    const actions = handlers();

    await expect(
      executeRecoverySuggestion({
        suggestion: {
          action: 'retry-validation',
          resources: [],
          requiresConfirmation: false,
        },
        before,
        confirmed: false,
        handlers: actions,
        maxValidationAttempts: 0,
      }),
    ).rejects.toThrow(RangeError);

    expect(actions.revalidate).not.toHaveBeenCalled();
  });
});
