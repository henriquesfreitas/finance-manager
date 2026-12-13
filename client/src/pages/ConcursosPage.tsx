import React, { useCallback, useMemo, useState } from 'react';
import {
  AlertCircle,
  GraduationCap,
  Languages,
  Loader2,
  LogOut,
  RefreshCw,
  Search,
} from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { ThemeToggle } from '@/components/ThemeToggle';
import { ConcursoCard } from '@/components/ConcursoCard';
import { ConcursoSearchLogPanel } from '@/components/ConcursoSearchLogPanel';
import { useAuth } from '@/contexts/auth-context';
import {
  useConcursoRuns,
  useConcursos,
  useTriggerConcursoSearch,
  useUpdateConcurso,
} from '@/hooks/useConcursos';
import {
  concursosCopy,
  getInitialConcursosLanguage,
  saveConcursosLanguage,
  type ConcursosLanguage,
} from '@/i18n/concursos';
import type { ConcursoLocationScope, UpdateConcursoPayload } from '@/types/concurso';

type TabKey = 'OPEN' | 'UPCOMING' | 'CLOSED' | 'FAVORITES' | 'DISMISSED' | 'ALL';

export function ConcursosPage(): React.JSX.Element {
  const auth = useAuth();
  const { admin } = auth;
  const [language, setLanguage] = useState<ConcursosLanguage>(getInitialConcursosLanguage);
  const [isLoggingOut, setIsLoggingOut] = useState(false);
  const [activeTab, setActiveTab] = useState<TabKey>('OPEN');
  const [locationFilter, setLocationFilter] = useState<ConcursoLocationScope | 'ALL'>('ALL');
  const [searchText, setSearchText] = useState('');

  const copy = concursosCopy[language];

  const handleRunCompleted = useCallback(
    (status: string) => {
      if (status === 'SUCCESS') toast.success(copy.searchFinishedSuccess);
      else if (status === 'PARTIAL') toast.warning(copy.searchFinishedPartial);
      else if (status === 'FAILED') toast.error(copy.searchFinishedFailed);
    },
    [copy.searchFinishedFailed, copy.searchFinishedPartial, copy.searchFinishedSuccess],
  );

  const queryFilters = useMemo(() => {
    const trimmedSearch = searchText.trim();
    return {
      status:
        activeTab === 'OPEN' || activeTab === 'UPCOMING' || activeTab === 'CLOSED'
          ? activeTab
          : ('ALL' as const),
      locationScope: locationFilter,
      includeDismissed: activeTab === 'DISMISSED',
      favoritesOnly: activeTab === 'FAVORITES',
      ...(trimmedSearch ? { search: trimmedSearch } : {}),
    };
  }, [activeTab, locationFilter, searchText]);

  const {
    data: concursosData,
    isLoading,
    isError,
    refetch,
  } = useConcursos(queryFilters);
  const { data: runsData } = useConcursoRuns(handleRunCompleted);
  const updateMutation = useUpdateConcurso();
  const triggerMutation = useTriggerConcursoSearch();

  const runs = runsData?.runs ?? [];
  const isSearchRunning =
    Boolean(concursosData?.activeRun) ||
    runs.some((run) => run.status === 'RUNNING') ||
    triggerMutation.isPending;

  const displayedItems = useMemo(() => {
    const items = concursosData?.items ?? [];
    if (activeTab === 'DISMISSED') {
      return items.filter((item) => item.isDismissed);
    }
    return items;
  }, [activeTab, concursosData?.items]);

  const counts = concursosData?.counts ?? {
    open: 0,
    upcoming: 0,
    closed: 0,
    favorites: 0,
    dismissed: 0,
    totalActive: 0,
  };

  function changeLanguage(next: ConcursosLanguage): void {
    setLanguage(next);
    saveConcursosLanguage(next);
  }

  async function handleLogout(): Promise<void> {
    setIsLoggingOut(true);
    try {
      await auth.logout();
    } finally {
      setIsLoggingOut(false);
    }
  }

  async function handleTriggerSearch(): Promise<void> {
    try {
      await triggerMutation.mutateAsync(undefined);
      toast.success(copy.searchStartedToast);
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : '';
      if (message.toLowerCase().includes('already in progress')) {
        toast.info(copy.searchAlreadyRunning);
      } else {
        toast.error(copy.searchStartError);
      }
    }
  }

  async function handleUpdateConcurso(id: string, payload: UpdateConcursoPayload): Promise<void> {
    try {
      await updateMutation.mutateAsync({ id, payload });
      toast.success(copy.savedToast);
    } catch {
      toast.error(copy.updateError);
    }
  }

  const tabs: Array<{ key: TabKey; count: number }> = [
    { key: 'OPEN', count: counts.open },
    { key: 'UPCOMING', count: counts.upcoming },
    { key: 'CLOSED', count: counts.closed },
    { key: 'FAVORITES', count: counts.favorites },
    { key: 'DISMISSED', count: counts.dismissed },
    { key: 'ALL', count: counts.totalActive },
  ];

  const locationOptions: Array<ConcursoLocationScope | 'ALL'> = [
    'ALL',
    'SANTA_CATARINA',
    'REMOTE',
    'NACIONAL',
  ];

  return (
    <div
      lang={language === 'pt' ? 'pt-BR' : 'en'}
      className="min-h-screen w-full max-w-full overflow-x-clip bg-background"
    >
      <header className="app-header bg-blue-600 text-white shadow-md">
        <div className="container mx-auto flex min-h-16 flex-wrap items-center justify-between gap-3 px-4 py-3">
          <h1 className="text-lg font-semibold tracking-tight sm:text-2xl">{copy.appTitle}</h1>
          <div className="ml-auto flex flex-wrap items-center justify-end gap-3 sm:gap-5">
            <nav
              aria-label={language === 'pt' ? 'Menu principal' : 'Main menu'}
              className="flex items-center gap-3 text-sm sm:gap-4 sm:text-base lg:text-lg"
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
              <span aria-current="page" className="underline underline-offset-4">
                {copy.concursos}
              </span>
              {admin?.permissions.includes('PROMOTIONS') && (
                <a href="/promotions" className="text-white/90 hover:text-white hover:underline">
                  {copy.promotions}
                </a>
              )}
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
                    changeLanguage(event.target.value as ConcursosLanguage);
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
                    {admin?.username && <span className="hidden sm:inline">{admin.username}</span>}
                    <span className="sr-only sm:not-sr-only sm:ml-1">{copy.signOut}</span>
                  </>
                )}
              </Button>
            </div>
          </div>
        </div>
      </header>

      <main className="container mx-auto space-y-6 px-4 py-6 sm:py-8">
        {/* Title + Run Search Now action */}
        <section className="flex flex-col gap-4 rounded-xl border bg-card p-4 shadow-sm sm:flex-row sm:items-center sm:justify-between sm:p-6">
          <div className="flex items-start gap-3">
            <span className="rounded-lg bg-primary/10 p-2.5 text-primary">
              <GraduationCap className="h-6 w-6" />
            </span>
            <div>
              <h2 className="text-lg font-semibold sm:text-xl">{copy.pageTitle}</h2>
              <p className="mt-0.5 text-sm text-muted-foreground">{copy.pageSubtitle}</p>
            </div>
          </div>

          <Button
            type="button"
            onClick={() => void handleTriggerSearch()}
            disabled={isSearchRunning}
            className="gap-2 self-start sm:self-center"
          >
            {isSearchRunning ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <RefreshCw className="h-4 w-4" />
            )}
            {isSearchRunning ? copy.searchRunning : copy.runSearchNow}
          </Button>
        </section>

        {/* Last search run & per-site log */}
        <ConcursoSearchLogPanel runs={runs} language={language} />

        {/* Tabs & filters */}
        <section className="space-y-3">
          <div className="flex flex-wrap items-center gap-2" role="tablist" aria-label={copy.concursos}>
            {tabs.map((tab) => {
              const selected = activeTab === tab.key;
              return (
                <Button
                  key={tab.key}
                  type="button"
                  role="tab"
                  aria-selected={selected}
                  variant={selected ? 'default' : 'outline'}
                  size="sm"
                  onClick={() => {
                    setActiveTab(tab.key);
                  }}
                  className="gap-1.5"
                >
                  <span>{copy.tabs[tab.key]}</span>
                  <span
                    className={`rounded-full px-1.5 py-0.5 text-[11px] tabular-nums ${
                      selected ? 'bg-white/20 text-white' : 'bg-muted text-muted-foreground'
                    }`}
                  >
                    {tab.count}
                  </span>
                </Button>
              );
            })}
          </div>

          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex flex-wrap items-center gap-1.5">
              {locationOptions.map((loc) => (
                <Button
                  key={loc}
                  type="button"
                  size="sm"
                  variant={locationFilter === loc ? 'secondary' : 'ghost'}
                  onClick={() => {
                    setLocationFilter(loc);
                  }}
                  className="text-xs"
                >
                  {copy.locations[loc]}
                </Button>
              ))}
            </div>

            <div className="relative w-full sm:max-w-xs">
              <Search className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
              <Input
                value={searchText}
                onChange={(event) => {
                  setSearchText(event.target.value);
                }}
                placeholder={copy.searchPlaceholder}
                aria-label={copy.searchPlaceholder}
                className="pl-8"
              />
            </div>
          </div>
        </section>

        {/* Results */}
        {isLoading ? (
          <div className="flex items-center justify-center gap-2 rounded-xl border bg-card p-10 text-sm text-muted-foreground">
            <Loader2 className="h-5 w-5 animate-spin" />
            <span>{copy.loading}</span>
          </div>
        ) : isError ? (
          <div className="flex flex-col items-center justify-center gap-3 rounded-xl border border-destructive/40 bg-card p-8 text-center">
            <AlertCircle className="h-6 w-6 text-destructive" />
            <p className="text-sm text-muted-foreground">{copy.loadError}</p>
            <Button type="button" variant="outline" size="sm" onClick={() => void refetch()}>
              {copy.retry}
            </Button>
          </div>
        ) : displayedItems.length === 0 ? (
          <div className="rounded-xl border border-dashed bg-card p-10 text-center">
            <p className="font-medium text-foreground">{copy.emptyTitle}</p>
            <p className="mt-1 text-sm text-muted-foreground">{copy.emptyHint}</p>
          </div>
        ) : (
          <section className="grid gap-4">
            {displayedItems.map((concurso) => (
              <ConcursoCard
                key={concurso.id}
                concurso={concurso}
                language={language}
                isUpdating={updateMutation.isPending}
                onUpdate={handleUpdateConcurso}
              />
            ))}
          </section>
        )}
      </main>
    </div>
  );
}
