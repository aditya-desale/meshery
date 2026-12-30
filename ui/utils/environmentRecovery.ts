/**
 * Tutorial-aware environment recovery: pure helpers (no I/O, no React).
 *
 * Compares expected Meshery design resources with live MeshSync resources,
 * identifies affected tutorial steps and suggests safe recovery actions.
 * See https://github.com/meshery/meshery/issues/22880
 */

export type ClusterReachability = 'reachable' | 'unreachable' | 'unknown';

export interface ExpectedResource {
  kind: string;
  name: string;
  namespace?: string;
}

export interface LiveResource {
  kind?: string;
  metadata?: { name?: string; namespace?: string };
  status?: { phase?: string; attribute?: { phase?: string } | string } | null;
}

export interface TutorialStep {
  id: string;
  title: string;
  requires: ExpectedResource[];
}

export type ResourceState = 'available' | 'missing' | 'unhealthy';

export interface ResourceCheck {
  resource: ExpectedResource;
  state: ResourceState;
}

export type EnvironmentStatus =
  | 'environment-unavailable'
  | 'environment-unknown'
  | 'inconclusive'
  | 'ready'
  | 'partial'
  | 'empty';

export interface UnresolvedExpectedResource {
  kind: string;
  displayName?: string;
  reason: 'missing-resource-name';
}

export interface ExpectedResourceExtraction {
  resources: ExpectedResource[];
  unresolved: UnresolvedExpectedResource[];
}

export interface ValidationReport {
  status: EnvironmentStatus;
  checks: ResourceCheck[];
  problems: ResourceCheck[];
  affectedSteps: TutorialStep[];
  unresolvedResources: UnresolvedExpectedResource[];
}

export type RecoveryAction =
  | 'wait-for-environment'
  | 'redeploy-design'
  | 'review-unhealthy'
  | 'retry-validation';

export interface RecoverySuggestion {
  action: RecoveryAction;
  resources: ExpectedResource[];
  requiresConfirmation: boolean;
}

export type RecoveryOutcome =
  | 'recovered'
  | 'partially-recovered'
  | 'recovery-failed'
  | 'environment-unavailable'
  | 'validation-inconclusive';

const UNHEALTHY_PHASES = new Set(['failed', 'unknown', 'crashloopbackoff', 'error']);

const normalize = (value?: string) => (value ?? '').trim().toLowerCase();

const keyOf = (resource: ExpectedResource) =>
  `${normalize(resource.kind)}/${normalize(resource.namespace)}/${resource.name}`;

/**
 * Validates a Kubernetes DNS-1123 subdomain without a regular expression.
 */
export const isValidResourceName = (value?: string): value is string => {
  if (!value || value.length > 253) return false;

  const labels = value.split('.');

  return labels.every((label) => {
    if (label.length === 0 || label.length > 63) return false;

    const first = label.charCodeAt(0);
    const last = label.charCodeAt(label.length - 1);

    const isLowerAlphaNumeric = (code: number) =>
      (code >= 97 && code <= 122) || (code >= 48 && code <= 57);

    if (!isLowerAlphaNumeric(first) || !isLowerAlphaNumeric(last)) {
      return false;
    }

    for (const character of label) {
      const code = character.charCodeAt(0);

      if (!isLowerAlphaNumeric(code) && code !== 45) {
        return false;
      }
    }

    return true;
  });
};

export function extractExpectedResourcesWithIssues(design: unknown): ExpectedResourceExtraction {
  const components = (design as { components?: unknown[] } | null | undefined)?.components;

  if (!Array.isArray(components)) {
    return { resources: [], unresolved: [] };
  }

  const seen = new Set<string>();
  const resources: ExpectedResource[] = [];
  const unresolved: UnresolvedExpectedResource[] = [];

  for (const raw of components) {
    const component = raw as {
      displayName?: string;
      component?: { kind?: string };
      configuration?: {
        metadata?: { name?: string; namespace?: string };
      };
    };

    const kind = component?.component?.kind;
    if (!kind) continue;

    const metadata = component?.configuration?.metadata;
    const displayName = component?.displayName;

    const name = metadata?.name || (isValidResourceName(displayName) ? displayName : undefined);

    if (!name) {
      unresolved.push({
        kind,
        ...(displayName ? { displayName } : {}),
        reason: 'missing-resource-name',
      });
      continue;
    }

    const resource: ExpectedResource = { kind, name };

    if (metadata?.namespace) {
      resource.namespace = metadata.namespace;
    }

    const key = keyOf(resource);

    if (seen.has(key)) continue;

    seen.add(key);
    resources.push(resource);
  }

  return { resources, unresolved };
}

export function extractExpectedResources(design: unknown): ExpectedResource[] {
  return extractExpectedResourcesWithIssues(design).resources;
}

const matches = (expected: ExpectedResource, live: LiveResource) => {
  if (normalize(live.kind) !== normalize(expected.kind)) return false;
  if (live.metadata?.name !== expected.name) return false;

  return (
    !expected.namespace || normalize(live.metadata?.namespace) === normalize(expected.namespace)
  );
};

