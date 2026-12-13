import { request } from './api-client';
import type {
  CheckAllPromotionsResponse,
  CheckPromotionResponse,
  CreatePromotionData,
  PromotionPriceCheck,
  PromotionWatch,
  UpdatePromotionData,
} from '../types/promotion';

export function fetchPromotions(): Promise<PromotionWatch[]> {
  return request<PromotionWatch[]>('/api/promotions');
}

export function fetchPromotionHistory(id: string, limit = 50): Promise<PromotionPriceCheck[]> {
  return request<PromotionPriceCheck[]>(
    `/api/promotions/${encodeURIComponent(id)}/history?limit=${encodeURIComponent(String(limit))}`,
  );
}

export function createPromotion(data: CreatePromotionData): Promise<PromotionWatch> {
  return request<PromotionWatch>('/api/promotions', {
    method: 'POST',
    body: JSON.stringify(data),
  });
}

export function updatePromotion(id: string, data: UpdatePromotionData): Promise<PromotionWatch> {
  return request<PromotionWatch>(`/api/promotions/${encodeURIComponent(id)}`, {
    method: 'PUT',
    body: JSON.stringify(data),
  });
}

export function checkPromotion(id: string): Promise<CheckPromotionResponse> {
  return request<CheckPromotionResponse>(`/api/promotions/${encodeURIComponent(id)}/check`, {
    method: 'POST',
  });
}

export function checkAllPromotions(): Promise<CheckAllPromotionsResponse> {
  return request<CheckAllPromotionsResponse>('/api/promotions/check-all', {
    method: 'POST',
  });
}

export function markPromotionBought(
  id: string,
  boughtPrice?: number | null,
): Promise<PromotionWatch> {
  return request<PromotionWatch>(`/api/promotions/${encodeURIComponent(id)}/bought`, {
    method: 'POST',
    body: JSON.stringify(boughtPrice !== undefined ? { boughtPrice } : {}),
  });
}

export function archivePromotion(id: string): Promise<PromotionWatch> {
  return request<PromotionWatch>(`/api/promotions/${encodeURIComponent(id)}/archive`, {
    method: 'POST',
  });
}

export function restorePromotion(id: string): Promise<PromotionWatch> {
  return request<PromotionWatch>(`/api/promotions/${encodeURIComponent(id)}/restore`, {
    method: 'POST',
  });
}

export async function deletePromotion(id: string): Promise<void> {
  await request<undefined>(`/api/promotions/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  });
}
