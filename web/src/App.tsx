import React, { useState, useEffect, useCallback, useRef, Suspense } from 'react';
import { Swords, Check, ExternalLink, Layers, AlertTriangle, RotateCcw, User, Sparkles, Menu, X } from 'lucide-react';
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
    <div className="hidden lg:block w-full lg:w-[380px] xl:w-[420px] shrink-0 h-[65vh] lg:h-[calc(100vh-5rem)] rounded-xl bg-dark-surface-container-low border border-dark-outline-variant/60" />
  </div>
);

const DuelLoadingSkeleton: React.FC = () => (
  <div
    data-testid="duel-loading-skeleton"
    className="h-[100dvh] w-full overflow-hidden bg-dark-background flex flex-col justify-between safe-p-modal sm:p-6"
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
            : 'flex-1 max-w-[1700px] w-full mx-auto pt-3 sm:pt-4 pb-[calc(5.25rem+env(safe-area-inset-bottom,0px))] md:py-6 lg:py-8 pl-[max(0.75rem,env(safe-area-inset-left,0px))] pr-[max(0.75rem,env(safe-area-inset-right,0px))] md:pl-[max(1.5rem,env(safe-area-inset-left,0px))] md:pr-[max(1.5rem,env(safe-area-inset-right,0px))] lg:pl-8 lg:pr-8'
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
                  onPlayDuel={() => onSelectTab('duel')}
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

      {activeTab !== 'duel' && (
        <MobileBottomNav
          activeTab={activeTab}
          onSelectTab={onSelectTab}
          isStandard={isStandard}
        />
      )}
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
        className="flex items-center justify-center gap-2 min-h-[40px] min-w-[40px] md:min-h-0 md:min-w-0 p-1 md:pl-1 md:pr-2.5 md:py-1 rounded-lg bg-dark-surface-container hover:bg-dark-surface-container-high border border-dark-outline-variant/60 hover:border-dark-outline/60 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-dark-primary/70"
      >
        <AvatarBadge avatarId={user.avatarId} size="sm" />
        <span className="hidden md:block font-display font-semibold text-xs text-dark-on-surface max-w-[84px] lg:max-w-[120px] truncate">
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
      aria-label="Sign in"
      className="flex items-center justify-center gap-1.5 min-h-[40px] min-w-[40px] md:min-h-0 md:min-w-0 px-2.5 py-1.5 md:py-1 rounded-lg border border-dark-primary/45 text-dark-primary hover:bg-dark-primary-container/30 font-display font-semibold text-xs transition-colors whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-dark-primary/70"
    >
      <User className="w-4 h-4 md:w-3.5 md:h-3.5 shrink-0" />
      <span className="hidden md:inline">Sign in</span>
    </button>
  );
};

interface MobileBottomNavProps {
  activeTab: ActiveTab;
  onSelectTab: (tab: ActiveTab) => void;
  isStandard: boolean;
}

