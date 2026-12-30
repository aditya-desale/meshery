import type { LiveResource } from './environmentRecovery';

const PAGE_SIZE = 100;

interface MeshSyncPage {
  resources?: LiveResource[];
  totalCount?: number;
}

interface MeshSyncQuery {
  page: number;
  pagesize: number;
  clusterIds: string;
}

type FetchMeshSyncPage = (query: MeshSyncQuery) => Promise<MeshSyncPage>;

export async function fetchAllMeshSyncResources(
  fetchPage: FetchMeshSyncPage,
  clusterIds: string[],
): Promise<LiveResource[]> {
  if (clusterIds.length === 0) {
    throw new Error('No Kubernetes cluster is selected.');
  }

  const serializedClusterIds = JSON.stringify(clusterIds);
  const resources: LiveResource[] = [];

  let page = 0;
  let totalCount: number | undefined;

  while (totalCount === undefined || resources.length < totalCount) {
    const result = await fetchPage({
      page,
      pagesize: PAGE_SIZE,
      clusterIds: serializedClusterIds,
    });

    if (!Array.isArray(result.resources)) {
      throw new Error('MeshSync returned an invalid resources response.');
    }

    if (typeof result.totalCount === 'number' && Number.isFinite(result.totalCount)) {
      totalCount = result.totalCount;
    }

    if (result.resources.length === 0) {
      if (totalCount !== undefined && resources.length < totalCount) {
        throw new Error('MeshSync pagination ended before all resources were fetched.');
      }
      break;
    }

    resources.push(...result.resources);
    page += 1;

    if (totalCount === undefined && result.resources.length < PAGE_SIZE) {
      break;
    }
  }

  return resources;
}
