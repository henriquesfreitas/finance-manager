import React, { useMemo, useState, type SyntheticEvent } from 'react';
import {
  AlertTriangle,
  Archive,
  BellRing,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  ExternalLink,
  History,
  Languages,
  Loader2,
  LogOut,
  Pencil,
  Plus,
  RefreshCw,
  RotateCcw,
  ShoppingBag,
  Tag,
  Trash2,
} from 'lucide-react';
import { toast } from 'sonner';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { ThemeToggle } from '@/components/ThemeToggle';
import { EditPromotionDialog, MarkBoughtDialog } from '@/components/EditPromotionDialog';
import { PromotionHistoryDialog } from '@/components/PromotionHistoryDialog';
import { useAuth } from '@/contexts/auth-context';
import {
  useArchivePromotion,
  useCheckAllPromotions,
  useCheckPromotion,
  useCreatePromotion,
  useDeletePromotion,
  useMarkPromotionBought,
  usePromotions,
  useRestorePromotion,
  useUpdatePromotion,
} from '@/hooks/usePromotions';
import {
  detectStorePreview,
  getInitialPromotionsLanguage,
  promotionsCopy,
  savePromotionsLanguage,
  type PromotionsLanguage,
} from '@/i18n/promotions';
import type { PromotionFetchStatus, PromotionWatch, UpdatePromotionData } from '@/types/promotion';

function formatCurrency(value: number, language: PromotionsLanguage): string {
  return new Intl.NumberFormat(language === 'pt' ? 'pt-BR' : 'en-US', {
    style: 'currency',
    currency: 'BRL',
  }).format(value);
}

function formatDateTime(iso: string, language: PromotionsLanguage): string {
  return new Intl.DateTimeFormat(language === 'pt' ? 'pt-BR' : 'en-US', {
    dateStyle: 'short',
    timeStyle: 'short',
  }).format(new Date(iso));
}

function formatDate(iso: string, language: PromotionsLanguage): string {
  return new Intl.DateTimeFormat(language === 'pt' ? 'pt-BR' : 'en-US', {
    dateStyle: 'medium',
  }).format(new Date(iso));
}

function fetchStatusBadgeVariant(
  status: PromotionFetchStatus,
): 'default' | 'secondary' | 'destructive' | 'outline' {
  if (status === 'OK') return 'secondary';
  if (status === 'BLOCKED' || status === 'ERROR') return 'destructive';
  return 'outline';
}

