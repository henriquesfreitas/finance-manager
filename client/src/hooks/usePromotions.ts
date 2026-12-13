import {
  useMutation,
  useQuery,
  useQueryClient,
  type UseMutationResult,
  type UseQueryResult,
} from '@tanstack/react-query';
import {
  archivePromotion,
  checkAllPromotions,
  checkPromotion,
  createPromotion,
  deletePromotion,
  fetchPromotionHistory,
  fetchPromotions,
  markPromotionBought,
  restorePromotion,
  updatePromotion,
} from '../services/promotion-api-client';
import type {
  CheckAllPromotionsResponse,
  CheckPromotionResponse,
  CreatePromotionData,
  PromotionPriceCheck,
  PromotionWatch,
  UpdatePromotionData,
} from '../types/promotion';

const PROMOTIONS_KEY = ['promotions'] as const;

export function usePromotions(): UseQueryResult<PromotionWatch[]> {
  return useQuery({
    queryKey: PROMOTIONS_KEY,
    queryFn: fetchPromotions,
  });
}

export function usePromotionHistory(
  watchId: string | null,
): UseQueryResult<PromotionPriceCheck[]> {
  return useQuery({
    queryKey: [...PROMOTIONS_KEY, 'history', watchId],
    queryFn: () => (watchId ? fetchPromotionHistory(watchId) : Promise.resolve([])),
    enabled: Boolean(watchId),
  });
}

export function useCreatePromotion(): UseMutationResult<
  PromotionWatch,
  Error,
  CreatePromotionData
> {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (data: CreatePromotionData) => createPromotion(data),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: PROMOTIONS_KEY });
    },
  });
}

export function useUpdatePromotion(): UseMutationResult<
  PromotionWatch,
  Error,
  { id: string; data: UpdatePromotionData }
> {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, data }: { id: string; data: UpdatePromotionData }) =>
      updatePromotion(id, data),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: PROMOTIONS_KEY });
    },
  });
}

export function useCheckPromotion(): UseMutationResult<CheckPromotionResponse, Error, string> {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => checkPromotion(id),
    onSuccess: (_res, id) => {
      void queryClient.invalidateQueries({ queryKey: PROMOTIONS_KEY });
      void queryClient.invalidateQueries({ queryKey: [...PROMOTIONS_KEY, 'history', id] });
    },
  });
}

export function useCheckAllPromotions(): UseMutationResult<
  CheckAllPromotionsResponse,
  Error,
  void
> {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => checkAllPromotions(),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: PROMOTIONS_KEY });
    },
  });
}

export function useMarkPromotionBought(): UseMutationResult<
  PromotionWatch,
  Error,
  { id: string; boughtPrice?: number | null }
> {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, boughtPrice }: { id: string; boughtPrice?: number | null }) =>
      markPromotionBought(id, boughtPrice),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: PROMOTIONS_KEY });
    },
  });
}

export function useArchivePromotion(): UseMutationResult<PromotionWatch, Error, string> {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => archivePromotion(id),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: PROMOTIONS_KEY });
    },
  });
}

export function useRestorePromotion(): UseMutationResult<PromotionWatch, Error, string> {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => restorePromotion(id),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: PROMOTIONS_KEY });
    },
  });
}

export function useDeletePromotion(): UseMutationResult<undefined, Error, string> {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      await deletePromotion(id);
      return undefined;
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: PROMOTIONS_KEY });
    },
  });
}
