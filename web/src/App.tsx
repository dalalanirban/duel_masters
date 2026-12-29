import React, { useState, useEffect, useCallback, Suspense } from 'react';
import { Swords, Check, ExternalLink, Layers, AlertTriangle, RotateCcw, User, Sparkles } from 'lucide-react';
import type { CardCatalog } from './data/cardCatalogCore';
import { loadCardCatalog } from './data/cardCatalogBrowser';
import { useDeckBuilder } from './hooks/useDeckBuilder';
import { useGachaState, useGachaCardGate } from './hooks/useGachaCollection';
import { AuthProvider, useAuth } from './hooks/useAuth';
import { ChunkErrorBoundary } from './components/common/ChunkErrorBoundary';
import { AvatarBadge } from './components/profile/AvatarBadge';
import { AuthGate } from './components/profile/AuthGate';

const loadExplorerWorkspace = () => import('./components/explorer/ExplorerWorkspace');
const loadDuelArena = () => import('./components/duel/DuelArena');
const loadProfilePage = () => import('./components/profile/ProfilePage');
const loadStoreTab = () => import('./components/gacha/StoreTab');
const loadGachaDeckExplorer = () => import('./components/explorer/GachaDeckExplorer');

const LazyDuelArena = React.lazy(loadDuelArena);
const LazyProfilePage = React.lazy(loadProfilePage);
const LazyStoreTab = React.lazy(loadStoreTab);
const LazyGachaDeckExplorer = React.lazy(loadGachaDeckExplorer);

type ActiveTab = 'explorer' | 'duel' | 'profile' | 'store';

function resolveInitialTab(): ActiveTab {
  if (typeof window === 'undefined') return 'explorer';
  const params = new URLSearchParams(window.location.search);
  const tab = params.get('tab');
  if (tab === 'duel' || params.has('room')) return 'duel';
  if (tab === 'store') return 'store';
  if (tab === 'gacha') return 'store';
  if (tab === 'matchHistory') return 'profile';
  if (tab === 'profile') return 'profile';
  return 'explorer';
}

function resolveInitialRoomCode(): string | null {
  if (typeof window === 'undefined') return null;
  const raw = new URLSearchParams(window.location.search).get('room');
  const trimmed = raw?.trim().toUpperCase();
  return trimmed ? trimmed : null;
}

/**
 * Preloads a tab's lazy chunk so navigation feels instant. Failures are
 * swallowed here — ChunkErrorBoundary surfaces retry controls if the lazy
 * component rejects.
 */
function preloadTabChunk(tab: ActiveTab): void {
  const loader =
    tab === 'duel'
      ? loadDuelArena()
      : tab === 'profile'
        ? loadProfilePage()
        : tab === 'store'
          ? loadStoreTab()
          : tab === 'explorer'
            ? loadGachaDeckExplorer()
            : loadExplorerWorkspace();
  void loader.catch(() => {});
}

const ExplorerLoadingSkeleton: React.FC = () => (
  <div
    data-testid="explorer-loading-skeleton"
    className="flex flex-col lg:flex-row gap-6 items-start animate-pulse"
  >
    <div className="flex-1 w-full space-y-5">
      <div className="h-32 rounded-xl bg-dark-surface-container-low border border-dark-outline-variant/60" />
      <div className="grid grid-cols-2 sm:grid-cols-2 md:grid-cols-3 xl:grid-cols-4 gap-4 sm:gap-5">
        {Array.from({ length: 8 }).map((_, idx) => (
          <div
            key={idx}
            className="w-full max-w-[208px] aspect-[491/682] rounded-xl bg-dark-surface-container-low border border-dark-outline-variant/50"
          />
        ))}
      </div>
    </div>
    <div className="w-full lg:w-[380px] xl:w-[420px] shrink-0 h-[65vh] lg:h-[calc(100vh-5rem)] rounded-xl bg-dark-surface-container-low border border-dark-outline-variant/60" />
  </div>
);

