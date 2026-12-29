import React from 'react';
import type { Civilization, CardType, CardFilterOptions, SetDefinition } from '../../types/card';
import { getRegisteredCardCatalog } from '../../data/cardCatalogCore';
import { CivilizationIcon } from '../card/CivilizationIcon';
import { RaceFilterSelect } from './RaceFilterSelect';
import {
  Search,
  X,
  ChevronDown,
  Zap,
  Shield,
  RotateCcw,
  Sparkles,
  Users,
  BatteryCharging,
  Combine,
  Skull,
  Flame,
  Swords
} from 'lucide-react';

interface Props {
  filters: CardFilterOptions;
  onChange: (filters: CardFilterOptions) => void;
  onReset: () => void;
  totalMatches: number;
  sets?: SetDefinition[];
  allRaces?: string[];
}

const CIVILIZATIONS: Civilization[] = ['Light', 'Water', 'Darkness', 'Fire', 'Nature'];

const CIV_BTN_COLORS: Record<Civilization, { active: string; inactive: string }> = {
  Light: {
    active: 'bg-civ-light text-dark-surface-container-lowest font-bold border-amber-300 shadow-sm',
    inactive: 'border-dark-outline-variant/80 bg-dark-surface-container-lowest hover:border-civ-light/60 hover:bg-civ-light/15 text-dark-on-surface-variant'
  },
  Water: {
    active: 'bg-civ-water text-dark-surface-container-lowest font-bold border-sky-300 shadow-sm',
    inactive: 'border-dark-outline-variant/80 bg-dark-surface-container-lowest hover:border-civ-water/60 hover:bg-civ-water/15 text-dark-on-surface-variant'
  },
  Darkness: {
    active: 'bg-civ-darkness text-white font-bold border-violet-300 shadow-sm',
    inactive: 'border-dark-outline-variant/80 bg-dark-surface-container-lowest hover:border-civ-darkness/60 hover:bg-civ-darkness/15 text-dark-on-surface-variant'
  },
  Fire: {
    active: 'bg-civ-fire text-white font-bold border-orange-300 shadow-sm',
    inactive: 'border-dark-outline-variant/80 bg-dark-surface-container-lowest hover:border-civ-fire/60 hover:bg-civ-fire/15 text-dark-on-surface-variant'
  },
  Nature: {
    active: 'bg-civ-nature text-white font-bold border-emerald-300 shadow-sm',
    inactive: 'border-dark-outline-variant/80 bg-dark-surface-container-lowest hover:border-civ-nature/60 hover:bg-civ-nature/15 text-dark-on-surface-variant'
  }
};

