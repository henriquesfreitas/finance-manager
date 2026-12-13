import { useEffect, useRef } from 'react';
import {
  useMutation,
  useQuery,
  useQueryClient,
  type UseMutationResult,
  type UseQueryResult,
} from '@tanstack/react-query';
import {
  fetchConcursoRuns,
  fetchConcursos,
  triggerConcursoSearch,
  updateConcurso,
} from '../services/concurso-api-client';
import type {
  ConcursoItem,
  ConcursoRunsResponse,
  ConcursosListResponse,
  ListConcursosFilters,
  TriggerConcursoRunResponse,
  UpdateConcursoPayload,
} from '../types/concurso';

export const concursosKeys = {
  all: ['concursos'] as const,
  list: (filters: ListConcursosFilters) => ['concursos', 'list', filters] as const,
  runs: ['concursos', 'runs'] as const,
};

export function useConcursos(
  filters: ListConcursosFilters = {},
): UseQueryResult<ConcursosListResponse> {
  return useQuery<ConcursosListResponse>({
    queryKey: concursosKeys.list(filters),
    queryFn: () => fetchConcursos(filters),
  });
}

/**
 * Fetches recent search runs and automatically polls every 3s while any run is
 * RUNNING, then refreshes the concursos list as soon as the run completes.
 */
export function useConcursoRuns(
  onRunCompleted?: (status: string) => void,
): UseQueryResult<ConcursoRunsResponse> {
  const queryClient = useQueryClient();
  const previousRunningIdRef = useRef<string | null>(null);

  const query = useQuery<ConcursoRunsResponse>({
    queryKey: concursosKeys.runs,
    queryFn: fetchConcursoRuns,
    refetchInterval: (currentQuery) => {
      const hasRunning = currentQuery.state.data?.runs.some((run) => run.status === 'RUNNING');
      return hasRunning ? 3_000 : false;
    },
  });

  useEffect(() => {
    const runs = query.data?.runs ?? [];
    const running = runs.find((run) => run.status === 'RUNNING');

    if (running) {
      previousRunningIdRef.current = running.id;
      return;
    }

    if (previousRunningIdRef.current) {
      const completed = runs.find((run) => run.id === previousRunningIdRef.current);
      previousRunningIdRef.current = null;
      void queryClient.invalidateQueries({ queryKey: concursosKeys.all });
      if (completed && onRunCompleted) {
        onRunCompleted(completed.status);
      }
    }
  }, [query.data, queryClient, onRunCompleted]);

  return query;
}

export function useUpdateConcurso(): UseMutationResult<
  ConcursoItem,
  Error,
  { id: string; payload: UpdateConcursoPayload }
> {
  const queryClient = useQueryClient();

  return useMutation<ConcursoItem, Error, { id: string; payload: UpdateConcursoPayload }>({
    mutationFn: ({ id, payload }) => updateConcurso(id, payload),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: concursosKeys.all });
    },
  });
}

export function useTriggerConcursoSearch(): UseMutationResult<
  TriggerConcursoRunResponse,
  Error,
  undefined
> {
  const queryClient = useQueryClient();

  return useMutation<TriggerConcursoRunResponse, Error, undefined>({
    mutationFn: () => triggerConcursoSearch(),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: concursosKeys.runs });
      void queryClient.invalidateQueries({ queryKey: concursosKeys.all });
    },
  });
}
