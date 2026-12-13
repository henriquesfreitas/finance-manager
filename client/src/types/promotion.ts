export type PromotionStore = 'AMAZON_BR' | 'MAGALU' | 'OTHER';
export type PromotionStatus = 'ACTIVE' | 'BOUGHT' | 'ARCHIVED';
export type PromotionFetchStatus = 'NEVER_CHECKED' | 'OK' | 'OUT_OF_STOCK' | 'BLOCKED' | 'ERROR';

export interface PromotionWatch {
  id: string;
  name: string;
  url: string;
  store: PromotionStore;
  externalId: string | null;
  targetPrice: number;
  currentPrice: number | null;
  lowestPrice: number | null;
  lowestPriceAt: string | null;
  lastCheckedAt: string | null;
  lastFetchStatus: PromotionFetchStatus;
  lastFetchProvider: string | null;
  lastFetchError: string | null;
  lastAlertedPrice: number | null;
  lastAlertedAt: string | null;
  notes: string | null;
  status: PromotionStatus;
  boughtAt: string | null;
  boughtPrice: number | null;
  archivedAt: string | null;
  createdAt: string;
  updatedAt: string;
  isTargetReached: boolean;
}

export interface PromotionPriceCheck {
  id: string;
  watchId: string;
  price: number | null;
  status: PromotionFetchStatus;
  provider: string;
  errorMessage: string | null;
  checkedAt: string;
}

export interface CreatePromotionData {
  name: string;
  url: string;
  targetPrice: number;
  notes?: string | null;
  checkImmediately?: boolean;
}

export interface UpdatePromotionData {
  name: string;
  url: string;
  targetPrice: number;
  notes?: string | null;
}

export interface CheckPromotionResponse {
  watch: PromotionWatch;
  check: PromotionPriceCheck;
}

export interface CheckAllPromotionsResponse {
  checkedCount: number;
  watches: PromotionWatch[];
}
