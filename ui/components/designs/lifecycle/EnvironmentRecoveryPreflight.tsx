import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  extractExpectedResourcesWithIssues,
  suggestRecovery,
  validateEnvironment,
} from '@/utils/environmentRecovery';
import type { TutorialStep, ValidationReport } from '@/utils/environmentRecovery';
import { useEnvironmentRecoveryResources } from '@/utils/hooks/useEnvironmentRecoveryResources';

const EMPTY_TUTORIAL_STEPS: TutorialStep[] = [];

interface EnvironmentRecoveryPreflightProps {
  design: unknown;
  selectedContextIds: string[];
  tutorialSteps?: TutorialStep[];
  onCanProceedChange?: (canProceed: boolean) => void;
  onReportChange?: (report: ValidationReport) => void;
}

export function EnvironmentRecoveryPreflight({
  design,
  selectedContextIds,
  tutorialSteps = EMPTY_TUTORIAL_STEPS,
  onCanProceedChange,
  onReportChange,
}: EnvironmentRecoveryPreflightProps) {
  const { loadResources, clusterIds, isLoading } =
    useEnvironmentRecoveryResources(selectedContextIds);

  const expected = useMemo(() => extractExpectedResourcesWithIssues(design), [design]);

  const [report, setReport] = useState<ValidationReport | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [checking, setChecking] = useState(false);
  const [confirmedFullDesignRedeploy, setConfirmedFullDesignRedeploy] = useState(false);

  const validate = useCallback(async () => {
    setChecking(true);
    setError(null);
    setConfirmedFullDesignRedeploy(false);
    onCanProceedChange?.(false);

    if (clusterIds.length === 0) {
      const unknownReport = validateEnvironment({
        reachability: 'unknown',
        expected: expected.resources,
        live: [],
        steps: tutorialSteps,
        unresolved: expected.unresolved,
      });
      setReport(unknownReport);
      onReportChange?.(unknownReport);
      setError('Select a Kubernetes environment to check its resources.');
      setChecking(false);
      return;
    }

    try {
      const live = await loadResources();
      const nextReport = validateEnvironment({
        reachability: 'reachable',
        expected: expected.resources,
        live,
        steps: tutorialSteps,
        unresolved: expected.unresolved,
      });

      setReport(nextReport);
      onReportChange?.(nextReport);
      onCanProceedChange?.(nextReport.status === 'ready');
    } catch {
      const unknownReport = validateEnvironment({
        reachability: 'unknown',
        expected: expected.resources,
        live: [],
        steps: tutorialSteps,
        unresolved: expected.unresolved,
      });
      setReport(unknownReport);
      onReportChange?.(unknownReport);
      setError(
        'Could not retrieve MeshSync resources. The environment status could not be confirmed.',
      );
    } finally {
      setChecking(false);
    }
  }, [
    clusterIds,
    expected.resources,
    expected.unresolved,
    loadResources,
    onCanProceedChange,
    tutorialSteps,
  ]);

  useEffect(() => {
    void validate();
  }, [validate]);

  const suggestions = report ? suggestRecovery(report) : [];
  const requiresFullDesignConfirmation = report?.status === 'empty' || report?.status === 'partial';

  const handleConfirmationChange = (checked: boolean) => {
    setConfirmedFullDesignRedeploy(checked);
    onCanProceedChange?.(checked);
  };

  return (
    <div style={{ padding: '16px' }}>
      <h3>Environment recovery preflight</h3>
      <p>Checking the selected Kubernetes environment against the saved Meshery design.</p>

      {checking || isLoading ? <p>Checking environment resources…</p> : null}

      {report ? (
        <>
          <p>
            <strong>Environment status:</strong> {report.status}
          </p>

          <h4>Resource validation</h4>
          <pre style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>
            {JSON.stringify(report.checks, null, 2)}
          </pre>

          <h4>Affected tutorial steps</h4>
          {report.affectedSteps.length > 0 ? (
            <ul>
              {report.affectedSteps.map((step) => (
                <li key={step.id}>{step.title}</li>
              ))}
            </ul>
          ) : (
            <p>No affected tutorial steps were identified.</p>
          )}

          {report.unresolvedResources.length > 0 ? (
            <>
              <h4>Resources that could not be resolved</h4>
              <pre style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>
                {JSON.stringify(report.unresolvedResources, null, 2)}
              </pre>
            </>
          ) : null}

          <h4>Recovery suggestions</h4>
          {suggestions.length > 0 ? (
            <pre style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>
              {JSON.stringify(suggestions, null, 2)}
            </pre>
          ) : (
            <p>No recovery suggestions are currently required.</p>
          )}

          {requiresFullDesignConfirmation ? (
            <section
              role="alert"
              style={{
                border: '1px solid #d69e36',
                borderRadius: '6px',
                padding: '12px',
                marginTop: '16px',
              }}
            >
              <strong>Full design deployment confirmation required</strong>
              <p>
                Continuing through this deployment flow will deploy the entire saved Meshery design,
                not only the missing resources. Existing resources may be updated. Review the
                dry-run results before proceeding.
              </p>
              <label>
                <input
                  type="checkbox"
                  checked={confirmedFullDesignRedeploy}
                  onChange={(event) => handleConfirmationChange(event.target.checked)}
                  disabled={checking || isLoading}
                />{' '}
                I understand and want to continue with the full saved design deployment.
              </label>
            </section>
          ) : null}

          {report.status !== 'ready' && !requiresFullDesignConfirmation ? (
            <p role="alert">
              Deployment cannot continue until the environment can be validated. Retry validation
              after checking the connection.
            </p>
          ) : null}
        </>
      ) : null}

      {error ? <p role="alert">{error}</p> : null}

      <button type="button" onClick={() => void validate()} disabled={checking}>
        Retry validation
      </button>
    </div>
  );
}