const DuelLoadingSkeleton: React.FC = () => (
  <div
    data-testid="duel-loading-skeleton"
    className="h-[100dvh] w-full overflow-hidden bg-dark-background flex flex-col justify-between p-4 sm:p-6"
  >
    <div className="h-12 rounded-lg bg-dark-surface-container-low border border-dark-outline-variant/50 animate-pulse" />
    <div className="my-auto mx-auto flex flex-col items-center gap-3 text-center">
      <div className="w-12 h-12 rounded-xl bg-dark-primary-container border border-dark-primary/40 flex items-center justify-center text-dark-on-primary-container animate-pulse">
        <Swords className="w-6 h-6" />
      </div>
      <div className="space-y-1">
        <p className="font-headline font-semibold text-sm tracking-wide text-dark-on-surface">
          Preparing Kaijudo Arena
        </p>
        <p className="font-body text-xs text-dark-on-surface-variant">
          Loading Duel Engine &amp; 12-Set Card Archive...
        </p>
      </div>
    </div>
    <div className="h-24 rounded-lg bg-dark-surface-container-low border border-dark-outline-variant/50 animate-pulse" />
  </div>
);

const ProfileLoadingSkeleton: React.FC = () => (
  <div
    data-testid="profile-loading-skeleton"
    className="flex flex-col gap-4 animate-pulse max-w-4xl mx-auto w-full"
  >
    <div className="h-36 rounded-xl bg-dark-surface-container-low border border-dark-outline-variant/60" />
    <div className="grid grid-cols-2 sm:grid-cols-3 gap-4">
      {Array.from({ length: 6 }).map((_, idx) => (
        <div
          key={idx}
          className="h-20 rounded-xl bg-dark-surface-container-low border border-dark-outline-variant/50"
        />
      ))}
    </div>
    <div className="h-32 rounded-xl bg-dark-surface-container-low border border-dark-outline-variant/50" />
  </div>
);

const StoreLoadingSkeleton: React.FC = () => (
  <div
    data-testid="store-loading-skeleton"
    className="flex flex-col gap-4 animate-pulse max-w-6xl mx-auto w-full"
  >
    <div className="h-32 rounded-xl bg-dark-surface-container-low border border-dark-outline-variant/60" />
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
      <div className="h-80 rounded-xl bg-dark-surface-container-low border border-dark-outline-variant/50" />
      <div className="h-80 rounded-xl bg-dark-surface-container-low border border-dark-outline-variant/50" />
    </div>
  </div>
);

interface AppWorkspaceProps {
  catalog: CardCatalog;
  activeTab: ActiveTab;
  onSelectTab: (tab: ActiveTab) => void;
  tabRetryKey: number;
  onRetryTab: () => void;
  onNotify: (message: string) => void;
}

