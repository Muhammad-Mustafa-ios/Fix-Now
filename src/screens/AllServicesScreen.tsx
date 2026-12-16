import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowUpDown,
  Bell,
  ChevronRight,
  Clock,
  Droplets,
  Hammer,
  Search,
  Snowflake,
  Wrench,
  X,
  Zap,
} from 'lucide-react';
import { CategoryIllustration } from '../components/CategoryIllustration';
import {
  CustomerTab,
  ServiceCategory,
  ServiceCategoryId,
  ServiceProblem,
} from '../types/fixnow';

export type ServiceSortOption = 'recommended' | 'name_asc' | 'name_desc' | 'duration_asc';

interface AllServicesScreenProps {
  categories: ServiceCategory[];
  searchQuery: string;
  onSearchChange: (value: string) => void;
  categoryFilter: 'all' | ServiceCategoryId;
  onCategoryFilterChange: (cat: 'all' | ServiceCategoryId) => void;
  unreadCount: number;
  activeTab: CustomerTab;
  onNavigateTab: (tab: CustomerTab) => void;
  onBack: () => void;
  onSelectService: (serviceId: string) => void;
}

const CATEGORY_DISPLAY_NAMES: Record<ServiceCategoryId, string> = {
  electrical: 'Electrical Work',
  plumbing: 'Plumbing',
  appliance: 'Home Appliances',
  carpentry: 'Carpentry',
};

const CATEGORY_ICONS: Record<
  ServiceCategoryId,
  React.ComponentType<{ className?: string }>
> = {
  electrical: Zap,
  plumbing: Droplets,
  carpentry: Hammer,
  appliance: Snowflake,
};

function parseMinDurationMinutes(duration: string): number {
  const match = duration.match(/\d+/);
  return match ? Number(match[0]) : 999;
}

