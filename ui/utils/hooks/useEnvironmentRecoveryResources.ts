import { useCallback, useMemo } from 'react';
import { useSelector } from 'react-redux';
import { useLazyGetMeshSyncResourcesQuery } from '@/rtk-query/meshsync';
import { getK8sClusterIdsFromCtxId } from '@/utils/multi-ctx';
import { fetchAllMeshSyncResources } from '@/utils/environmentRecoveryMeshSync';
import type { LiveResource } from '@/utils/environmentRecovery';

export function useEnvironmentRecoveryResources(selectedContextIds?: string[]) {
  const { k8sConfig, selectedK8sContexts } = useSelector((state) => state.ui);

  const contextIds = selectedContextIds ?? selectedK8sContexts;

  const clusterIds = useMemo(
    () => getK8sClusterIdsFromCtxId(contextIds, k8sConfig),
    [contextIds, k8sConfig],
  );

  const [fetchResources, queryState] = useLazyGetMeshSyncResourcesQuery();

  const loadResources = useCallback(async (): Promise<LiveResource[]> => {
    return fetchAllMeshSyncResources(async ({ page, pagesize, clusterIds }) => {
      return fetchResources({
        page,
        pagesize,
        clusterIds,
      }).unwrap();
    }, clusterIds);
  }, [fetchResources, clusterIds]);

  return {
    loadResources,
    clusterIds,
    isLoading: queryState.isFetching,
    error: queryState.error,
  };
}