export function isUnhealthy(live: LiveResource): boolean {
  const attribute = live.status?.attribute;
  let attributePhase: string | undefined;

  if (typeof attribute === 'string') {
    try {
      const parsed: unknown = JSON.parse(attribute);

      if (parsed && typeof parsed === 'object' && 'phase' in parsed) {
        const phase = (parsed as { phase?: unknown }).phase;

        if (typeof phase === 'string') {
          attributePhase = phase;
        }
      }
    } catch {
      // Malformed optional metadata does not establish an unhealthy state.
    }
  } else if (attribute && typeof attribute.phase === 'string') {
    attributePhase = attribute.phase;
  }

  const phase = live.status?.phase ?? attributePhase;

  return typeof phase === 'string' && UNHEALTHY_PHASES.has(normalize(phase));
}

export function checkResources(
  expected: ExpectedResource[],
  live: LiveResource[],
): ResourceCheck[] {
  return expected.map((resource) => {
    const found = live.filter((item) => matches(resource, item));

    if (found.length === 0) {
      return { resource, state: 'missing' as const };
    }

    return {
      resource,
      state: found.some((item) => !isUnhealthy(item)) ? 'available' : 'unhealthy',
    };
  });
}

export function validateEnvironment(input: {
  reachability: ClusterReachability;
  expected: ExpectedResource[];
  live: LiveResource[];
  steps?: TutorialStep[];
  unresolved?: UnresolvedExpectedResource[];
}): ValidationReport {
  const { reachability, expected, live, steps = [], unresolved = [] } = input;

  if (reachability === 'unreachable') {
    return {
      status: 'environment-unavailable',
      checks: [],
      problems: [],
      affectedSteps: [],
      unresolvedResources: unresolved,
    };
  }

  if (reachability === 'unknown') {
    return {
      status: 'environment-unknown',
      checks: [],
      problems: [],
      affectedSteps: [],
      unresolvedResources: unresolved,
    };
  }

  const checks = checkResources(expected, live);
  const problems = checks.filter((check) => check.state !== 'available');

  const affectedSteps = steps.filter((step) =>
    step.requires.some((required) =>
      problems.some(
        (problem) =>
          normalize(problem.resource.kind) === normalize(required.kind) &&
          problem.resource.name === required.name &&
          (!required.namespace ||
            normalize(problem.resource.namespace) === normalize(required.namespace)),
      ),
    ),
  );

  let status: EnvironmentStatus;

  if (unresolved.length > 0) {
    status = 'inconclusive';
  } else if (problems.length === 0) {
    status = 'ready';
  } else if (problems.length === checks.length) {
    status = 'empty';
  } else {
    status = 'partial';
  }

  return {
    status,
    checks,
    problems,
    affectedSteps,
    unresolvedResources: unresolved,
  };
}

export function suggestRecovery(report: ValidationReport): RecoverySuggestion[] {
  if (report.status === 'environment-unavailable') {
    return [
      {
        action: 'wait-for-environment',
        resources: [],
        requiresConfirmation: false,
      },
      {
        action: 'retry-validation',
        resources: [],
        requiresConfirmation: false,
      },
    ];
  }

  if (report.status === 'environment-unknown' || report.status === 'inconclusive') {
    return [
      {
        action: 'retry-validation',
        resources: [],
        requiresConfirmation: false,
      },
    ];
  }

  if (report.status === 'ready') return [];

  const missing = report.problems
    .filter((problem) => problem.state === 'missing')
    .map((problem) => problem.resource);

  const unhealthy = report.problems
    .filter((problem) => problem.state === 'unhealthy')
    .map((problem) => problem.resource);

  const suggestions: RecoverySuggestion[] = [];

  if (missing.length > 0) {
    suggestions.push({
      action: 'redeploy-design',
      resources: missing,
      requiresConfirmation: true,
    });
  }

  if (unhealthy.length > 0) {
    suggestions.push({
      action: 'review-unhealthy',
      resources: unhealthy,
      requiresConfirmation: false,
    });
  }

  suggestions.push({
    action: 'retry-validation',
    resources: [],
    requiresConfirmation: false,
  });

  return suggestions;
}

export function evaluateRecovery(input: {
  before: ValidationReport;
  after: ValidationReport;
}): RecoveryOutcome {
  const { before, after } = input;

  if (after.status === 'environment-unavailable') {
    return 'environment-unavailable';
  }

  if (
    after.status === 'environment-unknown' ||
    after.status === 'inconclusive' ||
    before.status === 'environment-unknown' ||
    before.status === 'inconclusive'
  ) {
    return 'validation-inconclusive';
  }

  if (after.status === 'ready') {
    return 'recovered';
  }

  if (before.status === 'environment-unavailable') {
    return after.status === 'partial' ? 'partially-recovered' : 'recovery-failed';
  }

  if (after.problems.length < before.problems.length) {
    return 'partially-recovered';
  }

  return 'recovery-failed';
}