export function PromotionsPage(): React.JSX.Element {
  const auth = useAuth();
  const { admin } = auth;
  const [language, setLanguage] = useState<PromotionsLanguage>(getInitialPromotionsLanguage);
  const [isLoggingOut, setIsLoggingOut] = useState(false);

  // Add form state
  const [name, setName] = useState('');
  const [url, setUrl] = useState('');
  const [targetPrice, setTargetPrice] = useState('');
  const [notes, setNotes] = useState('');

  // Dialog & collapsible states
  const [historyWatch, setHistoryWatch] = useState<PromotionWatch | null>(null);
  const [editingWatch, setEditingWatch] = useState<PromotionWatch | null>(null);
  const [buyingWatch, setBuyingWatch] = useState<PromotionWatch | null>(null);
  const [checkingId, setCheckingId] = useState<string | null>(null);
  const [showBought, setShowBought] = useState(false);
  const [showArchived, setShowArchived] = useState(false);

  const copy = promotionsCopy[language];

  const { data: watches = [], isLoading, isError, refetch } = usePromotions();
  const createMutation = useCreatePromotion();
  const updateMutation = useUpdatePromotion();
  const checkMutation = useCheckPromotion();
  const checkAllMutation = useCheckAllPromotions();
  const markBoughtMutation = useMarkPromotionBought();
  const archiveMutation = useArchivePromotion();
  const restoreMutation = useRestorePromotion();
  const deleteMutation = useDeletePromotion();

  const previewStore = useMemo(() => detectStorePreview(url), [url]);

  const activeWatches = useMemo(
    () =>
      watches
        .filter((w) => w.status === 'ACTIVE')
        .sort((a, b) => Number(b.isTargetReached) - Number(a.isTargetReached)),
    [watches],
  );
  const boughtWatches = useMemo(() => watches.filter((w) => w.status === 'BOUGHT'), [watches]);
  const archivedWatches = useMemo(() => watches.filter((w) => w.status === 'ARCHIVED'), [watches]);

  const reachedCount = useMemo(
    () => activeWatches.filter((w) => w.isTargetReached).length,
    [activeWatches],
  );
  const blockedCount = useMemo(
    () => activeWatches.filter((w) => w.lastFetchStatus === 'BLOCKED').length,
    [activeWatches],
  );

  function changeLanguage(next: PromotionsLanguage): void {
    setLanguage(next);
    savePromotionsLanguage(next);
  }

  async function handleLogout(): Promise<void> {
    setIsLoggingOut(true);
    try {
      await auth.logout();
    } finally {
      setIsLoggingOut(false);
    }
  }

  async function handleAddSubmit(event: SyntheticEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    const parsedTarget = Number(targetPrice);
    if (!name.trim() || !url.trim() || !Number.isFinite(parsedTarget) || parsedTarget <= 0) {
      return;
    }
    try {
      await createMutation.mutateAsync({
        name: name.trim(),
        url: url.trim(),
        targetPrice: parsedTarget,
        notes: notes.trim() || null,
        checkImmediately: true,
      });
      setName('');
      setUrl('');
      setTargetPrice('');
      setNotes('');
      toast.success(copy.createdToast);
    } catch (error: unknown) {
      toast.error(error instanceof Error ? error.message : copy.actionError);
    }
  }

  async function handleCheckOne(id: string): Promise<void> {
    setCheckingId(id);
    try {
      await checkMutation.mutateAsync(id);
      toast.success(copy.checkedToast);
    } catch (error: unknown) {
      toast.error(error instanceof Error ? error.message : copy.actionError);
    } finally {
      setCheckingId(null);
    }
  }

  async function handleCheckAll(): Promise<void> {
    try {
      const result = await checkAllMutation.mutateAsync();
      toast.success(copy.checkedAllToast(result.checkedCount));
    } catch (error: unknown) {
      toast.error(error instanceof Error ? error.message : copy.actionError);
    }
  }

  async function handleUpdateWatch(id: string, data: UpdatePromotionData): Promise<void> {
    try {
      await updateMutation.mutateAsync({ id, data });
      setEditingWatch(null);
      toast.success(copy.updatedToast);
    } catch (error: unknown) {
      toast.error(error instanceof Error ? error.message : copy.actionError);
    }
  }

  async function handleMarkBought(id: string, boughtPrice: number | null): Promise<void> {
    try {
      await markBoughtMutation.mutateAsync({ id, boughtPrice });
      setBuyingWatch(null);
      toast.success(copy.boughtToast);
    } catch (error: unknown) {
      toast.error(error instanceof Error ? error.message : copy.actionError);
    }
  }

  async function handleArchive(id: string): Promise<void> {
    try {
      await archiveMutation.mutateAsync(id);
      toast.success(copy.archivedToast);
    } catch (error: unknown) {
      toast.error(error instanceof Error ? error.message : copy.actionError);
    }
  }

  async function handleRestore(id: string): Promise<void> {
    try {
      await restoreMutation.mutateAsync(id);
      toast.success(copy.restoredToast);
    } catch (error: unknown) {
      toast.error(error instanceof Error ? error.message : copy.actionError);
    }
  }

  async function handleDelete(id: string): Promise<void> {
    try {
      await deleteMutation.mutateAsync(id);
      toast.success(copy.deletedToast);
    } catch (error: unknown) {
      toast.error(error instanceof Error ? error.message : copy.actionError);
    }
  }

  return (
    <div
      lang={language === 'pt' ? 'pt-BR' : 'en'}
      className="min-h-screen w-full overflow-x-clip bg-background"
    >
      <header className="app-header bg-blue-600 text-white shadow-md">
        <div className="container mx-auto flex min-h-16 flex-wrap items-center justify-between gap-3 px-4 py-3">
          <h1 className="text-lg font-semibold tracking-tight sm:text-2xl">{copy.appTitle}</h1>
          <div className="ml-auto flex flex-wrap items-center justify-end gap-3 sm:gap-5">
            <nav
              aria-label={language === 'pt' ? 'Menu principal' : 'Main menu'}
              className="flex flex-wrap items-center gap-3 text-sm sm:gap-4 sm:text-base lg:text-lg"
            >
              {admin?.permissions.includes('INVESTMENTS') && (
                <a href="/" className="text-white/90 hover:text-white hover:underline">
                  {copy.investments}
                </a>
              )}
              {admin?.permissions.includes('BILLS_CONTROL') && (
                <a href="/bills-control" className="text-white/90 hover:text-white hover:underline">
                  {copy.bills}
                </a>
              )}
              {admin?.permissions.includes('BUDGET') && (
                <a href="/budgets" className="text-white/90 hover:text-white hover:underline">
                  {copy.budgets}
                </a>
              )}
              {admin?.permissions.includes('CONCURSOS') && (
                <a href="/concursos" className="text-white/90 hover:text-white hover:underline">
                  {copy.concursos}
                </a>
              )}
              <span aria-current="page" className="underline underline-offset-4">
                {copy.promotions}
              </span>
            </nav>

            <div className="flex items-center gap-2">
              <ThemeToggle onHeader />
              <label
                title={`${copy.language}: ${language === 'pt' ? copy.portuguese : copy.english}`}
                className="relative inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-md border border-white/30 text-white hover:bg-blue-700"
              >
                <Languages aria-hidden="true" className="h-4 w-4" />
                <select
                  aria-label={copy.language}
                  value={language}
                  onChange={(event) => {
                    changeLanguage(event.target.value as PromotionsLanguage);
                  }}
                  className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
                >
                  <option value="en" className="text-foreground">
                    {copy.english}
                  </option>
                  <option value="pt" className="text-foreground">
                    {copy.portuguese}
                  </option>
                </select>
              </label>
              <Button
                variant="ghost"
                size="sm"
                className="px-2 text-white hover:bg-white/15 hover:text-white sm:px-3"
                onClick={() => void handleLogout()}
                disabled={isLoggingOut}
                aria-label={copy.signOut}
              >
                {isLoggingOut ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <>
                    <LogOut className="h-4 w-4 sm:mr-2" />
                    <span className="hidden sm:inline">{admin?.username}</span>
                    <span className="sr-only sm:not-sr-only sm:ml-1">{copy.signOut}</span>
                  </>
                )}
              </Button>
            </div>
          </div>
        </div>
      </header>

      <main className="container mx-auto grid gap-6 px-4 py-6 sm:py-8">
        {/* Page title & Check All action */}
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <div className="flex items-center gap-2.5">
              <span className="rounded-lg bg-primary/10 p-2 text-primary">
                <Tag className="h-5 w-5" />
              </span>
              <h2 className="text-xl font-semibold tracking-tight sm:text-2xl">{copy.pageTitle}</h2>
            </div>
            <p className="mt-1 text-sm text-muted-foreground">{copy.pageSubtitle}</p>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <span className="text-xs font-medium text-muted-foreground">
              {copy.activeSummary(activeWatches.length, reachedCount, blockedCount)}
            </span>
            <Button
              type="button"
              onClick={() => void handleCheckAll()}
              disabled={checkAllMutation.isPending || activeWatches.length === 0}
            >
              {checkAllMutation.isPending ? (
                <>
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  {copy.checkingAll}
                </>
              ) : (
                <>
                  <RefreshCw className="mr-2 h-4 w-4" />
                  {copy.checkAllNow}
                </>
              )}
            </Button>
          </div>
        </div>

        {/* Target reached alert banner */}
        {reachedCount > 0 && (
          <div
            role="status"
            className="flex items-center gap-3 rounded-xl border border-emerald-500/40 bg-emerald-500/10 px-4 py-3 text-emerald-800 dark:text-emerald-200"
          >
            <BellRing className="h-5 w-5 shrink-0" />
            <span className="text-sm font-semibold">{copy.reachedBannerTitle(reachedCount)}</span>
          </div>
        )}

        {/* Add watch form */}
        <section className="rounded-xl border bg-card p-4 shadow-sm sm:p-6">
          <h3 className="mb-4 text-base font-semibold">{copy.addItemTitle}</h3>
          <form
            onSubmit={(event) => {
              void handleAddSubmit(event);
            }}
            className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4"
          >
            <label className="grid gap-1.5 text-sm font-medium">
              {copy.productName}
              <Input
                required
                maxLength={200}
                value={name}
                placeholder={copy.productNamePlaceholder}
                onChange={(event) => {
                  setName(event.target.value);
                }}
              />
            </label>
            <label className="grid gap-1.5 text-sm font-medium lg:col-span-2">
              <span className="flex items-center justify-between gap-2">
                <span>{copy.productUrl}</span>
                {previewStore && (
                  <span className="text-xs font-normal text-muted-foreground">
                    {copy.detectedStore}{' '}
                    <Badge variant="outline" className="ml-1">
                      {copy.stores[previewStore]}
                    </Badge>
                  </span>
                )}
              </span>
              <Input
                required
                type="url"
                maxLength={2048}
                value={url}
                placeholder={copy.productUrlPlaceholder}
                onChange={(event) => {
                  setUrl(event.target.value);
                }}
              />
            </label>
            <label className="grid gap-1.5 text-sm font-medium">
              {copy.targetPrice}
              <Input
                required
                type="number"
                step="0.01"
                min="0.01"
                value={targetPrice}
                placeholder="499.90"
                onChange={(event) => {
                  setTargetPrice(event.target.value);
                }}
              />
            </label>
            <label className="grid gap-1.5 text-sm font-medium sm:col-span-2 lg:col-span-3">
              {copy.notes}
              <Input
                maxLength={1000}
                value={notes}
                placeholder={copy.notesPlaceholder}
                onChange={(event) => {
                  setNotes(event.target.value);
                }}
              />
            </label>
            <div className="flex items-end">
              <Button type="submit" className="w-full" disabled={createMutation.isPending}>
                {createMutation.isPending ? (
                  <>
                    <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                    {copy.adding}
                  </>
                ) : (
                  <>
                    <Plus className="mr-2 h-4 w-4" />
                    {copy.addButton}
                  </>
                )}
              </Button>
            </div>
          </form>
        </section>

        {/* Active watches */}
        <section className="rounded-xl border bg-card p-4 shadow-sm sm:p-6">
          <h3 className="mb-4 text-base font-semibold">
            {copy.activeItems} ({activeWatches.length})
          </h3>

          {isLoading ? (
            <div className="flex items-center justify-center py-10 text-sm text-muted-foreground">
              <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              {copy.loading}
            </div>
          ) : isError ? (
            <div className="flex flex-col items-center gap-3 py-8 text-center">
              <p className="text-sm text-destructive">{copy.loadError}</p>
              <Button variant="outline" size="sm" onClick={() => void refetch()}>
                {copy.retry}
              </Button>
            </div>
          ) : activeWatches.length === 0 ? (
            <p className="py-6 text-center text-sm text-muted-foreground">{copy.noActiveItems}</p>
          ) : (
            <div className="grid gap-4">
              {activeWatches.map((watch) => {
                const diffPercent =
                  watch.currentPrice !== null && watch.targetPrice > 0
                    ? ((watch.currentPrice - watch.targetPrice) / watch.targetPrice) * 100
                    : null;
                const isCheckingThis = checkingId === watch.id && checkMutation.isPending;

                return (
                  <article
                    key={watch.id}
                    className={`rounded-lg border p-4 transition-colors ${
                      watch.isTargetReached
                        ? 'border-emerald-500/60 bg-emerald-500/5'
                        : 'bg-background/50'
                    }`}
                  >
                    <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
                      <div className="min-w-0 flex-1 space-y-1.5">
                        <div className="flex flex-wrap items-center gap-2">
                          <a
                            href={watch.url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1.5 font-semibold text-foreground hover:text-primary hover:underline"
                            title={copy.openLink}
                          >
                            <span className="truncate">{watch.name}</span>
                            <ExternalLink className="h-3.5 w-3.5 shrink-0" />
                          </a>
                          <Badge variant="outline">{copy.stores[watch.store]}</Badge>
                          {watch.isTargetReached && (
                            <Badge className="bg-emerald-600 text-white hover:bg-emerald-600">
                              <CheckCircle2 className="mr-1 h-3 w-3" />
                              {copy.targetReachedBadge}
                            </Badge>
                          )}
                          <Badge
                            variant={fetchStatusBadgeVariant(watch.lastFetchStatus)}
                            title={
                              watch.lastFetchStatus === 'BLOCKED'
                                ? copy.blockedHint
                                : watch.lastFetchError ?? undefined
                            }
                          >
                            {copy.fetchStatuses[watch.lastFetchStatus]}
                          </Badge>
                        </div>

                        {watch.notes && (
                          <p className="text-xs text-muted-foreground">{watch.notes}</p>
                        )}

                        <div className="flex flex-wrap items-center gap-x-5 gap-y-1 text-sm">
                          <span>
                            <span className="text-muted-foreground">{copy.currentLabel}: </span>
                            <strong
                              className={
                                watch.isTargetReached
                                  ? 'text-emerald-600 dark:text-emerald-400'
                                  : ''
                              }
                            >
                              {watch.currentPrice !== null
                                ? formatCurrency(watch.currentPrice, language)
                                : copy.unavailable}
                            </strong>
                            {diffPercent !== null && (
                              <span
                                className={`ml-1.5 text-xs ${
                                  diffPercent <= 0
                                    ? 'text-emerald-600 dark:text-emerald-400'
                                    : 'text-muted-foreground'
                                }`}
                              >
                                ({diffPercent > 0 ? '+' : ''}
                                {diffPercent.toFixed(1)}%)
                              </span>
                            )}
                          </span>
                          <span>
                            <span className="text-muted-foreground">{copy.targetLabel}: </span>
                            <strong>{formatCurrency(watch.targetPrice, language)}</strong>
                          </span>
                          <span>
                            <span className="text-muted-foreground">{copy.lowestLabel}: </span>
                            <span>
                              {watch.lowestPrice !== null
                                ? formatCurrency(watch.lowestPrice, language)
                                : copy.unavailable}
                            </span>
                          </span>
                        </div>

                        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
                          <span>
                            {copy.lastCheckedLabel}:{' '}
                            {watch.lastCheckedAt
                              ? formatDateTime(watch.lastCheckedAt, language)
                              : copy.neverChecked}
                          </span>
                          {watch.lastFetchProvider && <span>({watch.lastFetchProvider})</span>}
                        </div>

                        {watch.lastFetchStatus === 'BLOCKED' && (
                          <p className="flex items-center gap-1.5 text-xs text-amber-700 dark:text-amber-400">
                            <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                            <span>
                              {watch.lastFetchError ?? copy.blockedHint} — {copy.blockedHint}
                            </span>
                          </p>
                        )}
                        {watch.lastFetchStatus === 'ERROR' && watch.lastFetchError && (
                          <p className="text-xs text-destructive">{watch.lastFetchError}</p>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        <Button
                          variant="outline"
                          size="sm"
                          disabled={isCheckingThis || checkAllMutation.isPending}
                          onClick={() => void handleCheckOne(watch.id)}
                        >
                          {isCheckingThis ? (
                            <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
                          ) : (
                            <RefreshCw className="mr-1.5 h-3.5 w-3.5" />
                          )}
                          {isCheckingThis ? copy.checking : copy.checkNow}
                        </Button>
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => {
                            setHistoryWatch(watch);
                          }}
                        >
                          <History className="mr-1.5 h-3.5 w-3.5" />
                          {copy.history}
                        </Button>
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => {
                            setEditingWatch(watch);
                          }}
                        >
                          <Pencil className="mr-1.5 h-3.5 w-3.5" />
                          {copy.edit}
                        </Button>
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => {
                            setBuyingWatch(watch);
                          }}
                        >
                          <ShoppingBag className="mr-1.5 h-3.5 w-3.5" />
                          {copy.markBought}
                        </Button>
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => void handleArchive(watch.id)}
                          aria-label={copy.archive}
                          title={copy.archive}
                        >
                          <Archive className="h-4 w-4" />
                        </Button>
                        <Button
                          variant="ghost"
                          size="sm"
                          className="text-destructive hover:text-destructive"
                          onClick={() => void handleDelete(watch.id)}
                          aria-label={copy.delete}
                          title={copy.delete}
                        >
                          <Trash2 className="h-4 w-4" />
                        </Button>
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </section>

        {/* Bought items section */}
        <section className="rounded-xl border bg-card p-4 shadow-sm sm:p-6">
          <button
            type="button"
            onClick={() => {
              setShowBought((prev) => !prev);
            }}
            className="flex w-full items-center justify-between text-left text-base font-semibold"
          >
            <span className="flex items-center gap-2">
              {showBought ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
              <ShoppingBag className="h-4 w-4 text-muted-foreground" />
              {copy.boughtSection} ({boughtWatches.length})
            </span>
          </button>

          {showBought && (
            <div className="mt-4 grid gap-3">
              {boughtWatches.length === 0 ? (
                <p className="text-sm text-muted-foreground">{copy.noHistorySection}</p>
              ) : (
                boughtWatches.map((watch) => (
                  <div
                    key={watch.id}
                    className="flex flex-col gap-2 rounded-lg border p-3 sm:flex-row sm:items-center sm:justify-between"
                  >
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <a
                          href={watch.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="font-medium hover:underline"
                        >
                          {watch.name}
                        </a>
                        <Badge variant="outline">{copy.stores[watch.store]}</Badge>
                      </div>
                      <div className="flex flex-wrap gap-x-4 text-xs text-muted-foreground">
                        {watch.boughtPrice !== null && (
                          <span>
                            {copy.boughtForLabel}: {formatCurrency(watch.boughtPrice, language)}
                          </span>
                        )}
                        {watch.boughtAt && (
                          <span>
                            {copy.boughtAtLabel}: {formatDate(watch.boughtAt, language)}
                          </span>
                        )}
                        <span>
                          {copy.targetLabel}: {formatCurrency(watch.targetPrice, language)}
                        </span>
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => {
                          setHistoryWatch(watch);
                        }}
                      >
                        <History className="mr-1.5 h-3.5 w-3.5" />
                        {copy.history}
                      </Button>
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => void handleRestore(watch.id)}
                      >
                        <RotateCcw className="mr-1.5 h-3.5 w-3.5" />
                        {copy.restore}
                      </Button>
                      <Button
                        variant="ghost"
                        size="sm"
                        className="text-destructive hover:text-destructive"
                        onClick={() => void handleDelete(watch.id)}
                        aria-label={copy.delete}
                      >
                        <Trash2 className="h-4 w-4" />
                      </Button>
                    </div>
                  </div>
                ))
              )}
            </div>
          )}
        </section>

        {/* Archived items section */}
        <section className="rounded-xl border bg-card p-4 shadow-sm sm:p-6">
          <button
            type="button"
            onClick={() => {
              setShowArchived((prev) => !prev);
            }}
            className="flex w-full items-center justify-between text-left text-base font-semibold"
          >
            <span className="flex items-center gap-2">
              {showArchived ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
              <Archive className="h-4 w-4 text-muted-foreground" />
              {copy.archivedSection} ({archivedWatches.length})
            </span>
          </button>

          {showArchived && (
            <div className="mt-4 grid gap-3">
              {archivedWatches.length === 0 ? (
                <p className="text-sm text-muted-foreground">{copy.noHistorySection}</p>
              ) : (
                archivedWatches.map((watch) => (
                  <div
                    key={watch.id}
                    className="flex flex-col gap-2 rounded-lg border p-3 sm:flex-row sm:items-center sm:justify-between"
                  >
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <a
                          href={watch.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="font-medium hover:underline"
                        >
                          {watch.name}
                        </a>
                        <Badge variant="outline">{copy.stores[watch.store]}</Badge>
                      </div>
                      <div className="flex flex-wrap gap-x-4 text-xs text-muted-foreground">
                        <span>
                          {copy.targetLabel}: {formatCurrency(watch.targetPrice, language)}
                        </span>
                        {watch.lowestPrice !== null && (
                          <span>
                            {copy.lowestLabel}: {formatCurrency(watch.lowestPrice, language)}
                          </span>
                        )}
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => {
                          setHistoryWatch(watch);
                        }}
                      >
                        <History className="mr-1.5 h-3.5 w-3.5" />
                        {copy.history}
                      </Button>
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => void handleRestore(watch.id)}
                      >
                        <RotateCcw className="mr-1.5 h-3.5 w-3.5" />
                        {copy.restore}
                      </Button>
                      <Button
                        variant="ghost"
                        size="sm"
                        className="text-destructive hover:text-destructive"
                        onClick={() => void handleDelete(watch.id)}
                        aria-label={copy.delete}
                      >
                        <Trash2 className="h-4 w-4" />
                      </Button>
                    </div>
                  </div>
                ))
              )}
            </div>
          )}
        </section>
      </main>

      <PromotionHistoryDialog
        watch={historyWatch}
        open={Boolean(historyWatch)}
        language={language}
        onOpenChange={(open) => {
          if (!open) setHistoryWatch(null);
        }}
      />

      <EditPromotionDialog
        key={editingWatch?.id ?? 'edit-none'}
        watch={editingWatch}
        open={Boolean(editingWatch)}
        language={language}
        isSaving={updateMutation.isPending}
        onOpenChange={(open) => {
          if (!open) setEditingWatch(null);
        }}
        onSave={handleUpdateWatch}
      />

      <MarkBoughtDialog
        key={buyingWatch?.id ?? 'buy-none'}
        watch={buyingWatch}
        open={Boolean(buyingWatch)}
        language={language}
        isSaving={markBoughtMutation.isPending}
        onOpenChange={(open) => {
          if (!open) setBuyingWatch(null);
        }}
        onConfirm={handleMarkBought}
      />
    </div>
  );
}