const AppWorkspace: React.FC<AppWorkspaceProps> = ({
  catalog,
  activeTab,
  onSelectTab,
  tabRetryKey,
  onRetryTab,
  onNotify
}) => {
  const {
    activeDeck,
    savedDecks,
    totalCards,
    deckStatus,
    deckLegality,
    isSaveModalOpen,
    setIsSaveModalOpen,
    addCard,
    removeCard,
    removeAllOfCard,
    clearDeck,
    createBlankDeck,
    loadDeck,
    saveDeck,
    deleteDeck,
    setDeckName,
    getCardCountInDeck,
    getCanonicalCardCountInDeck,
    presetDecks: presetDecksBuilder,
    exportAsText
  } = useDeckBuilder(catalog);

  const { activeMode, collection } = useGachaState();

  // Owned-copy gate for the card grid + card modal. In STANDARD mode the caller
  // passes `Number.MAX_SAFE_INTEGER` (unlimited), so `canAdd` reduces to the
  // original 4-copy canonical check and no "owned" badge renders — the deck
  // builder behaves byte-for-byte as before. In GACHA mode it reads the
  // player's collection, surfacing each card's owned count and blocking adds
  // beyond what the player owns.
  const getOwnedCount = useCallback(
    (cardId: string): number => {
      if (activeMode === 'STANDARD') return Number.MAX_SAFE_INTEGER;
      return collection ? (collection.ownedCards[cardId] || 0) : 0;
    },
    [activeMode, collection]
  );

  // Gacha-mode card-add gating: in GACHA mode restrict adds to cards the
  // player owns; in STANDARD mode the full catalogue is available.
  const canAddCard = useGachaCardGate(activeMode, collection);

  // Presets surface only in STANDARD mode (R5): GACHA mode shows only owned
  // cards + saved decks, never preset decks.
  const isStandard = activeMode === 'STANDARD';
  const presetDecks = isStandard ? presetDecksBuilder : [];

  const handleExportText = () => {
    const text = exportAsText();
    navigator.clipboard.writeText(text);
    onNotify('Decklist copied to clipboard!');
  };

  // Pending rematch deck requested from the profile history. When set, the
  // Duel Arena resolves it (by name) against the available opponent decks and
  // restarts with that deck, so the rematch itself is recorded too.
  const [rematchDeckName, setRematchDeckName] = useState<string | null>(null);
  const [hasOpenedDuel, setHasOpenedDuel] = useState<boolean>(activeTab === 'duel');
  const [initialRoomCode] = useState<string | null>(resolveInitialRoomCode);

  useEffect(() => {
    if (activeTab === 'duel') {
      setHasOpenedDuel(true);
    }
  }, [activeTab]);

  const handleRematch = useCallback(
    (opponentDeckName: string) => {
      setRematchDeckName(opponentDeckName);
      onSelectTab('duel');
    },
    [onSelectTab]
  );

  const clearRematch = useCallback(() => setRematchDeckName(null), []);

  return (
    <>
      {activeTab !== 'duel' && (
        <AppHeader
          activeTab={activeTab}
          onSelectTab={onSelectTab}
          deckName={activeDeck.name}
          totalCards={totalCards}
          isStandard={isStandard}
        />
      )}

      <main
        className={
          activeTab === 'duel'
            ? 'flex-1 min-h-0 overflow-hidden p-0 max-w-none w-full'
            : 'flex-1 max-w-[1700px] w-full mx-auto p-4 md:p-6 lg:p-8'
        }
      >
        {hasOpenedDuel && (
          <div className={activeTab === 'duel' ? 'h-full w-full' : 'hidden'}>
            <ChunkErrorBoundary
              key={`duel-${tabRetryKey}`}
              label="Duel Battle Arena"
              fullViewport={true}
              onRetry={onRetryTab}
            >
              <Suspense fallback={<DuelLoadingSkeleton />}>
                <LazyDuelArena
                  activeDeck={activeDeck}
                  activeMode={activeMode ?? undefined}
                  savedDecks={savedDecks}
                  presetDecks={catalog.presetDecks}
                  cardMap={catalog.cardMap}
                  isTabActive={activeTab === 'duel'}
                  initialRoomCode={initialRoomCode}
                  onNavigateToBuilder={() => onSelectTab('explorer')}
                  onNavigateToMatchHistory={() => onSelectTab('profile')}
                  pendingRematchDeckName={rematchDeckName}
                  onRematchResolved={clearRematch}
                />
              </Suspense>
            </ChunkErrorBoundary>
          </div>
        )}

        {activeTab !== 'duel' && activeTab !== 'store' && (
          <ChunkErrorBoundary
            key={`${activeTab}-${tabRetryKey}`}
            label={
              activeTab === 'profile'
                ? 'Player Profile'
                : 'Card Explorer'
            }
            fullViewport={false}
            onRetry={onRetryTab}
          >
            <Suspense
              fallback={
                activeTab === 'profile' ? (
                  <ProfileLoadingSkeleton />
                ) : (
                  <ExplorerLoadingSkeleton />
                )
              }
            >
              {activeTab === 'explorer' ? (
                <LazyGachaDeckExplorer
                  catalog={catalog}
                  activeDeck={activeDeck}
                  savedDecks={savedDecks}
                  totalCards={totalCards}
                  deckStatus={deckStatus}
                  overLimitCards={deckLegality.overLimitCards}
                  isSaveModalOpen={isSaveModalOpen}
                  setIsSaveModalOpen={setIsSaveModalOpen}
                  addCard={addCard}
                  removeCard={removeCard}
                  removeAllOfCard={removeAllOfCard}
                  clearDeck={clearDeck}
                  createBlankDeck={createBlankDeck}
                  loadDeck={loadDeck}
                  saveDeck={saveDeck}
                  deleteDeck={deleteDeck}
                  setDeckName={setDeckName}
                  getCardCountInDeck={getCardCountInDeck}
                  getCanonicalCardCountInDeck={getCanonicalCardCountInDeck}
                  getOwnedCount={getOwnedCount}
                  onExportText={handleExportText}
                  onNotify={onNotify}
                  canAddCard={canAddCard}
                  presetDecks={presetDecks}
                />
              ) : (
                <LazyProfilePage onRematch={handleRematch} />
              )}
            </Suspense>
          </ChunkErrorBoundary>
        )}

        {activeTab === 'store' && !isStandard && (
          <ChunkErrorBoundary
            key={`store-${tabRetryKey}`}
            label="Store"
            fullViewport={false}
            onRetry={onRetryTab}
          >
            <Suspense fallback={<StoreLoadingSkeleton />}>
              <LazyStoreTab />
            </Suspense>
          </ChunkErrorBoundary>
        )}
      </main>
    </>
  );
};

