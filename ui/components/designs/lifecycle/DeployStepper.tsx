import React, { useMemo, useState } from 'react';
import { ValidateDesign } from './ValidateDesign';
import { DryRunDesign, getTotalCountOfDeploymentErrors } from './DryRun';
import {
  ModalBody,
  ModalFooter,
  useStepper,
  CustomizedStepper,
  ModalButtonPrimary,
  ModalButtonSecondary,
  Box,
  Typography,
} from '@sistent/sistent';
import { CheckBoxField, DEPLOYMENT_TYPE, Loading } from './common';
import DryRunIcon from '@/assets/icons/DryRunIcon';
import { DeploymentSelectorIcon } from '@/assets/icons/DeploymentSelectorIcon';
import CheckIcon from '@/assets/icons/CheckIcon';
import { DeploymentTargetContext, SelectTargetEnvironments } from './SelectDeploymentTarget';
import { FinalizeDeployment } from './finalizeDeployment';
import { EnvironmentRecoveryPreflight } from './EnvironmentRecoveryPreflight';
import {
  evaluateRecovery,
  extractExpectedResourcesWithIssues,
  validateEnvironment,
} from '@/utils/environmentRecovery';
import type { RecoveryOutcome, TutorialStep, ValidationReport } from '@/utils/environmentRecovery';
import { useEnvironmentRecoveryResources } from '@/utils/hooks/useEnvironmentRecoveryResources';

import { selectAllSelectedK8sConnections } from '@/store/slices/globalEnvironmentContext';
import {
  useDryRunValidationResults,
  useIsValidatingDryRun,
} from 'machines/validator/designValidator';
import { useSelector } from 'react-redux';
import { styled } from '@sistent/sistent';
import { useTheme } from '@sistent/sistent';
import { EnvironmentIcon } from '@sistent/sistent';
import { useContext } from 'react';
import { NotificationCenterContext } from '../../layout/NotificationCenter';
import { useEffect } from 'react';
import { OPERATION_CENTER_EVENTS } from 'machines/operationsCenter';
import { capitalize } from 'lodash';
import FinishFlagIcon from '@/assets/icons/FinishFlagIcon';
import { DeploymentSummaryFormatter } from './DeploymentSummary';
import { SEVERITY } from '../../layout/NotificationCenter/constants';
import { getDesignEventIdentity } from '../../layout/NotificationCenter/formatters/design_event_metadata';
import EnvironmentModal from '../../environments/EnvironmentFormModal';
import { openViewScopedToDesignInOperator } from '@/utils/utils';
import { useRouter } from 'next/router';
import ProviderStoreWrapper from '@/store/ProviderStoreWrapper';

export const ValidateContent = {
  btnText: 'Next',
  cancel: true,
};

const StepWrapper = styled(Box)({
  padding: 0,
  overflowY: 'auto',
});

const StepContent = styled('div', {
  // shouldForwardProp: (prop) => prop !== 'backgroundColor',
})(({ theme, backgroundColor }) => ({
  paddingInline: theme.spacing(4),
  paddingBlock: theme.spacing(2),
  backgroundColor: backgroundColor || theme.palette.background.default,
}));