export const FilterBar: React.FC<Props> = ({
  filters,
  onChange,
  onReset,
  totalMatches,
  sets,
  allRaces
}) => {
  const catalog = getRegisteredCardCatalog();
  const availableSets = sets ?? catalog?.sets ?? [];
  const availableRaces = allRaces ?? catalog?.allRaces ?? [];
  const toggleCiv = (civ: Civilization) => {
    const current = filters.civilizations || [];
    const next = current.includes(civ)
      ? current.filter(c => c !== civ)
      : [...current, civ];
    onChange({ ...filters, civilizations: next });
  };

  const setCardType = (type: CardType | 'All') => {
    onChange({
      ...filters,
      cardTypes: type === 'All' ? undefined : [type]
    });
  };

  const isKeywordActive = (kw: string) => (filters.keywords || []).includes(kw);

  const toggleKeyword = (kw: string) => {
    const current = filters.keywords || [];
    const next = current.includes(kw)
      ? current.filter(k => k !== kw)
      : [...current, kw];
    onChange({
      ...filters,
      keywords: next.length > 0 ? next : undefined
    });
  };

  const toggleLegacyKeyword = (key: keyof CardFilterOptions) => {
    onChange({
      ...filters,
      [key]: !filters[key]
    });
  };

  const isFiltered =
    Boolean(filters.searchQuery) ||
    Boolean(filters.set && filters.set !== 'all') ||
    Boolean(filters.race && filters.race !== 'all') ||
    Boolean(filters.civilizations && filters.civilizations.length > 0) ||
    Boolean(filters.cardTypes && filters.cardTypes.length > 0) ||
    Boolean(filters.keywords && filters.keywords.length > 0) ||
    Boolean(filters.isShieldTrigger) ||
    Boolean(filters.isBlocker) ||
    Boolean(filters.isSlayer) ||
    Boolean(filters.isDoubleBreaker) ||
    Boolean(filters.isPowerAttacker);

  return (
    <div className="relative z-30 bg-dark-surface-container-low border border-dark-outline-variant rounded-2xl p-4 shadow-xl space-y-3.5">
      {/* Row 1: Search & Toolbar Controls */}
      <div className="flex flex-col 2xl:flex-row gap-3 items-stretch 2xl:items-center justify-between">
        {/* Search Input */}
        <div className="relative flex-1 min-w-0 2xl:max-w-lg">
          <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-dark-on-surface-variant" />
          <input
            type="text"
            value={filters.searchQuery || ''}
            onChange={e => onChange({ ...filters, searchQuery: e.target.value })}
            placeholder="Search by name, race, or rules text..."
            className="w-full pl-9 pr-8 py-2 rounded-xl bg-dark-surface-container-lowest border border-dark-outline-variant text-sm font-body text-dark-on-surface placeholder:text-dark-outline focus:border-dark-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-dark-primary/70 transition-all"
          />
          {filters.searchQuery && (
            <button
              onClick={() => onChange({ ...filters, searchQuery: '' })}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 p-0.5 rounded-full hover:bg-dark-surface-container-high text-dark-on-surface-variant hover:text-dark-on-surface transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-dark-primary/70"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>

        {/* Dropdowns, Count Badge, & Reset Button */}
        <div className="flex flex-wrap items-center gap-2 min-w-0 relative z-40">
          {/* Integrated Count & Reset Badge */}
          <div className="flex items-center gap-1.5 h-9 px-3 rounded-xl bg-dark-surface-container-lowest border border-dark-outline-variant/80 font-arena-mono tabular-nums text-xs text-dark-on-surface-variant shrink-0">
            <span className="text-dark-secondary font-bold">{totalMatches}</span>
            <span className="text-dark-outline font-body">cards</span>
            {isFiltered && (
              <>
                <span className="text-dark-outline-variant">|</span>
                <button
                  type="button"
                  onClick={onReset}
                  className="flex items-center gap-1 text-dark-primary hover:text-dark-on-primary-container transition-colors font-body font-semibold cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-dark-primary/70 rounded"
                  title="Reset all filters"
                >
                  <RotateCcw className="w-3 h-3" /> Reset
                </button>
              </>
            )}
          </div>

          {/* Set / Expansion Selector */}
          <div className="relative flex w-full sm:w-auto max-w-full min-w-0 items-center">
            <select
              value={filters.set || 'all'}
              onChange={e => onChange({ ...filters, set: e.target.value === 'all' ? undefined : e.target.value })}
              className={`w-full sm:w-auto max-w-full truncate h-9 pl-3 pr-8 text-xs font-body bg-dark-surface-container-lowest border rounded-xl text-dark-on-surface focus:border-dark-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-dark-primary/70 cursor-pointer hover:border-dark-outline/60 transition-colors appearance-none font-medium ${
                filters.set && filters.set !== 'all' ? 'border-dark-primary/65 text-dark-primary font-semibold' : 'border-dark-outline-variant'
              }`}
            >
              <option value="all">All Sets (900)</option>
              {availableSets.map(s => (
                <option key={s.id} value={s.code}>
                  {s.code}: {s.name} ({s.cardCount})
                </option>
              ))}
            </select>
            <ChevronDown className="absolute right-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-dark-on-surface-variant pointer-events-none" />
          </div>

          {/* Searchable Race Filter Dropdown with Text Input */}
          <RaceFilterSelect
            value={filters.race}
            races={availableRaces}
            onChange={race => onChange({ ...filters, race })}
          />

          {/* Sort Dropdown */}
          <div className="relative flex w-full sm:w-auto max-w-full min-w-0 items-center">
            <select
              value={filters.sortBy || 'id-asc'}
              onChange={e => onChange({ ...filters, sortBy: e.target.value as any })}
              className={`w-full sm:w-auto max-w-full truncate h-9 pl-3 pr-8 text-xs font-body bg-dark-surface-container-lowest border rounded-xl text-dark-on-surface focus:border-dark-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-dark-primary/70 cursor-pointer hover:border-dark-outline/60 transition-colors appearance-none font-medium ${
                filters.sortBy && filters.sortBy !== 'id-asc' ? 'border-dark-primary/65 text-dark-primary font-semibold' : 'border-dark-outline-variant'
              }`}
            >
              <option value="id-asc">Sort: ID (#1 to #110)</option>
              <option value="cost-asc">Sort: Cost (Low to High)</option>
              <option value="cost-desc">Sort: Cost (High to Low)</option>
              <option value="power-desc">Sort: Power (High to Low)</option>
              <option value="name-asc">Sort: Name (A to Z)</option>
            </select>
            <ChevronDown className="absolute right-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-dark-on-surface-variant pointer-events-none" />
          </div>
        </div>
      </div>

      {/* Row 2: Civilizations, Card Types, and Mechanics */}
      <div className="flex flex-wrap items-center gap-2.5 pt-3 border-t border-dark-outline-variant/70">
        {/* Civilizations */}
        <div className="flex items-center gap-1.5">
          {CIVILIZATIONS.map(civ => {
            const isActive = (filters.civilizations || []).includes(civ);
            const style = CIV_BTN_COLORS[civ];
            return (
              <button
                key={civ}
                onClick={() => toggleCiv(civ)}
                className={`flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-xs font-body font-medium transition-all cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-dark-primary/70 ${
                  isActive ? style.active : style.inactive
                }`}
                title={`Filter by ${civ}`}
              >
                <CivilizationIcon civilization={civ} className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">{civ}</span>
              </button>
            );
          })}
        </div>

        {/* Separator */}
        <div className="hidden sm:block h-5 w-px bg-dark-outline-variant/70" />

        {/* Card Types Toggle */}
        <div className="flex items-center gap-0.5 bg-dark-surface-container-lowest p-0.5 rounded-lg border border-dark-outline-variant/80">
          {(['All', 'Creature', 'Spell'] as const).map(type => {
            const current = (filters.cardTypes || [])[0];
            const isActive = (type === 'All' && !current) || current === type;
            return (
              <button
                key={type}
                onClick={() => setCardType(type)}
                className={`px-2.5 py-1 rounded-md text-xs font-body font-semibold transition-all cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-dark-primary/70 ${
                  isActive
                    ? 'bg-dark-primary text-dark-on-primary shadow-sm'
                    : 'text-dark-on-surface-variant hover:text-dark-on-surface'
                }`}
              >
                {type === 'All' ? 'All' : `${type}s`}
              </button>
            );
          })}
        </div>

        {/* Separator */}
        <div className="hidden md:block h-5 w-px bg-dark-outline-variant/70" />

        {/* Keywords & Mechanics */}
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => toggleKeyword('evolution')}
            className={`flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] border font-body font-medium transition-all cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-dark-primary/70 ${
              isKeywordActive('evolution')
                ? 'bg-dark-secondary-container/25 border-dark-secondary text-dark-secondary font-bold shadow-sm'
                : 'bg-dark-surface-container-lowest border-dark-outline-variant/80 text-dark-on-surface-variant hover:text-dark-on-surface hover:border-dark-outline/60'
            }`}
          >
            <Sparkles className="w-3 h-3 text-dark-secondary" /> Evolution
          </button>

          <button
            type="button"
            onClick={() => toggleKeyword('survivor')}
            className={`flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] border font-body font-medium transition-all cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-dark-primary/70 ${
              isKeywordActive('survivor')
                ? 'bg-civ-nature/20 border-civ-nature text-emerald-300 font-bold shadow-sm'
                : 'bg-dark-surface-container-lowest border-dark-outline-variant/80 text-dark-on-surface-variant hover:text-dark-on-surface hover:border-dark-outline/60'
            }`}
          >
            <Users className="w-3 h-3 text-emerald-300" /> Survivor
          </button>

          <button
            type="button"
            onClick={() => toggleKeyword('charger')}
            className={`flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] border font-body font-medium transition-all cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-dark-primary/70 ${
              isKeywordActive('charger')
                ? 'bg-dark-primary-container/30 border-dark-primary text-dark-primary font-bold shadow-sm'
                : 'bg-dark-surface-container-lowest border-dark-outline-variant/80 text-dark-on-surface-variant hover:text-dark-on-surface hover:border-dark-outline/60'
            }`}
          >
            <BatteryCharging className="w-3 h-3 text-dark-primary" /> Charger
          </button>

          <button
            type="button"
            onClick={() => toggleKeyword('multi-civ')}
            className={`flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] border font-body font-medium transition-all cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-dark-primary/70 ${
              isKeywordActive('multi-civ')
                ? 'bg-gradient-to-r from-civ-light/20 to-civ-water/20 border-dark-secondary text-dark-on-surface font-bold shadow-sm'
                : 'bg-dark-surface-container-lowest border-dark-outline-variant/80 text-dark-on-surface-variant hover:text-dark-on-surface hover:border-dark-outline/60'
            }`}
          >
            <Combine className="w-3 h-3 text-dark-secondary" /> Multi-Civ
          </button>

          <button
            type="button"
            onClick={() => toggleLegacyKeyword('isShieldTrigger')}
            className={`flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] border font-body font-medium transition-all cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-dark-primary/70 ${
              filters.isShieldTrigger
                ? 'bg-civ-light/20 border-civ-light text-amber-300 font-bold shadow-sm'
                : 'bg-dark-surface-container-lowest border-dark-outline-variant/80 text-dark-on-surface-variant hover:text-dark-on-surface hover:border-dark-outline/60'
            }`}
          >
            <Zap className="w-3 h-3 text-amber-300" /> Trigger
          </button>

          <button
            type="button"
            onClick={() => toggleLegacyKeyword('isBlocker')}
            className={`flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] border font-body font-medium transition-all cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-dark-primary/70 ${
              filters.isBlocker
                ? 'bg-civ-water/20 border-civ-water text-sky-300 font-bold shadow-sm'
                : 'bg-dark-surface-container-lowest border-dark-outline-variant/80 text-dark-on-surface-variant hover:text-dark-on-surface hover:border-dark-outline/60'
            }`}
          >
            <Shield className="w-3 h-3 text-sky-300" /> Blocker
          </button>

          <button
            type="button"
            onClick={() => toggleLegacyKeyword('isSlayer')}
            className={`flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] border font-body font-medium transition-all cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-dark-primary/70 ${
              filters.isSlayer
                ? 'bg-civ-darkness/20 border-civ-darkness text-violet-300 font-bold shadow-sm'
                : 'bg-dark-surface-container-lowest border-dark-outline-variant/80 text-dark-on-surface-variant hover:text-dark-on-surface hover:border-dark-outline/60'
            }`}
          >
            <Skull className="w-3 h-3 text-violet-300" /> Slayer
          </button>

          <button
            type="button"
            onClick={() => toggleLegacyKeyword('isDoubleBreaker')}
            className={`flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] border font-body font-medium transition-all cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-dark-primary/70 ${
              filters.isDoubleBreaker
                ? 'bg-civ-fire/20 border-civ-fire text-orange-300 font-bold shadow-sm'
                : 'bg-dark-surface-container-lowest border-dark-outline-variant/80 text-dark-on-surface-variant hover:text-dark-on-surface hover:border-dark-outline/60'
            }`}
          >
            <Swords className="w-3 h-3 text-orange-300" /> 2x Breaker
          </button>

          <button
            type="button"
            onClick={() => toggleLegacyKeyword('isPowerAttacker')}
            className={`flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] border font-body font-medium transition-all cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-dark-primary/70 ${
              filters.isPowerAttacker
                ? 'bg-dark-tertiary-container/30 border-dark-tertiary text-dark-tertiary font-bold shadow-sm'
                : 'bg-dark-surface-container-lowest border-dark-outline-variant/80 text-dark-on-surface-variant hover:text-dark-on-surface hover:border-dark-outline/60'
            }`}
          >
            <Flame className="w-3 h-3 text-dark-tertiary" /> Power Attacker
          </button>
        </div>
      </div>
    </div>
  );
};