interface HeaderAccountProps {
  onSelectTab: (tab: ActiveTab) => void;
}

/**
 * Header account chip. Consumes the auth context directly so AppHeader stays
 * prop-driven: authed → avatar + display name, guest → Sign in. Both navigate
 * to the profile tab, which owns the auth modal.
 */
const HeaderAccount: React.FC<HeaderAccountProps> = ({ onSelectTab }) => {
  const { status, user } = useAuth();

  if (status === 'authed' && user) {
    return (
      <button
        type="button"
        onClick={() => onSelectTab('profile')}
        title={`Signed in as ${user.displayName}`}
        className="flex items-center gap-2 pl-1 pr-2.5 py-1 rounded-lg bg-dark-surface-container hover:bg-dark-surface-container-high border border-dark-outline-variant/60 hover:border-dark-outline/60 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-dark-primary/70"
      >
        <AvatarBadge avatarId={user.avatarId} size="sm" />
        <span className="hidden sm:block font-display font-semibold text-xs text-dark-on-surface max-w-[120px] truncate">
          {user.displayName}
        </span>
      </button>
    );
  }

  return (
    <button
      type="button"
      onClick={() => onSelectTab('profile')}
      title="Sign in to track your duels"
      className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-dark-primary/45 text-dark-primary hover:bg-dark-primary-container/30 font-display font-semibold text-xs transition-colors whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-dark-primary/70"
    >
      <User className="w-3.5 h-3.5 shrink-0" />
      <span className="hidden sm:inline">Sign in</span>
    </button>
  );
};

interface AppHeaderProps {
  activeTab: ActiveTab;
  onSelectTab: (tab: ActiveTab) => void;
  deckName?: string;
  totalCards?: number;
  isStandard?: boolean;
}