export const AllServicesScreen: React.FC<AllServicesScreenProps> = ({
  categories,
  searchQuery,
  onSearchChange,
  categoryFilter,
  onCategoryFilterChange,
  unreadCount,
  activeTab,
  onNavigateTab,
  onBack,
  onSelectService,
}) => {
  const [sortBy, setSortBy] = useState<ServiceSortOption>('recommended');
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const chipRefs = useRef<Record<string, HTMLButtonElement | null>>({});

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setIsLoading(false);
    }, 120);
    return () => window.clearTimeout(timer);
  }, []);

  useEffect(() => {
    const activeChip = chipRefs.current[categoryFilter];
    if (activeChip) {
      activeChip.scrollIntoView({
        behavior: 'smooth',
        block: 'nearest',
        inline: 'nearest',
      });
    }
  }, [categoryFilter]);

  const allServices = useMemo<ServiceProblem[]>(
    () => categories.flatMap((category) => category.problems),
    [categories]
  );

  const filteredAndSortedServices = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();

    const filtered = allServices.filter((service) => {
      const matchesCat = categoryFilter === 'all' || service.categoryId === categoryFilter;
      if (!matchesCat) return false;
      if (!q) return true;

      const catDisplay = CATEGORY_DISPLAY_NAMES[service.categoryId].toLowerCase();
      return (
        service.name.toLowerCase().includes(q) ||
        service.shortDescription.toLowerCase().includes(q) ||
        catDisplay.includes(q) ||
        service.categoryId.toLowerCase().includes(q)
      );
    });

    if (sortBy === 'name_asc') {
      return [...filtered].sort((a, b) => a.name.localeCompare(b.name));
    }
    if (sortBy === 'name_desc') {
      return [...filtered].sort((a, b) => b.name.localeCompare(a.name));
    }
    if (sortBy === 'duration_asc') {
      return [...filtered].sort(
        (a, b) =>
          parseMinDurationMinutes(a.typicalDuration) -
          parseMinDurationMinutes(b.typicalDuration)
      );
    }
    return filtered;
  }, [allServices, categoryFilter, searchQuery, sortBy]);

  const hasActiveFilters = searchQuery.trim().length > 0 || categoryFilter !== 'all';

  return (
    <>
      {/* Page 03 Header: Back button, "All Services" title, Notification bell */}
      <header className="sticky top-0 z-30 fixnow-glass-bar border-b">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 h-14 sm:h-16 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
            <button
              type="button"
              onClick={onBack}
              aria-label="Back to Home"
              className="w-10 h-10 rounded-xl bg-white/70 hover:bg-[#DCFCE7]/75 border border-white/75 text-[#143321] flex items-center justify-center transition-colors shrink-0"
            >
              <ArrowLeft className="w-5 h-5" />
            </button>
            <h1 className="font-display text-lg sm:text-xl font-bold text-[#143321] truncate">
              All Services
            </h1>
          </div>

          {/* Desktop Center Navigation */}
          <nav
            aria-label="Customer desktop navigation"
            className="hidden lg:flex items-center gap-6 text-sm font-medium"
          >
            {(
              [
                { id: 'home', label: 'Home' },
                { id: 'services', label: 'Services' },
                { id: 'requests', label: 'Bookings' },
                { id: 'notifications', label: 'Notifications' },
                { id: 'profile', label: 'Profile' },
              ] as { id: CustomerTab; label: string }[]
            ).map((navItem) => {
              const active = activeTab === navItem.id;
              return (
                <button
                  key={navItem.id}
                  type="button"
                  onClick={() => onNavigateTab(navItem.id)}
                  className={`py-2 whitespace-nowrap shrink-0 border-b-2 transition-colors ${
                    active
                      ? 'border-[#16803C] text-[#16803C] font-semibold'
                      : 'border-transparent text-slate-600 hover:text-[#143321]'
                  }`}
                >
                  {navItem.label}
                </button>
              );
            })}
          </nav>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => onNavigateTab('notifications')}
              aria-label="Notifications"
              className="relative w-10 h-10 rounded-xl bg-white/70 border border-white/75 text-[#143321] hover:bg-[#DCFCE7]/75 flex items-center justify-center transition-colors"
            >
              <Bell className="w-[18px] h-[18px]" />
              {unreadCount > 0 && (
                <span className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-full bg-[#16803C] text-white text-[10px] font-bold flex items-center justify-center tabular-nums">
                  {unreadCount}
                </span>
              )}
            </button>
          </div>
        </div>
      </header>

      {/* Page 03 Content */}
      <main className="flex-1 max-w-5xl w-full mx-auto px-4 sm:px-6 pt-5 pb-[calc(5.75rem+env(safe-area-inset-bottom))] lg:py-8 lg:pb-12">
        <div className="space-y-6">
          {/* B. Full-Width Search Bar */}
          <section aria-label="Search all services">
            <div className="relative">
              <Search className="w-4 h-4 text-[#16803C] absolute left-4 top-1/2 -translate-y-1/2 pointer-events-none" />
              <label htmlFor="all-services-search" className="sr-only">
                Search for services
              </label>
              <input
                id="all-services-search"
                type="search"
                value={searchQuery}
                onChange={(e) => onSearchChange(e.target.value)}
                placeholder="Search for services..."
                className="w-full h-12 pl-11 pr-20 rounded-2xl fixnow-glass-input text-sm text-[#143321] placeholder:text-slate-500 shadow-2xs focus:outline-none focus:ring-2 focus:ring-[#16803C]"
              />
              {searchQuery.trim().length > 0 && (
                <button
                  type="button"
                  onClick={() => onSearchChange('')}
                  aria-label="Clear search"
                  className="absolute right-2 top-1/2 -translate-y-1/2 px-2.5 py-1.5 rounded-xl text-xs font-semibold text-[#16803C] hover:bg-[#ECFDF3] inline-flex items-center gap-1"
                >
                  <X className="w-3.5 h-3.5" />
                  <span>Clear</span>
                </button>
              )}
            </div>
          </section>

          {/* C. Service Categories (Responsive 3-Column Grid of Existing Data Categories) */}
          {categories.length > 0 && (
            <section aria-label="Service Categories" className="space-y-3">
              <div className="flex items-center justify-between gap-3">
                <h2 className="font-display text-base sm:text-lg font-semibold text-[#143321]">
                  Service Categories
                </h2>
                {categoryFilter !== 'all' && (
                  <button
                    type="button"
                    onClick={() => onCategoryFilterChange('all')}
                    className="text-xs font-semibold text-[#16803C] hover:text-[#11662F] min-h-[36px] inline-flex items-center whitespace-nowrap"
                  >
                    Show All
                  </button>
                )}
              </div>

              <div className="grid grid-cols-2 min-[430px]:grid-cols-3 md:grid-cols-4 gap-3 sm:gap-4">
                {categories.map((cat) => {
                  const Icon = CATEGORY_ICONS[cat.id] || Wrench;
                  const active = categoryFilter === cat.id;
                  const label = CATEGORY_DISPLAY_NAMES[cat.id] || cat.name;

                  return (
                    <button
                      key={cat.id}
                      type="button"
                      onClick={() =>
                        onCategoryFilterChange(active ? 'all' : cat.id)
                      }
                      aria-pressed={active}
                      className={`group h-full min-h-[112px] sm:min-h-[120px] flex flex-col items-center justify-center text-center gap-2.5 p-3.5 sm:p-4 rounded-2xl transition-all ${
                        active
                          ? 'fixnow-mint-glass border-[#16803C]'
                          : 'fixnow-glass-card hover:bg-white/60'
                      }`}
                    >
                      <span
                        className={`w-12 h-12 rounded-2xl flex items-center justify-center transition-colors shrink-0 ${
                          active
                            ? 'bg-[#16803C] text-white'
                            : 'bg-[#DCFCE7]/75 text-[#16803C] group-hover:bg-[#DCFCE7]'
                        }`}
                      >
                        <Icon className="w-6 h-6" />
                      </span>
                      <span className="w-full text-center text-xs sm:text-[13px] font-semibold text-[#143321] leading-snug">
                        {label}
                      </span>
                    </button>
                  );
                })}
              </div>
            </section>
          )}

          {/* E. Filtering & Sorting Controls */}
          <section aria-label="Filter and Sort Services" className="min-w-0 max-w-full space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 min-w-0">
              <div className="-mx-4 sm:mx-0 min-w-0 sm:flex-1">
                <div className="flex items-center gap-2.5 overflow-x-auto no-scrollbar scroll-smooth overscroll-x-contain touch-pan-x px-4 sm:px-0 scroll-px-4 sm:scroll-px-0 py-1">
                  <button
                    ref={(el) => {
                      chipRefs.current.all = el;
                    }}
                    type="button"
                    onClick={() => onCategoryFilterChange('all')}
                    className={`px-4 py-2 rounded-xl text-xs font-semibold whitespace-nowrap shrink-0 min-h-[40px] border transition-colors ${
                      categoryFilter === 'all'
                        ? 'bg-[#16803C] border-[#16803C] text-white shadow-2xs'
                        : 'fixnow-glass-card text-[#143321] hover:bg-[#DCFCE7]/75'
                    }`}
                  >
                    All
                  </button>
                  {categories.map((cat) => {
                    const active = categoryFilter === cat.id;
                    return (
                      <button
                        key={cat.id}
                        ref={(el) => {
                          chipRefs.current[cat.id] = el;
                        }}
                        type="button"
                        onClick={() => onCategoryFilterChange(cat.id)}
                        className={`px-4 py-2 rounded-xl text-xs font-semibold whitespace-nowrap shrink-0 min-h-[40px] border transition-colors ${
                          active
                            ? 'bg-[#16803C] border-[#16803C] text-white shadow-2xs'
                            : 'fixnow-glass-card text-[#143321] hover:bg-[#DCFCE7]/75'
                        }`}
                      >
                        {CATEGORY_DISPLAY_NAMES[cat.id] || cat.name}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="flex items-center justify-between sm:justify-end gap-2 shrink-0">
                <label
                  htmlFor="services-sort"
                  className="text-xs font-medium text-slate-600 inline-flex items-center gap-1 whitespace-nowrap"
                >
                  <ArrowUpDown className="w-3.5 h-3.5 text-[#16803C]" />
                  <span>Sort:</span>
                </label>
                <select
                  id="services-sort"
                  value={sortBy}
                  onChange={(e) => setSortBy(e.target.value as ServiceSortOption)}
                  className="h-10 px-3 rounded-xl fixnow-glass-input text-xs font-semibold text-[#143321] focus:outline-none focus:ring-2 focus:ring-[#16803C]"
                >
                  <option value="recommended">Recommended</option>
                  <option value="name_asc">Name (A–Z)</option>
                  <option value="name_desc">Name (Z–A)</option>
                  <option value="duration_asc">Shortest Duration</option>
                </select>
              </div>
            </div>
          </section>

          {/* D. Available Services List */}
          <section aria-label="Available Services" className="space-y-3.5">
            <div className="flex items-center justify-between gap-3">
              <h2 className="font-display text-base sm:text-lg font-semibold text-[#143321]">
                Available Services
              </h2>
              {!isLoading && (
                <span className="text-xs text-slate-500 tabular-nums">
                  {filteredAndSortedServices.length} service
                  {filteredAndSortedServices.length === 1 ? '' : 's'}
                </span>
              )}
            </div>

            {isLoading ? (
              <div
                role="status"
                aria-label="Loading services"
                className="grid grid-cols-1 md:grid-cols-2 gap-3.5"
              >
                {[1, 2, 3, 4].map((skeleton) => (
                  <div
                    key={skeleton}
                    className="fixnow-glass-card rounded-2xl p-4 flex items-center gap-3.5 animate-pulse"
                  >
                    <div className="w-12 h-12 rounded-2xl bg-[#DCFCE7]/70 shrink-0" />
                    <div className="flex-1 space-y-2">
                      <div className="h-4 w-2/3 rounded bg-white/70" />
                      <div className="h-3 w-full rounded bg-white/50" />
                      <div className="h-3 w-1/2 rounded bg-white/50" />
                    </div>
                  </div>
                ))}
              </div>
            ) : allServices.length === 0 ? (
              <div className="fixnow-glass-card rounded-2xl px-6 py-10 text-center flex flex-col items-center">
                <div className="w-12 h-12 rounded-2xl fixnow-mint-glass text-[#16803C] flex items-center justify-center mb-3">
                  <Wrench className="w-5 h-5" />
                </div>
                <p className="text-sm font-semibold text-[#143321]">
                  No services available right now.
                </p>
                <p className="text-xs text-slate-600 mt-1">
                  Please check back soon.
                </p>
              </div>
            ) : filteredAndSortedServices.length === 0 ? (
              <div className="fixnow-glass-card rounded-2xl px-6 py-10 text-center space-y-3">
                <p className="text-sm font-semibold text-[#143321]">
                  No matching services found
                </p>
                <p className="text-xs text-slate-600 max-w-md mx-auto">
                  {hasActiveFilters
                    ? 'Try adjusting your search keyword or clearing the selected category filter.'
                    : 'No services match your current criteria.'}
                </p>
                {hasActiveFilters && (
                  <button
                    type="button"
                    onClick={() => {
                      onSearchChange('');
                      onCategoryFilterChange('all');
                    }}
                    className="px-4 py-2.5 rounded-xl bg-[#16803C] hover:bg-[#11662F] text-white text-xs font-semibold min-h-[42px] inline-flex items-center justify-center transition-colors"
                  >
                    Clear Search &amp; Filters
                  </button>
                )}
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
                {filteredAndSortedServices.map((service) => (
                  <div
                    key={service.id}
                    className="fixnow-glass-card rounded-2xl p-4 sm:p-5 hover:border-[#16803C]/35 transition-colors flex flex-col justify-between gap-4"
                  >
                    <button
                      type="button"
                      onClick={() => onSelectService(service.id)}
                      className="w-full text-left flex items-start gap-3.5 group"
                    >
                      <CategoryIllustration
                        categoryId={service.categoryId}
                        className="w-12 h-12 shrink-0"
                      />
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex items-start justify-between gap-2">
                          <h3 className="font-display text-[15px] sm:text-base font-semibold text-[#143321] group-hover:text-[#16803C] transition-colors leading-snug break-words">
                            {service.name}
                          </h3>
                          <ChevronRight className="w-4 h-4 text-slate-400 group-hover:text-[#16803C] shrink-0 mt-0.5 transition-colors" />
                        </div>
                        <p className="text-[11px] font-semibold text-[#16803C]">
                          {CATEGORY_DISPLAY_NAMES[service.categoryId]}
                        </p>
                        <p className="text-xs text-slate-600 font-normal leading-relaxed">
                          {service.shortDescription}
                        </p>
                      </div>
                    </button>

                    <div className="pt-3 border-t border-slate-100 flex items-center justify-between gap-3">
                      <div className="flex flex-col sm:flex-row sm:items-center gap-0.5 sm:gap-2 text-[11px] sm:text-xs text-slate-500 min-w-0">
                        <span className="inline-flex items-center gap-1 tabular-nums whitespace-nowrap">
                          <Clock className="w-3.5 h-3.5 text-[#16803C] shrink-0" />
                          {service.typicalDuration}
                        </span>
                        <span aria-hidden="true" className="hidden sm:inline">·</span>
                        <span className="leading-snug">Rate on technician offer</span>
                      </div>

                      <button
                        type="button"
                        onClick={() => onSelectService(service.id)}
                        className="min-h-[40px] px-3.5 py-2 rounded-xl bg-[#ECFDF3] hover:bg-[#D7EFE3] text-[#16803C] text-xs font-semibold inline-flex items-center justify-center whitespace-nowrap shrink-0 transition-colors"
                      >
                        View Details
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      </main>
    </>
  );
};