export const FinishDeploymentStep = ({
  perform_deployment,
  deployment_type,
  autoOpenView,
  onDeploymentComplete,
  onDeploymentError,
}) => {
  const { operationsCenterActorRef } = useContext(NotificationCenterContext);

  const [isDeploying, setIsDeploying] = useState(false);
  const [deployEvent, setDeployEvent] = useState();
  const [deployError, setDeployError] = useState(null);
  const router = useRouter();

  useEffect(() => {
    let isMounted = true;

    setIsDeploying(true);

    try {
      Promise.resolve(perform_deployment()).catch((error) => {
        if (!isMounted) return;
        setDeployError(error);
        setIsDeploying(false);
        onDeploymentError?.(error);
      });
    } catch (error) {
      setDeployError(error);
      setIsDeploying(false);
      onDeploymentError?.(error);
    }

    return () => {
      isMounted = false;
    };
  }, []);

  useEffect(() => {
    const subscription = operationsCenterActorRef.on(
      OPERATION_CENTER_EVENTS.EVENT_RECEIVED_FROM_SERVER,
      (event) => {
        const serverEvent = event.data.event;
        if (serverEvent.action === deployment_type) {
          setIsDeploying(false);
          setDeployEvent(serverEvent);
          onDeploymentComplete?.(serverEvent);

          if (autoOpenView && serverEvent.severity == SEVERITY.SUCCESS) {
            const { designName, designId } = getDesignEventIdentity(serverEvent?.metadata);
            openViewScopedToDesignInOperator(designName, designId, router);
          }
        }
      },
    );

    return () => subscription.unsubscribe();
  }, [
    operationsCenterActorRef,
    deployment_type,
    autoOpenView,
    router,
    onDeploymentComplete,
    onDeploymentError,
  ]);

  const progressMessage = `${capitalize(deployment_type)}ing  design`;

  if (isDeploying) {
    return <Loading message={progressMessage} />;
  }

  if (deployError) {
    return (
      <Typography variant="h5" color="error">
        Error deploying design: {JSON.stringify(deployError)}
      </Typography>
    );
  }

  if (!deployEvent) {
    return null;
  }

  return <DeploymentSummaryFormatter event={deployEvent} />;
};

const SelectTargetStep = () => {
  const { organization } = useSelector((state) => state.ui);
  const { connectionMetadataState } = useSelector((state) => state.ui);
  const { controllerState: meshsyncControllerState } = useSelector((state) => state.ui);

  const [isEnvrionmentModalOpen, setIsEnvrionmentModalOpen] = useState(false);
  return (
    <DeploymentTargetContext.Provider
      value={{ connectionMetadataState, meshsyncControllerState, organization }}
    >
      <SelectTargetEnvironments setIsEnvrionmentModalOpen={setIsEnvrionmentModalOpen} />
      <EnvironmentModal
        isOpenModal={isEnvrionmentModalOpen}
        setIsOpenModal={setIsEnvrionmentModalOpen}
      />
    </DeploymentTargetContext.Provider>
  );
};

const DryRunStep = ({
  handleClose,
  bypassDryRun,
  setBypassDryRun,
  dryRunErrors,
  deployment_type,
  selectedK8sContexts,
  design,
  validationMachine,
  canNavigateToErrors,
  includeDependencies,
  setIncludeDependencies,
}) => {
  const bypassValidation = bypassDryRun || false;
  const toggleBypassValidation = () => setBypassDryRun(!bypassDryRun);
  const toggleIncludeDependencies = () => setIncludeDependencies(!includeDependencies);

  return (
    <Box>
      <DryRunDesign
        handleClose={handleClose}
        selectedK8sContexts={selectedK8sContexts}
        includeDependencies={includeDependencies}
        design={design}
        validationMachine={validationMachine}
        canNavigateToErrors={canNavigateToErrors}
        deployment_type={deployment_type}
      />

      {getTotalCountOfDeploymentErrors(dryRunErrors) > 0 && (
        <CheckBoxField
          label="Bypass errors and initiate deployment"
          checked={bypassValidation}
          onChange={toggleBypassValidation}
          data-testid="bypass-dry-run"
        />
      )}

      <CheckBoxField
        label="Include Dependencies"
        checked={includeDependencies}
        helpText="Deploys Custom Resource Definitions (CRDs) and operators based on the source from which a particular component was registered, [learn more](https://docs.meshery.io/guides/infrastructure-management/overview#auto-deployment-of-crds-and-operators) about auto deployment of dependencies"
        onChange={toggleIncludeDependencies}
        data-testid="include-dependencies"
      />
    </Box>
  );
};

const EMPTY_TUTORIAL_STEPS: TutorialStep[] = [];

