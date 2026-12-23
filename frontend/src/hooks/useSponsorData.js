import { useQuery } from '@tanstack/react-query';
import { sponsorsApi } from '../api/sponsors';

/**
 * Custom hook to fetch public sponsorship history for a sponsor master.
 * @param {string|undefined} masterId - The sponsor master UUID
 * @returns {Object} React Query result with data, isLoading, error, refetch
 */
export function useSponsorHistory(masterId) {
  return useQuery({
    queryKey: ['sponsorHistory', masterId],
    queryFn: () => sponsorsApi.getMasterHistory(masterId),
    enabled: !!masterId,
    staleTime: 5 * 60 * 1000,
    retry: 1,
  });
}