const AppHeader: React.FC<AppHeaderProps> = ({
  activeTab,
  onSelectTab,
  deckName,
  totalCards,
  isStandard = false
}) => (
  <header className="sticky top-0 z-30 bg-dark-surface-container-lowest/90 backdrop-blur-md border-b border-dark-outline-variant/60 px-3 md:px-6 lg:px-8 py-2">
    <div className="max-w-[1700px] mx-auto flex items-center justify-between gap-2 h-full min-w-0">
      {/* Logo & Branding */}
      <div className="flex items-center gap-2.5 shrink-0">
        <div className="flex items-center justify-center w-8 h-8 sm:w-9 sm:h-9 rounded-lg bg-dark-primary-container border border-dark-primary/40 text-dark-on-primary-container shadow-sm shrink-0">
          <Swords className="w-[18px] h-[18px]" />
        </div>
        <div className="hidden min-[420px]:flex flex-col leading-none">
          <h1 className="font-display font-bold whitespace-nowrap text-sm sm:text-base tracking-tight text-dark-on-surface">
            DUEL MASTERS
          </h1>
          <span className="hidden sm:block font-arena-mono text-[9px] uppercase tracking-[0.14em] text-dark-secondary/90 mt-0.5">
            Kaijudo Arena
          </span>
        </div>
      </div>

      {/* Top Navigation Tabs */}
      <nav
        aria-label="Primary navigation"
        className="flex items-center gap-1 p-1 bg-dark-surface-container-low border border-dark-outline-variant/60 rounded-xl shrink-0"
      >
        <button
          type="button"
          onClick={() => onSelectTab('explorer')}
          aria-current={activeTab === 'explorer' ? 'page' : undefined}
          className={`flex items-center gap-1.5 px-2.5 py-1.5 sm:px-3.5 rounded-lg font-display font-semibold text-[11px] sm:text-xs whitespace-nowrap transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-dark-primary/70 ${
            activeTab === 'explorer'
              ? 'bg-dark-primary text-dark-on-primary shadow-sm'
              : 'text-dark-on-surface-variant hover:text-dark-on-surface hover:bg-dark-surface-container-high'
          }`}
        >
          <Layers className="w-3.5 h-3.5 shrink-0" />
          <span className="hidden lg:inline">Card Explorer &amp; Deck Builder</span>
          <span className="lg:hidden">Explorer</span>
        </button>

        <button
          type="button"
          onClick={() => onSelectTab('duel')}
          aria-current={activeTab === 'duel' ? 'page' : undefined}
          className={`flex items-center gap-1.5 px-2.5 py-1.5 sm:px-3.5 rounded-lg font-display font-semibold text-[11px] sm:text-xs whitespace-nowrap transition-colors relative focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-dark-primary/70 ${
            activeTab === 'duel'
              ? 'bg-dark-primary text-dark-on-primary shadow-sm'
              : 'text-dark-on-surface-variant hover:text-dark-on-surface hover:bg-dark-surface-container-high'
          }`}
        >
          <Swords className="w-3.5 h-3.5 shrink-0" />
          <span className="hidden lg:inline">Duel Battle Arena</span>
          <span className="lg:hidden">Battle Arena</span>
          <span className="flex h-2 w-2 relative shrink-0" aria-hidden="true">
            <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-dark-secondary opacity-70" />
            <span className="relative inline-flex rounded-full h-2 w-2 bg-dark-secondary" />
          </span>
        </button>

        <button
          type="button"
          onClick={() => onSelectTab('profile')}
          aria-current={activeTab === 'profile' ? 'page' : undefined}
          className={`flex items-center gap-1.5 px-2.5 py-1.5 sm:px-3.5 rounded-lg font-display font-semibold text-[11px] sm:text-xs whitespace-nowrap transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-dark-primary/70 ${
            activeTab === 'profile'
              ? 'bg-dark-primary text-dark-on-primary shadow-sm'
              : 'text-dark-on-surface-variant hover:text-dark-on-surface hover:bg-dark-surface-container-high'
          }`}
        >
          <User className="w-3.5 h-3.5 shrink-0" />
          <span className="hidden lg:inline">Player Profile</span>
          <span className="lg:hidden">Profile</span>
        </button>

        {isStandard ? null : (
          <button
            type="button"
            onClick={() => onSelectTab('store')}
            aria-current={activeTab === 'store' ? 'page' : undefined}
            className={`flex items-center gap-1.5 px-2.5 py-1.5 sm:px-3.5 rounded-lg font-display font-semibold text-[11px] sm:text-xs whitespace-nowrap transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-dark-primary/70 ${
              activeTab === 'store'
                ? 'bg-dark-primary text-dark-on-primary shadow-sm'
                : 'text-dark-on-surface-variant hover:text-dark-on-surface hover:bg-dark-surface-container-high'
            }`}
          >
            <Sparkles className="w-3.5 h-3.5 shrink-0" />
            <span>Store</span>
          </button>
        )}
      </nav>

      {/* Quick Stats Pill */}
      <div className="flex items-center gap-2 shrink-0">
        {deckName !== undefined && totalCards !== undefined ? (
          <div className="hidden 2xl:flex items-center gap-2 px-3 py-1 rounded-lg bg-dark-surface-container-low border border-dark-outline-variant/60 text-xs">
            <span className="text-dark-outline">Active Deck</span>
            <span className="font-display font-semibold text-dark-secondary truncate max-w-[190px]">
              {deckName}
            </span>
            <span className="font-arena-mono text-[11px] px-1.5 py-0.5 rounded bg-dark-surface-container-high text-dark-on-surface tabular-nums">
              {totalCards >= 40 ? `${totalCards} Cards` : `${totalCards}/40+ Draft`}
            </span>
          </div>
        ) : (
          <div className="hidden 2xl:flex items-center gap-2 px-3 py-1 rounded-lg bg-dark-surface-container-low border border-dark-outline-variant/60 text-xs animate-pulse">
            <span className="h-3 w-32 rounded bg-dark-surface-container-high" />
          </div>
        )}

        <a
          href="https://github.com/dalalanirban/duel_masters"
          target="_blank"
          rel="noreferrer"
          title="GitHub Repository"
          className="flex items-center gap-1 text-xs px-2.5 py-1.5 sm:px-3 rounded-lg bg-dark-surface-container hover:bg-dark-surface-container-high border border-dark-outline-variant/60 text-dark-on-surface-variant hover:text-dark-on-surface transition-colors whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-dark-primary/70"
        >
          <span className="hidden sm:inline">GitHub</span>
          <ExternalLink className="w-3 h-3 text-dark-outline shrink-0" />
        </a>

        <HeaderAccount onSelectTab={onSelectTab} />
      </div>
    </div>
  </header>
);