// Component to handle the deployment process ie. deploy, undeploy and update ( as all have similar steps)
// canNavigateToErrors: see ValidateDesign. True by default for Kanvas Designer;
// Meshery UI pages, which have no designer to navigate into, pass false.
export const UpdateDeploymentStepper = ({
  handleClose,
  deployment_type,
  handlePerformDeployment,
  design,
  validationMachine,
  canNavigateToErrors = true,
  enableEnvironmentRecovery = false,
  tutorialSteps = EMPTY_TUTORIAL_STEPS,
}) => {
  const [includeDependencies, setIncludeDependencies] = useState(false);
  const [bypassDryRun, setBypassDryRun] = useState(false);
  const [openInOperator, setOpenInOperator] = useState(false);
  const [environmentRecoveryCanProceed, setEnvironmentRecoveryCanProceed] = useState(false);
  const [recoveryDeploymentEvent, setRecoveryDeploymentEvent] = useState(null);
  const [recoveryBeforeReport, setRecoveryBeforeReport] = useState<ValidationReport | null>(null);
  const [recoveryOutcome, setRecoveryOutcome] = useState<RecoveryOutcome | null>(null);

  const dryRunErrors = useDryRunValidationResults(validationMachine);
  const totalDryRunErrors = getTotalCountOfDeploymentErrors(dryRunErrors);
  const isDryRunning = useIsValidatingDryRun(validationMachine);
  const theme = useTheme();

  const selectedK8sConnections = useSelector(selectAllSelectedK8sConnections);

  const selectedDeployableK8scontextIds = useMemo(
    () => selectedK8sConnections.map((k8sConnection) => k8sConnection.metadata.id),
    [selectedK8sConnections],
  );
  const { loadResources: loadRecoveryResources } = useEnvironmentRecoveryResources(
    selectedDeployableK8scontextIds,
  );

  const expectedRecoveryResources = useMemo(
    () => extractExpectedResourcesWithIssues(design),
    [design],
  );

  useEffect(() => {
    if (!enableEnvironmentRecovery || !recoveryDeploymentEvent || !recoveryBeforeReport) {
      return;
    }

    let active = true;

    const validateAfterDeployment = async () => {
      try {
        const live = await loadRecoveryResources();
        const afterReport = validateEnvironment({
          reachability: 'reachable',
          expected: expectedRecoveryResources.resources,
          live,
          steps: tutorialSteps,
          unresolved: expectedRecoveryResources.unresolved,
        });

        if (active) {
          setRecoveryOutcome(
            evaluateRecovery({
              before: recoveryBeforeReport,
              after: afterReport,
            }),
          );
        }
      } catch {
        if (active) {
          const afterReport = validateEnvironment({
            reachability: 'unknown',
            expected: expectedRecoveryResources.resources,
            live: [],
            steps: tutorialSteps,
            unresolved: expectedRecoveryResources.unresolved,
          });

          setRecoveryOutcome(
            evaluateRecovery({
              before: recoveryBeforeReport,
              after: afterReport,
            }),
          );
        }
      }
    };

    void validateAfterDeployment();

    return () => {
      active = false;
    };
  }, [
    enableEnvironmentRecovery,
    recoveryDeploymentEvent,
    recoveryBeforeReport,
    loadRecoveryResources,
    expectedRecoveryResources,
    tutorialSteps,
  ]);

  const FinalizeBackgroundColor = theme.palette?.background?.blur.light;
  const actionFunction = () => {
    return handlePerformDeployment({
      design,
      selectedK8sContexts: selectedDeployableK8scontextIds,
    });
  };
  const deployStepper = useStepper({
    steps: [
      {
        component: (
          <StepContent>
            <ValidateDesign
              data-testid="validate-design-step"
              handleClose={handleClose}
              validationMachine={validationMachine}
              canNavigateToErrors={canNavigateToErrors}
              design={design}
            />
          </StepContent>
        ),
        icon: CheckIcon,
        helpText: `Validate the design before deploying, [learn more](https://docs.meshery.io/guides/infrastructure-management/overview) about the validation process`,
        label: 'Validate Design',
      },
      {
        component: (
          <StepContent>
            {' '}
            <SelectTargetStep handleClose={handleClose} />{' '}
          </StepContent>
        ),
        helpText:
          'Select the environment  and cluster to deploy the design, [learn more](https://docs.meshery.io/guides/infrastructure-management/overview)  about the environment selection',
        icon: EnvironmentIcon,
        label: 'Identify Environments',
      },
      ...(enableEnvironmentRecovery
        ? [
            {
              component: (
                <StepContent>
                  <EnvironmentRecoveryPreflight
                    design={design}
                    selectedContextIds={selectedDeployableK8scontextIds}
                    tutorialSteps={tutorialSteps}
                    onCanProceedChange={setEnvironmentRecoveryCanProceed}
                    onReportChange={setRecoveryBeforeReport}
                  />
                </StepContent>
              ),
              helpText:
                'Check the selected Kubernetes environment against the saved design and identify affected tutorial steps.',
              label: 'Environment Recovery',
              icon: EnvironmentIcon,
            },
          ]
        : []),
      {
        component: (
          <StepContent>
            <DryRunStep
              selectedK8sContexts={selectedDeployableK8scontextIds}
              design={design}
              validationMachine={validationMachine}
              canNavigateToErrors={canNavigateToErrors}
              handleClose={handleClose}
              deployment_type={deployment_type}
              includeDependencies={includeDependencies}
              setIncludeDependencies={setIncludeDependencies}
              setBypassDryRun={setBypassDryRun}
              dryRunErrors={dryRunErrors}
            />
          </StepContent>
        ),
        helpText:
          'Dry Run is a simulation of the deployment process, it helps to identify potential errors before the actual deployment ,\
          [learn more](https://docs.meshery.io/guides/infrastructure-management/overview ) about Dry Run.',
        label: 'Dry Run',
        icon: DryRunIcon,
      },
      {
        component: (
          <StepContent backgroundColor={FinalizeBackgroundColor}>
            <FinalizeDeployment
              design={design}
              deployment_type={deployment_type}
              openInVisualizer={openInOperator}
              setOpenInVisualizer={setOpenInOperator}
            />
          </StepContent>
        ),
        helpText:
          'Finalize the deployment process and overview the configuration for your deployment.\
          [Learn more](https://docs.meshery.io/guides/infrastructure-management/overview) about the deployment process.',
        label: 'Finalize Deployment',
        icon: DeploymentSelectorIcon,
      },
      {
        component: (
          <StepContent>
            <FinishDeploymentStep
              design={design}
              deployment_type={deployment_type}
              perform_deployment={actionFunction}
              autoOpenView={openInOperator}
              onDeploymentComplete={
                enableEnvironmentRecovery ? setRecoveryDeploymentEvent : undefined
              }
              onDeploymentError={
                enableEnvironmentRecovery ? () => setRecoveryOutcome('recovery-failed') : undefined
              }
            />{' '}
            {enableEnvironmentRecovery && recoveryOutcome ? (
              <Typography role="status" aria-live="polite">
                {
                  {
                    recovered: 'Recovery complete. All required resources are available.',
                    'partially-recovered':
                      'Recovery partially completed. Some required resources still need attention.',
                    'recovery-failed':
                      'Recovery failed. The required environment resources could not be restored.',
                    'environment-unavailable':
                      'The Kubernetes environment is unavailable. Check the connection and try again.',
                    'validation-inconclusive':
                      'Recovery was attempted, but the environment could not be fully validated.',
                  }[recoveryOutcome]
                }
              </Typography>
            ) : null}
          </StepContent>
        ),
        helpText:
          'Receipt of your deployment,includes the deployment status of components within the design and error logs. [Learn more](https://docs.meshery.io/guides/infrastructure-management/overview) about the deployment process.',
        label: 'Finsh',
        icon: FinishFlagIcon,
      },
    ],
  });

  const dryRunStepIndex = enableEnvironmentRecovery ? 3 : 2;

  const transitionConfig = {
    0: {
      canGoNext: () => true,
      nextButtonText: 'Next',
      nextAction: () => deployStepper.handleNext(),
    },
    1: {
      canGoNext: () => selectedK8sConnections.length > 0,
      nextButtonText: 'Next',
      nextAction: () => deployStepper.handleNext(),
    },
    ...(enableEnvironmentRecovery
      ? {
          2: {
            canGoNext: () => environmentRecoveryCanProceed,
            nextButtonText: 'Next',
            nextAction: () => deployStepper.handleNext(),
          },
        }
      : {}),
    [dryRunStepIndex]: {
      canGoNext: () => !isDryRunning & (totalDryRunErrors == 0 || bypassDryRun),
      nextButtonText: 'Next',
      nextAction: () => deployStepper.handleNext(),
    },
    [dryRunStepIndex + 1]: {
      canGoNext: () => true,
      nextButtonText: capitalize(deployment_type),
      nextAction: () => {
        deployStepper.handleNext();
      },
    },
    [dryRunStepIndex + 2]: {
      canGoNext: () => !enableEnvironmentRecovery || recoveryOutcome !== null,
      nextButtonText: 'Finish',
      nextAction: handleClose,
    },
  };

  const canGoNext = transitionConfig[deployStepper.activeStep].canGoNext();
  const nextButtonText = transitionConfig[deployStepper.activeStep].nextButtonText;

  return (
    <>
      <ModalBody style={{ padding: 0 }}>
        <Box>
          <CustomizedStepper {...deployStepper} ContentWrapper={StepWrapper}>
            {deployStepper.activeStepComponent}
          </CustomizedStepper>
        </Box>
      </ModalBody>
      <ModalFooter
        variant="filled"
        helpText={
          deployStepper.steps[deployStepper.activeStep]?.helpText ||
          `${deployment_type} the current design`
        }
      >
        <Box style={{ width: '100%', display: 'flex', gap: '1rem', justifyContent: 'end' }}>
          <ModalButtonSecondary
            data-testid="deploy-stepper-back-btn"
            onClick={deployStepper.goBack}
            disabled={!deployStepper.canGoBack}
          >
            Back
          </ModalButtonSecondary>
          <ModalButtonPrimary
            data-testid="deploy-stepper-next-btn"
            disabled={!canGoNext}
            onClick={transitionConfig[deployStepper.activeStep].nextAction}
          >
            {nextButtonText}
          </ModalButtonPrimary>
        </Box>
      </ModalFooter>
    </>
  );
};

