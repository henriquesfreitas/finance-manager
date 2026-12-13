import type { PromotionFetchStatus, PromotionStore } from '@/types/promotion';

export type PromotionsLanguage = 'en' | 'pt';

const LANGUAGE_STORAGE_KEY = 'finance-manager:promotions-language';

export function getInitialPromotionsLanguage(): PromotionsLanguage {
  if (typeof window !== 'undefined') {
    try {
      const saved = window.localStorage.getItem(LANGUAGE_STORAGE_KEY);
      if (saved === 'en' || saved === 'pt') return saved;
    } catch {
      // Fall back to browser preference.
    }
    const browserLanguages =
      navigator.languages.length > 0 ? navigator.languages : [navigator.language];
    if (browserLanguages.some((lang) => lang.toLowerCase().startsWith('pt'))) return 'pt';
  }
  return 'en';
}

export function savePromotionsLanguage(language: PromotionsLanguage): void {
  try {
    window.localStorage.setItem(LANGUAGE_STORAGE_KEY, language);
  } catch {
    // Keep selection in memory when storage is unavailable.
  }
}

export function detectStorePreview(rawUrl: string): PromotionStore | null {
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;
  try {
    const host = new URL(trimmed).hostname.toLowerCase();
    if (
      host === 'amazon.com.br' ||
      host.endsWith('.amazon.com.br') ||
      host === 'amzn.to' ||
      host === 'a.co'
    ) {
      return 'AMAZON_BR';
    }
    if (
      host === 'magazineluiza.com.br' ||
      host.endsWith('.magazineluiza.com.br') ||
      host === 'magalu.com' ||
      host.endsWith('.magalu.com') ||
      host === 'maga.lu'
    ) {
      return 'MAGALU';
    }
    return 'OTHER';
  } catch {
    return null;
  }
}