const AppShell: React.FC = () => {
  const [activeTab, setActiveTab] = useState<ActiveTab>(resolveInitialTab);
  const [catalog, setCatalog] = useState<CardCatalog | null>(null);
  const [catalogError, setCatalogError] = useState(false);
  const [catalogAttempt, setCatalogAttempt] = useState(0);
  const [tabRetryKey, setTabRetryKey] = useState(0);
  const [notification, setNotification] = useState<string | null>(null);

  // Zero-waterfall cold start: fetch card catalog and active lazy tab module in parallel
  useEffect(() => {
    let cancelled = false;
    setCatalogError(false);

    preloadTabChunk(activeTab);

    loadCardCatalog()
      .then((loaded) => {
        if (!cancelled) {
          setCatalog(loaded);
        }
      })
      .catch((err) => {
        console.error('Failed to load card catalog:', err);
        if (!cancelled) {
          setCatalogError(true);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [catalogAttempt]);

  const handleSelectTab = (tab: ActiveTab) => {
    preloadTabChunk(tab);
    setActiveTab(tab);
    if (typeof window !== 'undefined') {
      const url = new URL(window.location.href);
      if (tab === 'explorer') {
        url.searchParams.delete('tab');
        url.searchParams.delete('room');
      } else {
        url.searchParams.set('tab', tab);
      }
      window.history.replaceState({}, '', `${url.pathname}${url.search}${url.hash}`);
    }
  };

  const showNotification = (message: string) => {
    setNotification(message);
    setTimeout(() => setNotification(null), 3000);
  };

  return (
    <div
      className={`${
        activeTab === 'duel' ? 'h-[100dvh] overflow-hidden' : 'min-h-screen'
      } bg-dark-background text-dark-on-surface font-body flex flex-col`}
    >
      {!catalog ? (
        <>
          {activeTab !== 'duel' && (
            <AppHeader activeTab={activeTab} onSelectTab={handleSelectTab} />
          )}

          {catalogError ? (
            <main
              className={
                activeTab === 'duel'
                  ? 'h-[100dvh] flex items-center justify-center p-6'
                  : 'flex-1 flex items-center justify-center p-6'
              }
            >
              <div className="max-w-md w-full rounded-xl bg-dark-surface-container border border-dark-error/45 p-6 text-center shadow-2xl space-y-4">
                <div className="mx-auto w-11 h-11 rounded-lg bg-dark-error-container/50 border border-dark-error/40 flex items-center justify-center text-dark-error">
                  <AlertTriangle className="w-5 h-5" />
                </div>
                <div className="space-y-1">
                  <h2 className="font-display font-bold text-base text-dark-on-surface">
                    Unable to Load Card Catalog
                  </h2>
                  <p className="text-xs text-dark-on-surface-variant leading-relaxed">
                    Could not download the 12-set card database. Check your network and retry.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setCatalogAttempt((c) => c + 1)}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-dark-primary hover:brightness-110 text-dark-on-primary font-display font-semibold text-xs transition-all cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-dark-primary/70"
                >
                  <RotateCcw className="w-3.5 h-3.5" /> Retry Loading
                </button>
              </div>
            </main>
          ) : activeTab === 'duel' ? (
            <DuelLoadingSkeleton />
          ) : (
            <main className="flex-1 max-w-[1700px] w-full mx-auto p-4 md:p-6 lg:p-8">
              <ExplorerLoadingSkeleton />
            </main>
          )}
        </>
      ) : (
        <AppWorkspace
          catalog={catalog}
          activeTab={activeTab}
          onSelectTab={handleSelectTab}
          tabRetryKey={tabRetryKey}
          onRetryTab={() => setTabRetryKey((k) => k + 1)}
          onNotify={showNotification}
        />
      )}

      {/* Notification Toast */}
      {notification && (
        <div
          role="status"
          className="fixed bottom-6 right-6 z-50 flex items-center gap-2 px-4 py-3 rounded-lg bg-dark-surface-container-high border border-dark-primary/50 text-dark-on-surface font-medium text-xs shadow-2xl animate-fade-in"
        >
          <Check className="w-4 h-4 text-dark-primary shrink-0" />
          <span>{notification}</span>
        </div>
      )}
    </div>
  );
};

export const App: React.FC = () => (
  <AuthProvider>
    <AuthGate>
      <AppShell />
    </AuthGate>
  </AuthProvider>
);