export const DeployStepper = ({
  handleClose,
  design,
  validationMachine,
  handleDeploy,
  canNavigateToErrors = true,
  enableEnvironmentRecovery = false,
  tutorialSteps = EMPTY_TUTORIAL_STEPS,
}) => (
  <ProviderStoreWrapper>
    <UpdateDeploymentStepper
      handleClose={handleClose}
      design={design}
      handlePerformDeployment={handleDeploy}
      validationMachine={validationMachine}
      canNavigateToErrors={canNavigateToErrors}
      enableEnvironmentRecovery={enableEnvironmentRecovery}
      tutorialSteps={tutorialSteps}
      deployment_type={DEPLOYMENT_TYPE.DEPLOY}
    />
  </ProviderStoreWrapper>
);

export const UnDeployStepper = ({
  handleClose,
  design,
  handleUndeploy,
  validationMachine,
  canNavigateToErrors = true,
}) => (
  <ProviderStoreWrapper>
    <UpdateDeploymentStepper
      handleClose={handleClose}
      design={design}
      handlePerformDeployment={handleUndeploy}
      validationMachine={validationMachine}
      canNavigateToErrors={canNavigateToErrors}
      deployment_type={DEPLOYMENT_TYPE.UNDEPLOY}
    />
  </ProviderStoreWrapper>
);