export const promotionsCopy = {
  en: {
    appTitle: 'Finance Investment Manager',
    investments: 'Investments',
    bills: 'Bills Control',
    budgets: 'Budgets',
    concursos: 'Concursos',
    promotions: 'Promotions',
    language: 'Language',
    english: 'English',
    portuguese: 'Português (Brasil)',
    signOut: 'Sign out',
    pageTitle: 'Promotion Price Alerts',
    pageSubtitle: 'Track product links (Amazon BR, Magalu, and more) and receive daily Telegram alerts when target prices are reached.',
    checkAllNow: 'Check all now',
    checkingAll: 'Checking all...',
    activeSummary: (active: number, reached: number, blocked: number) =>
      `${String(active)} active · ${String(reached)} target reached${blocked > 0 ? ` · ${String(blocked)} restricted` : ''}`,
    reachedBannerTitle: (count: number) =>
      count === 1 ? '1 product reached your target price!' : `${String(count)} products reached your target price!`,
    addItemTitle: 'Track a product',
    productName: 'Product name',
    productNamePlaceholder: 'e.g. Kindle Paperwhite 16GB',
    productUrl: 'Direct product URL',
    productUrlPlaceholder: 'https://www.amazon.com.br/dp/... or https://www.magazineluiza.com.br/...',
    targetPrice: 'Target price (R$)',
    notes: 'Notes (optional)',
    notesPlaceholder: 'Color, voltage, coupon reminder...',
    addButton: 'Add watch',
    adding: 'Adding & checking...',
    detectedStore: 'Detected store:',
    activeItems: 'Active watches',
    noActiveItems: 'No tracked products yet. Paste an Amazon BR, Magalu, or store link above to get started.',
    boughtSection: 'Bought',
    archivedSection: 'Archived',
    noHistorySection: 'No items here yet.',
    targetReachedBadge: 'Target reached',
    targetLabel: 'Target',
    currentLabel: 'Current',
    lowestLabel: 'Lowest seen',
    lastCheckedLabel: 'Last checked',
    neverChecked: 'Not checked yet',
    unavailable: 'N/A',
    checkNow: 'Check now',
    checking: 'Checking...',
    history: 'History',
    edit: 'Edit',
    markBought: 'Bought',
    archive: 'Archive',
    restore: 'Restore',
    delete: 'Delete',
    openLink: 'Open product page',
    boughtAtLabel: 'Bought on',
    boughtForLabel: 'Paid',
    blockedHint: 'Store restricted direct automated access. Configure SERPAPI_API_KEY or SCRAPER_API_KEY in .env for provider fallback.',
    editDialogTitle: 'Edit tracked product',
    saveChanges: 'Save changes',
    saving: 'Saving...',
    cancel: 'Cancel',
    boughtDialogTitle: 'Mark product as bought',
    boughtDialogDescription: 'Daily checks will stop for this item. You can optionally record the price you paid.',
    boughtPriceLabel: 'Price paid (R$, optional)',
    confirmBought: 'Confirm purchase',
    historyDialogTitle: 'Price check history',
    historyEmpty: 'No price checks recorded yet.',
    historyDate: 'Checked at',
    historyPrice: 'Price',
    historyStatus: 'Status',
    historyProvider: 'Source',
    historyDetails: 'Details',
    loading: 'Loading promotions...',
    retry: 'Retry',
    loadError: 'Unable to load promotions. Please try again.',
    createdToast: 'Product added to promotions',
    updatedToast: 'Product updated',
    checkedToast: 'Price check finished',
    checkedAllToast: (count: number) => `Checked ${String(count)} active product(s)`,
    boughtToast: 'Marked as bought',
    archivedToast: 'Product archived',
    restoredToast: 'Product restored to active watches',
    deletedToast: 'Product removed',
    actionError: 'Unable to complete action. Please try again.',
    stores: {
      AMAZON_BR: 'Amazon BR',
      MAGALU: 'Magalu',
      OTHER: 'Other store',
    } as Record<PromotionStore, string>,
    fetchStatuses: {
      NEVER_CHECKED: 'Pending',
      OK: 'OK',
      OUT_OF_STOCK: 'Out of stock',
      BLOCKED: 'Restricted',
      ERROR: 'Check error',
    } as Record<PromotionFetchStatus, string>,
  },
  pt: {
    appTitle: 'Finance Investment Manager',
    investments: 'Investimentos',
    bills: 'Controle de contas',
    budgets: 'Orçamentos',
    concursos: 'Concursos',
    promotions: 'Promoções',
    language: 'Idioma',
    english: 'English',
    portuguese: 'Português (Brasil)',
    signOut: 'Sair',
    pageTitle: 'Alertas de Promoções',
    pageSubtitle: 'Acompanhe links de produtos (Amazon BR, Magalu e outras lojas) e receba alertas diários no Telegram quando o preço alvo for atingido.',
    checkAllNow: 'Verificar todos agora',
    checkingAll: 'Verificando todos...',
    activeSummary: (active: number, reached: number, blocked: number) =>
      `${String(active)} ativos · ${String(reached)} no alvo${blocked > 0 ? ` · ${String(blocked)} com restrição` : ''}`,
    reachedBannerTitle: (count: number) =>
      count === 1 ? '1 produto atingiu o preço alvo!' : `${String(count)} produtos atingiram o preço alvo!`,
    addItemTitle: 'Acompanhar produto',
    productName: 'Nome do produto',
    productNamePlaceholder: 'Ex.: Kindle Paperwhite 16GB',
    productUrl: 'Link direto do produto',
    productUrlPlaceholder: 'https://www.amazon.com.br/dp/... ou https://www.magazineluiza.com.br/...',
    targetPrice: 'Preço alvo (R$)',
    notes: 'Observações (opcional)',
    notesPlaceholder: 'Cor, voltagem, lembrete de cupom...',
    addButton: 'Adicionar alerta',
    adding: 'Adicionando e verificando...',
    detectedStore: 'Loja detectada:',
    activeItems: 'Produtos monitorados',
    noActiveItems: 'Nenhum produto monitorado ainda. Cole um link da Amazon BR, Magalu ou outra loja acima.',
    boughtSection: 'Comprados',
    archivedSection: 'Arquivados',
    noHistorySection: 'Nenhum item aqui ainda.',
    targetReachedBadge: 'Alvo atingido',
    targetLabel: 'Alvo',
    currentLabel: 'Atual',
    lowestLabel: 'Menor visto',
    lastCheckedLabel: 'Última verificação',
    neverChecked: 'Ainda não verificado',
    unavailable: 'N/D',
    checkNow: 'Verificar agora',
    checking: 'Verificando...',
    history: 'Histórico',
    edit: 'Editar',
    markBought: 'Comprado',
    archive: 'Arquivar',
    restore: 'Restaurar',
    delete: 'Excluir',
    openLink: 'Abrir página do produto',
    boughtAtLabel: 'Comprado em',
    boughtForLabel: 'Pago',
    blockedHint: 'A loja restringiu o acesso direto automatizado. Configure SERPAPI_API_KEY ou SCRAPER_API_KEY no .env para fallback via provedor.',
    editDialogTitle: 'Editar produto monitorado',
    saveChanges: 'Salvar alterações',
    saving: 'Salvando...',
    cancel: 'Cancelar',
    boughtDialogTitle: 'Marcar produto como comprado',
    boughtDialogDescription: 'As verificações diárias serão pausadas para este item. Opcionalmente, informe o valor pago.',
    boughtPriceLabel: 'Valor pago (R$, opcional)',
    confirmBought: 'Confirmar compra',
    historyDialogTitle: 'Histórico de verificações de preço',
    historyEmpty: 'Nenhuma verificação registrada ainda.',
    historyDate: 'Verificado em',
    historyPrice: 'Preço',
    historyStatus: 'Status',
    historyProvider: 'Fonte',
    historyDetails: 'Detalhes',
    loading: 'Carregando promoções...',
    retry: 'Tentar novamente',
    loadError: 'Não foi possível carregar as promoções. Tente novamente.',
    createdToast: 'Produto adicionado às promoções',
    updatedToast: 'Produto atualizado',
    checkedToast: 'Verificação concluída',
    checkedAllToast: (count: number) => `${String(count)} produto(s) ativo(s) verificado(s)`,
    boughtToast: 'Marcado como comprado',
    archivedToast: 'Produto arquivado',
    restoredToast: 'Produto restaurado para monitoramento',
    deletedToast: 'Produto removido',
    actionError: 'Não foi possível concluir a ação. Tente novamente.',
    stores: {
      AMAZON_BR: 'Amazon BR',
      MAGALU: 'Magalu',
      OTHER: 'Outra loja',
    } as Record<PromotionStore, string>,
    fetchStatuses: {
      NEVER_CHECKED: 'Pendente',
      OK: 'OK',
      OUT_OF_STOCK: 'Sem estoque',
      BLOCKED: 'Restrito',
      ERROR: 'Erro',
    } as Record<PromotionFetchStatus, string>,
  },
} as const;