const MobileBottomNav: React.FC<MobileBottomNavProps> = ({
  activeTab,
  onSelectTab,
  isStandard
}) => {
  const navItems: { id: ActiveTab; label: string; icon: React.ReactNode; pulse?: boolean }[] = [
    { id: 'explorer', label: 'Explorer', icon: <Layers className="w-5 h-5 shrink-0" /> },
    { id: 'duel', label: 'Play', icon: <Swords className="w-5 h-5 shrink-0" />, pulse: true },
    ...(!isStandard
      ? [{ id: 'store' as ActiveTab, label: 'Store', icon: <Sparkles className="w-5 h-5 shrink-0" /> }]
      : []),
    { id: 'profile', label: 'Profile', icon: <User className="w-5 h-5 shrink-0" /> }
  ];

  return (
    <nav
      aria-label="Mobile navigation"
      className="md:hidden fixed bottom-0 inset-x-0 z-30 bg-dark-surface-container-lowest/95 backdrop-blur-md border-t border-dark-outline-variant/70 pb-[env(safe-area-inset-bottom,0px)] pl-[env(safe-area-inset-left,0px)] pr-[env(safe-area-inset-right,0px)]"
    >
      <div className={`grid ${isStandard ? 'grid-cols-3' : 'grid-cols-4'}`}>
        {navItems.map((item) => {
          const isActive = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onSelectTab(item.id)}
              aria-current={isActive ? 'page' : undefined}
              className={`relative flex flex-col items-center justify-center gap-0.5 min-h-[56px] px-1 py-1.5 font-display text-[11px] font-semibold transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-dark-primary/70 ${
                isActive
                  ? 'text-dark-primary bg-dark-primary-container/15'
                  : 'text-dark-on-surface-variant hover:text-dark-on-surface'
              }`}
            >
              {isActive && (
                <span
                  aria-hidden="true"
                  className="absolute top-0 inset-x-4 h-0.5 rounded-full bg-dark-primary"
                />
              )}
              <span className="relative">
                {item.icon}
                {item.pulse && (
                  <span
                    aria-hidden="true"
                    className="absolute -top-0.5 -right-1 flex h-2 w-2"
                  >
                    <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-dark-secondary opacity-70" />
                    <span className="relative inline-flex rounded-full h-2 w-2 bg-dark-secondary" />
                  </span>
                )}
              </span>
              <span className="truncate max-w-full leading-tight">{item.label}</span>
            </button>
          );
        })}
      </div>
    </nav>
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
}) => {
  const [menuOpen, setMenuOpen] = useState(false);
  const menuContainerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!menuOpen) return;
    const onPointerDown = (e: MouseEvent | TouchEvent) => {
      if (menuContainerRef.current && !menuContainerRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('touchstart', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('touchstart', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [menuOpen]);

  const handleMenuSelect = (tab: ActiveTab) => {
    setMenuOpen(false);
    onSelectTab(tab);
  };

  return (
    <header
      ref={menuContainerRef}
      className="sticky top-0 z-30 bg-dark-surface-container-lowest/90 backdrop-blur-md border-b border-dark-outline-variant/60 pt-[env(safe-area-inset-top,0px)] pl-[max(0.75rem,env(safe-area-inset-left,0px))] pr-[max(0.75rem,env(safe-area-inset-right,0px))] md:pl-[max(1rem,env(safe-area-inset-left,0px))] md:pr-[max(1rem,env(safe-area-inset-right,0px))] lg:px-8 py-1.5 md:py-2"
    >
      <div className="max-w-[1700px] mx-auto flex items-center justify-between gap-2 h-full min-w-0">
        {/* Logo & Branding */}
        <div className="flex items-center gap-2 sm:gap-2.5 shrink-0 min-w-0">
          <div className="flex items-center justify-center w-8 h-8 sm:w-9 sm:h-9 rounded-lg bg-dark-primary-container border border-dark-primary/40 text-dark-on-primary-container shadow-sm shrink-0">
            <Swords className="w-[18px] h-[18px]" />
          </div>
          <div className="flex flex-col leading-none min-w-0">
            <h1 className="font-display font-bold whitespace-nowrap text-sm sm:text-base tracking-tight text-dark-on-surface">
              DUEL MASTERS
            </h1>
            <span className="hidden lg:block font-arena-mono text-[9px] uppercase tracking-[0.14em] text-dark-secondary/90 mt-0.5">
              Kaijudo Arena
            </span>
          </div>
        </div>

        {/* Top Navigation Tabs (md+) */}
        <nav
          aria-label="Primary navigation"
          className="hidden md:flex items-center gap-1 p-1 bg-dark-surface-container-low border border-dark-outline-variant/60 rounded-xl shrink-0"
        >
          <button
            type="button"
            onClick={() => onSelectTab('explorer')}
            aria-current={activeTab === 'explorer' ? 'page' : undefined}
            className={`flex items-center gap-1.5 px-2.5 lg:px-3.5 py-1.5 rounded-lg font-display font-semibold text-[11px] sm:text-xs whitespace-nowrap transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-dark-primary/70 ${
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
            className={`flex items-center gap-1.5 px-2.5 lg:px-3.5 py-1.5 rounded-lg font-display font-semibold text-[11px] sm:text-xs whitespace-nowrap transition-colors relative focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-dark-primary/70 ${
              activeTab === 'duel'
                ? 'bg-dark-primary text-dark-on-primary shadow-sm'
                : 'text-dark-on-surface-variant hover:text-dark-on-surface hover:bg-dark-surface-container-high'
            }`}
          >
            <Swords className="w-3.5 h-3.5 shrink-0" />
            <span className="hidden lg:inline">Duel Battle Arena</span>
            <span className="lg:hidden">Arena</span>
            <span className="flex h-2 w-2 relative shrink-0" aria-hidden="true">
              <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-dark-secondary opacity-70" />
              <span className="relative inline-flex rounded-full h-2 w-2 bg-dark-secondary" />
            </span>
          </button>

          <button
            type="button"
            onClick={() => onSelectTab('profile')}
            aria-current={activeTab === 'profile' ? 'page' : undefined}
            className={`flex items-center gap-1.5 px-2.5 lg:px-3.5 py-1.5 rounded-lg font-display font-semibold text-[11px] sm:text-xs whitespace-nowrap transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-dark-primary/70 ${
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
              className={`flex items-center gap-1.5 px-2.5 lg:px-3.5 py-1.5 rounded-lg font-display font-semibold text-[11px] sm:text-xs whitespace-nowrap transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-dark-primary/70 ${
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

        {/* Quick Stats Pill & Account */}
        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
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
            aria-label="GitHub Repository"
            className="hidden md:flex items-center gap-1 text-xs px-2.5 py-1.5 sm:px-3 rounded-lg bg-dark-surface-container hover:bg-dark-surface-container-high border border-dark-outline-variant/60 text-dark-on-surface-variant hover:text-dark-on-surface transition-colors whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-dark-primary/70"
          >
            <span className="hidden lg:inline">GitHub</span>
            <ExternalLink className="w-3 h-3 text-dark-outline shrink-0" />
          </a>

          <HeaderAccount onSelectTab={onSelectTab} />

          <button
            type="button"
            onClick={() => setMenuOpen((prev) => !prev)}
            aria-expanded={menuOpen}
            aria-controls="mobile-header-menu"
            aria-label={menuOpen ? 'Close menu' : 'Open menu'}
            className="md:hidden flex items-center justify-center min-h-[40px] min-w-[40px] rounded-lg bg-dark-surface-container hover:bg-dark-surface-container-high border border-dark-outline-variant/60 text-dark-on-surface-variant hover:text-dark-on-surface transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-dark-primary/70"
          >
            {menuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
          </button>
        </div>
      </div>

      {/* Compact Mobile Drawer Menu (< md) */}
      {menuOpen && (
        <div
          id="mobile-header-menu"
          className="md:hidden absolute inset-x-0 top-full bg-dark-surface-container-low border-b border-dark-outline-variant shadow-2xl px-3 py-3 space-y-2 z-40 pl-[max(0.75rem,env(safe-area-inset-left,0px))] pr-[max(0.75rem,env(safe-area-inset-right,0px))] animate-fade-in"
        >
          {deckName !== undefined && totalCards !== undefined && (
            <button
              type="button"
              onClick={() => handleMenuSelect('explorer')}
              className="w-full flex items-center justify-between gap-2 px-3 py-2.5 min-h-[44px] rounded-xl bg-dark-surface-container-lowest border border-dark-outline-variant/70 text-left cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-dark-primary/70"
            >
              <div className="min-w-0">
                <span className="block font-arena-mono text-[10px] uppercase tracking-wider text-dark-outline">
                  Active Deck
                </span>
                <span className="block font-display font-semibold text-xs text-dark-secondary truncate">
                  {deckName}
                </span>
              </div>
              <span className="font-arena-mono text-xs px-2 py-1 rounded-lg bg-dark-surface-container-high text-dark-on-surface tabular-nums shrink-0">
                {totalCards >= 40 ? `${totalCards} Cards` : `${totalCards}/40`}
              </span>
            </button>
          )}

          <div className="grid grid-cols-1 gap-1">
            <button
              type="button"
              onClick={() => handleMenuSelect('explorer')}
              className={`flex items-center gap-2.5 px-3 min-h-[44px] rounded-xl font-display font-semibold text-sm text-left cursor-pointer transition-colors ${
                activeTab === 'explorer'
                  ? 'bg-dark-primary text-dark-on-primary'
                  : 'text-dark-on-surface hover:bg-dark-surface-container-high'
              }`}
            >
              <Layers className="w-4 h-4 shrink-0" />
              Card Explorer &amp; Deck Builder
            </button>
            <button
              type="button"
              onClick={() => handleMenuSelect('duel')}
              className={`flex items-center gap-2.5 px-3 min-h-[44px] rounded-xl font-display font-semibold text-sm text-left cursor-pointer transition-colors ${
                activeTab === 'duel'
                  ? 'bg-dark-primary text-dark-on-primary'
                  : 'text-dark-on-surface hover:bg-dark-surface-container-high'
              }`}
            >
              <Swords className="w-4 h-4 shrink-0" />
              Duel Battle Arena (AI &amp; PvP)
            </button>
            {!isStandard && (
              <button
                type="button"
                onClick={() => handleMenuSelect('store')}
                className={`flex items-center gap-2.5 px-3 min-h-[44px] rounded-xl font-display font-semibold text-sm text-left cursor-pointer transition-colors ${
                  activeTab === 'store'
                    ? 'bg-dark-primary text-dark-on-primary'
                    : 'text-dark-on-surface hover:bg-dark-surface-container-high'
                }`}
              >
                <Sparkles className="w-4 h-4 shrink-0" />
                Store &amp; Gacha Packs
              </button>
            )}
            <button
              type="button"
              onClick={() => handleMenuSelect('profile')}
              className={`flex items-center gap-2.5 px-3 min-h-[44px] rounded-xl font-display font-semibold text-sm text-left cursor-pointer transition-colors ${
                activeTab === 'profile'
                  ? 'bg-dark-primary text-dark-on-primary'
                  : 'text-dark-on-surface hover:bg-dark-surface-container-high'
              }`}
            >
              <User className="w-4 h-4 shrink-0" />
              Player Profile &amp; Match History
            </button>
          </div>

          <a
            href="https://github.com/dalalanirban/duel_masters"
            target="_blank"
            rel="noreferrer"
            onClick={() => setMenuOpen(false)}
            className="flex items-center justify-between px-3 min-h-[44px] rounded-xl bg-dark-surface-container hover:bg-dark-surface-container-high border border-dark-outline-variant/60 text-xs font-body text-dark-on-surface-variant hover:text-dark-on-surface transition-colors"
          >
            <span>GitHub Repository</span>
            <ExternalLink className="w-3.5 h-3.5 text-dark-outline shrink-0" />
          </a>
        </div>
      )}
    </header>
  );
};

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
            <main className="flex-1 max-w-[1700px] w-full mx-auto pt-3 sm:pt-4 pb-[calc(5.25rem+env(safe-area-inset-bottom,0px))] md:py-6 lg:py-8 pl-[max(0.75rem,env(safe-area-inset-left,0px))] pr-[max(0.75rem,env(safe-area-inset-right,0px))] md:pl-[max(1.5rem,env(safe-area-inset-left,0px))] md:pr-[max(1.5rem,env(safe-area-inset-right,0px))] lg:pl-8 lg:pr-8">
              <ExplorerLoadingSkeleton />
            </main>
          )}
          {activeTab !== 'duel' && (
            <MobileBottomNav
              activeTab={activeTab}
              onSelectTab={handleSelectTab}
              isStandard={true}
            />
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
          className="fixed top-[calc(3.75rem+env(safe-area-inset-top,0px))] left-4 right-4 md:top-auto md:left-auto md:bottom-6 md:right-6 z-50 flex items-center gap-2 px-4 py-3 rounded-lg bg-dark-surface-container-high border border-dark-primary/50 text-dark-on-surface font-medium text-xs shadow-2xl animate-fade-in"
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
