import React, { useState, useRef, useEffect, useMemo } from 'react';
import { Search, ChevronDown, Check, X } from 'lucide-react';

interface Props {
  value?: string;
  races: string[];
  onChange: (race: string | undefined) => void;
}

export const RaceFilterSelect: React.FC<Props> = ({
  value,
  races,
  onChange
}) => {
  const [isOpen, setIsOpen] = useState(false);
  const [alignRight, setAlignRight] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const containerRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const selectedRace = value && value !== 'all' ? value : undefined;

  // Filter races based on search query
  const filteredRaces = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return races;
    return races.filter(r => r.toLowerCase().includes(q));
  }, [races, searchQuery]);

  // Measure viewport clearance so popover never clips past right edge
  useEffect(() => {
    if (!isOpen || !containerRef.current || typeof window === 'undefined') return;
    const rect = containerRef.current.getBoundingClientRect();
    setAlignRight(rect.left + 256 > window.innerWidth - 16);
  }, [isOpen]);

  // Click outside to close
  useEffect(() => {
    const handleClickOutside = (event: MouseEvent | TouchEvent) => {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setIsOpen(false);
        setSearchQuery('');
      }
    };

    if (isOpen) {
      document.addEventListener('mousedown', handleClickOutside);
      document.addEventListener('touchstart', handleClickOutside);
      // Auto-focus only on fine-pointer devices so touch keyboards do not obscure options
      if (typeof window !== 'undefined' && window.matchMedia('(pointer: fine)').matches) {
        setTimeout(() => inputRef.current?.focus(), 50);
      }
    }

    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('touchstart', handleClickOutside);
    };
  }, [isOpen]);

  // Handle escape key
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && isOpen) {
        setIsOpen(false);
        setSearchQuery('');
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen]);

  const handleSelect = (race: string | undefined) => {
    onChange(race);
    setIsOpen(false);
    setSearchQuery('');
  };

  const handleClear = (e: React.MouseEvent) => {
    e.stopPropagation();
    onChange(undefined);
  };

  return (
    <div ref={containerRef} className={`relative w-full sm:w-auto sm:inline-block text-left ${isOpen ? 'z-50' : 'z-20'}`}>
      {/* Trigger Wrapper - sibling clear button avoids nested interactive elements */}
      <div className="relative flex w-full sm:w-auto items-center">
        <button
          type="button"
          onClick={() => setIsOpen(!isOpen)}
          className={`w-full sm:w-auto min-h-[44px] lg:min-h-0 lg:h-9 pl-3 ${selectedRace ? 'pr-14 lg:pr-12' : 'pr-9 lg:pr-8'} text-sm lg:text-xs font-body bg-dark-surface-container-lowest border rounded-xl text-dark-on-surface hover:border-dark-outline/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-dark-primary/70 transition-colors relative flex items-center justify-between cursor-pointer font-medium sm:min-w-[150px] sm:max-w-[210px] ${
            selectedRace
              ? 'border-dark-primary/65 text-dark-primary font-semibold'
              : isOpen
                ? 'border-dark-primary ring-1 ring-dark-primary/40'
                : 'border-dark-outline-variant'
          }`}
          title={selectedRace ? `Filter: ${selectedRace}` : 'Filter cards by race'}
          aria-haspopup="listbox"
          aria-expanded={isOpen}
        >
          <span className="truncate pr-0.5">
            {selectedRace ? selectedRace : `All Races (${races.length})`}
          </span>
        </button>

        <div className="absolute right-2.5 top-1/2 -translate-y-1/2 flex items-center gap-1 pointer-events-none">
          {selectedRace && (
            <button
              type="button"
              onClick={handleClear}
              aria-label="Clear race filter"
              className="pointer-events-auto flex items-center justify-center min-w-[30px] min-h-[30px] lg:min-w-0 lg:min-h-0 p-1 lg:p-0.5 rounded-full hover:bg-dark-surface-container-high text-dark-on-surface-variant hover:text-dark-primary transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-dark-primary/70"
              title="Clear race filter"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
          <ChevronDown
            className={`w-3.5 h-3.5 text-dark-on-surface-variant transition-transform duration-200 ${
              isOpen ? 'rotate-180 text-dark-primary' : ''
            }`}
          />
        </div>
      </div>

      {/* Searchable Dropdown Popover */}
      {isOpen && (
        <div
          className={`absolute ${alignRight ? 'right-0' : 'left-0'} top-full mt-1.5 w-full sm:w-64 max-w-[calc(100vw-2rem)] bg-dark-surface-container border border-dark-outline-variant rounded-xl shadow-2xl z-50 overflow-hidden ring-1 ring-dark-primary/20 animate-fade-in`}
        >
          {/* Search Input Box */}
          <div className="p-2 border-b border-dark-outline-variant/70 bg-dark-surface-container-low">
            <div className="relative">
              <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-dark-on-surface-variant" />
              <input
                ref={inputRef}
                type="text"
                value={searchQuery}
                onChange={e => setSearchQuery(e.target.value)}
                placeholder="Search 60+ races..."
                className="w-full min-h-[40px] lg:min-h-0 pl-8 pr-8 py-2 lg:py-1.5 rounded-lg bg-dark-surface-container-lowest border border-dark-outline-variant text-base lg:text-xs font-body text-dark-on-surface placeholder:text-dark-outline focus:border-dark-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-dark-primary/70 transition-colors"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  aria-label="Clear race search"
                  className="absolute right-1.5 top-1/2 -translate-y-1/2 flex items-center justify-center min-w-[30px] min-h-[30px] lg:min-w-0 lg:min-h-0 p-1 lg:p-0.5 rounded hover:bg-dark-surface-container-high text-dark-on-surface-variant hover:text-dark-on-surface cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-dark-primary/70"
                >
                  <X className="w-3.5 h-3.5 lg:w-3 lg:h-3" />
                </button>
              )}
            </div>
          </div>

          {/* Races Options List */}
          <div
            role="listbox"
            className="max-h-60 overflow-y-auto touch-scroll-y p-1.5 space-y-0.5 custom-scrollbar"
          >
            {/* "All Races" option */}
            {(!searchQuery || 'all races'.includes(searchQuery.toLowerCase())) && (
              <button
                type="button"
                onClick={() => handleSelect(undefined)}
                className={`w-full min-h-[40px] lg:min-h-0 px-2.5 py-2 lg:py-1.5 rounded-lg text-sm lg:text-xs font-body flex items-center justify-between transition-colors text-left cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-dark-primary/70 ${
                  !selectedRace
                    ? 'bg-dark-primary-container/30 text-dark-on-primary-container font-bold border border-dark-primary/45'
                    : 'text-dark-on-surface-variant hover:bg-dark-surface-container-high hover:text-dark-on-surface'
                }`}
              >
                <span>All Races (<span className="font-arena-mono tabular-nums">{races.length}</span>)</span>
                {!selectedRace && <Check className="w-3.5 h-3.5 text-dark-primary" />}
              </button>
            )}

            {/* Filtered Races */}
            {filteredRaces.length > 0 ? (
              filteredRaces.map(race => {
                const isSelected = selectedRace?.toLowerCase() === race.toLowerCase();
                return (
                  <button
                    key={race}
                    type="button"
                    onClick={() => handleSelect(race)}
                    className={`w-full min-h-[40px] lg:min-h-0 px-2.5 py-2 lg:py-1.5 rounded-lg text-sm lg:text-xs font-body flex items-center justify-between transition-colors text-left cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-dark-primary/70 ${
                      isSelected
                        ? 'bg-dark-primary-container/30 text-dark-on-primary-container font-bold border border-dark-primary/45'
                        : 'text-dark-on-surface-variant hover:bg-dark-surface-container-high hover:text-dark-on-surface'
                    }`}
                  >
                    <span className="truncate">{race}</span>
                    {isSelected && <Check className="w-3.5 h-3.5 text-dark-primary shrink-0 ml-1" />}
                  </button>
                );
              })
            ) : (
              <div className="py-4 text-center text-xs font-body text-dark-outline">
                No races matching "<span className="text-dark-on-surface-variant">{searchQuery}</span>"
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
