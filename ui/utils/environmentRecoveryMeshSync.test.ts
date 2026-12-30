import { describe, expect, it, vi } from 'vitest';
import { fetchAllMeshSyncResources } from './environmentRecoveryMeshSync';

describe('fetchAllMeshSyncResources', () => {
  it('fetches all pages for selected clusters', async () => {
    const fetchPage = vi
      .fn()
      .mockResolvedValueOnce({
        resources: Array.from({ length: 100 }, (_, i) => ({
          kind: 'Pod',
          metadata: { name: `pod-${i}` },
        })),
        totalCount: 150,
      })
      .mockResolvedValueOnce({
        resources: Array.from({ length: 50 }, (_, i) => ({
          kind: 'Pod',
          metadata: { name: `pod-${i + 100}` },
        })),
        totalCount: 150,
      });

    const result = await fetchAllMeshSyncResources(fetchPage, ['cluster-1']);

    expect(result).toHaveLength(150);
    expect(fetchPage).toHaveBeenCalledTimes(2);
    expect(fetchPage).toHaveBeenNthCalledWith(2, {
      page: 1,
      pagesize: 100,
      clusterIds: '["cluster-1"]',
    });
  });

  it('rejects an empty cluster selection', async () => {
    const fetchPage = vi.fn();

    await expect(fetchAllMeshSyncResources(fetchPage, [])).rejects.toThrow(
      'No Kubernetes cluster is selected.',
    );

    expect(fetchPage).not.toHaveBeenCalled();
  });

  it('propagates API errors', async () => {
    const fetchPage = vi.fn().mockRejectedValue(new Error('MeshSync unavailable'));

    await expect(fetchAllMeshSyncResources(fetchPage, ['cluster-1'])).rejects.toThrow(
      'MeshSync unavailable',
    );
  });

  it('rejects incomplete pagination', async () => {
    const fetchPage = vi.fn().mockResolvedValue({
      resources: [],
      totalCount: 10,
    });

    await expect(fetchAllMeshSyncResources(fetchPage, ['cluster-1'])).rejects.toThrow(
      'MeshSync pagination ended before all resources were fetched.',
    );
  });
});
