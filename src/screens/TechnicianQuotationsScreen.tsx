import React, { useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  Clock,
  Loader2,
  RefreshCw,
  ShieldCheck,
  Star,
  Users,
} from 'lucide-react';
import electricalHeroImg from '../assets/images/service_electrical_hero_1797360559501.jpg';
import plumbingHeroImg from '../assets/images/service_plumbing_hero_1797360556924.jpg';
import applianceHeroImg from '../assets/images/service_appliance_hero_1797360557922.jpg';
import carpentryHeroImg from '../assets/images/service_carpentry_hero_1797360558667.jpg';
import { CategoryIllustration } from '../components/CategoryIllustration';
import { UserAvatar } from '../components/UserAvatar';
import { useAuth } from '../context/AuthContext';
import {
  Customer,
  CustomerTab,
  JobAssignment,
  RequestStatus,
  ServiceCategoryId,
  ServiceRequest,
  Technician,
} from '../types/fixnow';
import {
  calculateHaversineKm,
  estimateTravelMinutes,
  formatDistanceKm,
} from '../utils/geo';

export interface SelectedQuotationTarget {
  bookingId: string;
  technicianId: string;
  quotationId: string;
}

interface TechnicianQuotationsScreenProps {
  bookingId: string | null;
  activeTab: CustomerTab;
  onNavigateTab: (tab: CustomerTab) => void;
  onBack: () => void;
  onViewQuotationDetails: (target: SelectedQuotationTarget) => void;
  onOpenLiveTracker: (bookingId: string) => void;
  onViewBookings: () => void;
  onGoHome: () => void;
}

type SortKey = 'lowest_price' | 'highest_rating' | 'earliest_arrival' | 'most_experienced';

const CATEGORY_DISPLAY_NAMES: Record<ServiceCategoryId, string> = {
  electrical: 'Electrical Work',
  plumbing: 'Plumbing',
  appliance: 'Home Appliances',
  carpentry: 'Carpentry',
};

const CATEGORY_TECHNICIAN_TITLES: Record<ServiceCategoryId, string> = {
  electrical: 'Electrical Technician',
  plumbing: 'Plumbing Technician',
  appliance: 'Appliance Technician',
  carpentry: 'Carpentry Technician',
};

const SERVICE_HERO_IMAGES: Record<ServiceCategoryId, string> = {
  electrical: electricalHeroImg,
  plumbing: plumbingHeroImg,
  appliance: applianceHeroImg,
  carpentry: carpentryHeroImg,
};

function getDisplayRequestStatus(request: ServiceRequest): string {
  const statusMap: Record<RequestStatus, string> = {
    submitted:
      request.matchingMode === 'preferred'
        ? 'Request Sent to Selected Technician'
        : 'Finding Nearby Technicians',
    searching:
      request.matchingMode === 'preferred'
        ? 'Request Sent to Selected Technician'
        : 'Finding Nearby Technicians',
    assigned: request.assignedTechnicianName
      ? `Technician Assigned (${request.assignedTechnicianName})`
      : 'Technician Assigned',
    travelling: 'Technician Travelling',
    arrived: 'Technician Arrived',
    estimate_submitted: 'Estimate Submitted',
    estimate_approved: 'Estimate Approved',
    in_progress: 'Work In Progress',
    completed: 'Service Completed',
    cancelled: 'Cancelled',
  };
  return statusMap[request.status];
}

function formatQuoteDateTime(iso: string): string {
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return '';
  return (
    dt.toLocaleDateString('en-US', { month: 'short', day: 'numeric' }) +
    ', ' +
    dt.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' })
  );
}

function formatPKRBadge(amount: number): string {
  return `PKR ${amount.toLocaleString('en-PK')}`;
}

interface EnrichedQuotation {
  assignment: JobAssignment;
  tech: Technician | null;
  quotedAmount: number;
  distanceKm?: number;
  travelMinutes?: number;
  submittedAt: string;
}

export const TechnicianQuotationsScreen: React.FC<TechnicianQuotationsScreenProps> = ({
  bookingId,
  activeTab,
  onNavigateTab,
  onBack,
  onViewQuotationDetails,
  onOpenLiveTracker,
  onViewBookings,
  onGoHome,
}) => {
  const { currentUser, dbState, refreshState } = useAuth();
  const customer = currentUser as Customer | null;

  const [serviceImgFailed, setServiceImgFailed] = useState(false);
  const [sortBy, setSortBy] = useState<SortKey>('lowest_price');
  const [selectedQuotationId, setSelectedQuotationId] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  // Enforce customer ownership: only retrieve bookings belonging to authenticated customer
  const bookingRecord = useMemo(() => {
    if (!bookingId || !customer || customer.role !== 'customer') return null;
    return (
      dbState.requests.find(
        (req) => req.id === bookingId && req.customerId === customer.id
      ) ?? null
    );
  }, [bookingId, customer, dbState.requests]);

  const rawQuotations = useMemo<EnrichedQuotation[]>(() => {
    if (!bookingRecord) return [];

    return dbState.assignments
      .filter(
        (asn) =>
          asn.requestId === bookingRecord.id &&
          (asn.status === 'rate_offered' || asn.status === 'accepted') &&
          typeof asn.offeredRate === 'number' &&
          asn.offeredRate > 0
      )
      .map((assignment) => {
        const tech =
          dbState.users.find(
            (u): u is Technician =>
              u.id === assignment.technicianId && u.role === 'technician'
          ) ?? null;

        const refLocation = bookingRecord.location ?? customer?.location;
        const distanceKm =
          refLocation && tech?.location
            ? calculateHaversineKm(refLocation, tech.location)
            : undefined;
        const travelMinutes =
          typeof distanceKm === 'number' ? estimateTravelMinutes(distanceKm) : undefined;

        return {
          assignment,
          tech,
          quotedAmount: assignment.offeredRate as number,
          distanceKm,
          travelMinutes,
          submittedAt: assignment.respondedAt || assignment.assignedAt,
        };
      });
  }, [bookingRecord, customer?.location, dbState.assignments, dbState.users]);

  const declinedOrWithdrawnOffers = useMemo(() => {
    if (!bookingRecord || bookingRecord.assignedTechnicianId) return [];
    return dbState.assignments.filter(
      (asn) => asn.requestId === bookingRecord.id && asn.status === 'rejected'
    );
  }, [bookingRecord, dbState.assignments]);

  // Determine which sort options have real supporting data
  const availableSortOptions = useMemo<{ key: SortKey; label: string }[]>(() => {
    if (rawQuotations.length < 2) return [];
    const options: { key: SortKey; label: string }[] = [
      { key: 'lowest_price', label: 'Lowest Price' },
    ];
    if (rawQuotations.some((q) => (q.tech?.reviewCount ?? 0) > 0)) {
      options.push({ key: 'highest_rating', label: 'Highest Rating' });
    }
    if (rawQuotations.some((q) => typeof q.travelMinutes === 'number')) {
      options.push({ key: 'earliest_arrival', label: 'Earliest Arrival' });
    }
    if (rawQuotations.some((q) => (q.tech?.experienceYears ?? 0) > 0)) {
      options.push({ key: 'most_experienced', label: 'Most Experienced' });
    }
    return options;
  }, [rawQuotations]);

  const effectiveSortKey: SortKey = availableSortOptions.some((o) => o.key === sortBy)
    ? sortBy
    : 'lowest_price';

  const sortedQuotations = useMemo(() => {
    const copy = [...rawQuotations];
    copy.sort((a, b) => {
      if (effectiveSortKey === 'highest_rating') {
        const ratingDiff = (b.tech?.rating ?? 0) - (a.tech?.rating ?? 0);
        if (ratingDiff !== 0) return ratingDiff;
        const revDiff = (b.tech?.reviewCount ?? 0) - (a.tech?.reviewCount ?? 0);
        if (revDiff !== 0) return revDiff;
        return a.quotedAmount - b.quotedAmount;
      }
      if (effectiveSortKey === 'earliest_arrival') {
        const aEta = a.travelMinutes ?? Number.POSITIVE_INFINITY;
        const bEta = b.travelMinutes ?? Number.POSITIVE_INFINITY;
        if (aEta !== bEta) return aEta - bEta;
        return a.quotedAmount - b.quotedAmount;
      }
      if (effectiveSortKey === 'most_experienced') {
        const expDiff = (b.tech?.experienceYears ?? 0) - (a.tech?.experienceYears ?? 0);
        if (expDiff !== 0) return expDiff;
        return a.quotedAmount - b.quotedAmount;
      }
      return a.quotedAmount - b.quotedAmount;
    });
    return copy;
  }, [effectiveSortKey, rawQuotations]);

  // Identify factual lowest quote when multiple distinct prices exist
  const lowestPriceMeta = useMemo(() => {
    if (rawQuotations.length < 2) {
      return { hasDistinctLowest: false, minPrice: null as number | null };
    }
    const prices = rawQuotations.map((q) => q.quotedAmount);
    const minPrice = Math.min(...prices);
    const maxPrice = Math.max(...prices);
    return {
      hasDistinctLowest: minPrice < maxPrice,
      minPrice,
    };
  }, [rawQuotations]);

  const selectedQuotation = useMemo(
    () =>
      selectedQuotationId
        ? sortedQuotations.find((q) => q.assignment.id === selectedQuotationId) ?? null
        : null,
    [selectedQuotationId, sortedQuotations]
  );

  const handleRefresh = () => {
    setRefreshing(true);
    refreshState();
    window.setTimeout(() => {
      setRefreshing(false);
    }, 450);
  };

  const progressRatio =
    bookingRecord?.status === 'searching' || bookingRecord?.status === 'submitted'
      ? rawQuotations.length > 0
        ? 0.66
        : 0.45
      : 1;

  return (
    <>
      {/* 1. Header */}
      <header className="sticky top-0 z-30 bg-[#F8F7F2]/95 backdrop-blur-md border-b border-[#087F5B]/10">
        <div className="max-w-4xl mx-auto px-4 sm:px-6">
          <div className="h-14 sm:h-16 flex items-center justify-between gap-2.5">
            <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
              <button
                type="button"
                onClick={onBack}
                aria-label="Go back"
                className="w-10 h-10 rounded-xl bg-white hover:bg-[#EAF6F0]/70 border border-[#087F5B]/15 text-[#17352B] flex items-center justify-center transition-colors shrink-0"
              >
                <ArrowLeft className="w-5 h-5" />
              </button>
              <div className="min-w-0">
                <h1 className="font-display text-base sm:text-xl font-bold text-[#17352B] leading-tight truncate">
                  Technician Quotations
                </h1>
                <p className="text-[11px] sm:text-xs text-slate-500 leading-tight truncate">
                  Compare offers and choose the best technician.
                </p>
              </div>
            </div>

            {/* Desktop Navigation */}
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
                const active =
                  activeTab === navItem.id ||
                  (activeTab === 'technician_quotations' && navItem.id === 'requests');
                return (
                  <button
                    key={navItem.id}
                    type="button"
                    onClick={() => onNavigateTab(navItem.id)}
                    className={`py-2 whitespace-nowrap shrink-0 border-b-2 transition-colors ${
                      active
                        ? 'border-[#087F5B] text-[#087F5B] font-semibold'
                        : 'border-transparent text-slate-600 hover:text-[#17352B]'
                    }`}
                  >
                    {navItem.label}
                  </button>
                );
              })}
            </nav>

            {bookingRecord && (
              <span className="text-[11px] sm:text-xs font-semibold text-[#087F5B] whitespace-nowrap shrink-0 tabular-nums">
                {bookingRecord.status === 'searching' || bookingRecord.status === 'submitted'
                  ? rawQuotations.length > 0
                    ? `${rawQuotations.length} Offer${rawQuotations.length === 1 ? '' : 's'}`
                    : 'Awaiting Offers'
                  : getDisplayRequestStatus(bookingRecord)}
              </span>
            )}
          </div>

          {bookingRecord && (
            <div className="pb-3 pt-0.5 flex items-center gap-3">
              <div
                aria-label="Booking progress"
                className="flex-1 h-1.5 rounded-full bg-[#087F5B]/15 overflow-hidden"
              >
                <div
                  style={{ transform: `scaleX(${progressRatio})` }}
                  className="h-full w-full bg-[#087F5B] rounded-full origin-left transition-transform duration-300"
                />
              </div>
              <span className="text-[11px] font-medium text-slate-500 whitespace-nowrap shrink-0 tabular-nums">
                {bookingRecord.status === 'searching' || bookingRecord.status === 'submitted'
                  ? 'Step 2 of 3'
                  : 'Confirmed'}
              </span>
            </div>
          )}
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1 max-w-4xl w-full mx-auto px-4 sm:px-6 pt-4 sm:pt-6 pb-[calc(7rem+env(safe-area-inset-bottom))] lg:pb-12 overflow-x-hidden">
        {!bookingRecord ? (
          /* Booking Not Found / Unauthorized Recovery State */
          <section
            role="alert"
            className="bg-white rounded-3xl border border-red-200 p-6 sm:p-8 shadow-2xs text-center space-y-5 mt-4 max-w-xl mx-auto"
          >
            <div className="w-14 h-14 rounded-full bg-red-50 border border-red-100 text-red-600 flex items-center justify-center mx-auto">
              <AlertCircle className="w-7 h-7" />
            </div>
            <div className="space-y-2">
              <h2 className="font-display text-xl sm:text-2xl font-bold text-[#17352B]">
                Booking Not Found
              </h2>
              <p className="text-sm text-slate-600 leading-relaxed">
                We could not retrieve quotations for this booking on your account. Please open My Bookings to select an active request.
              </p>
            </div>
            <div className="flex flex-col sm:flex-row gap-3">
              <button
                type="button"
                onClick={onViewBookings}
                className="w-full sm:flex-1 min-h-[48px] px-5 py-3 rounded-full bg-[#087F5B] hover:bg-[#066749] text-white text-sm font-semibold inline-flex items-center justify-center transition-colors"
              >
                View My Bookings
              </button>
              <button
                type="button"
                onClick={onGoHome}
                className="w-full sm:flex-1 min-h-[48px] px-5 py-3 rounded-full border border-[#087F5B]/20 bg-white hover:bg-[#EAF6F0]/60 text-[#17352B] text-sm font-semibold inline-flex items-center justify-center transition-colors"
              >
                Return Home
              </button>
            </div>
          </section>
        ) : (
          <div className="space-y-5 sm:space-y-6">
            {/* 2. Selected Service Summary Card */}
            <section
              aria-label="Selected Service Summary"
              className="rounded-2xl bg-white border border-[#087F5B]/12 p-3.5 sm:p-4 shadow-2xs"
            >
              <div className="flex items-center gap-3 sm:gap-4">
                <div className="w-16 h-16 sm:w-20 sm:h-20 rounded-xl overflow-hidden bg-[#EAF6F0] border border-[#087F5B]/10 flex items-center justify-center shrink-0">
                  {serviceImgFailed ? (
                    <CategoryIllustration
                      categoryId={bookingRecord.categoryId}
                      className="w-12 h-12"
                    />
                  ) : (
                    <img
                      src={SERVICE_HERO_IMAGES[bookingRecord.categoryId]}
                      alt={`${CATEGORY_DISPLAY_NAMES[bookingRecord.categoryId]} service`}
                      referrerPolicy="no-referrer"
                      onError={() => setServiceImgFailed(true)}
                      className="w-full h-full object-cover"
                    />
                  )}
                </div>

                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
                    <h2 className="font-display text-sm sm:text-base font-bold text-[#17352B] leading-tight">
                      {CATEGORY_DISPLAY_NAMES[bookingRecord.categoryId]}
                    </h2>
                    <span className="font-mono text-[11px] sm:text-xs font-semibold text-[#087F5B] tabular-nums">
                      #{bookingRecord.id}
                    </span>
                  </div>

                  <p className="text-xs sm:text-sm font-medium text-slate-700 leading-snug truncate">
                    {bookingRecord.problemName}
                  </p>

                  <p className="text-[11px] sm:text-xs text-slate-500 flex flex-wrap items-center gap-1.5">
                    <CheckCircle2 className="w-3.5 h-3.5 text-[#087F5B] shrink-0" />
                    <span className="font-medium text-[#087F5B]">
                      {getDisplayRequestStatus(bookingRecord)}
                    </span>
                  </p>
                </div>
              </div>
            </section>

            {/* Already assigned / past searching state banner */}
            {bookingRecord.assignedTechnicianId && bookingRecord.status !== 'searching' && (
              <section className="rounded-2xl bg-[#EAF6F0] border border-[#087F5B]/20 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="space-y-0.5">
                  <p className="text-sm font-bold text-[#17352B]">
                    {getDisplayRequestStatus(bookingRecord)}
                  </p>
                  <p className="text-xs text-slate-600">
                    This request is already active with your confirmed technician.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => onOpenLiveTracker(bookingRecord.id)}
                  className="w-full sm:w-auto min-h-[44px] px-4 py-2 rounded-xl bg-[#087F5B] hover:bg-[#066749] text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0 transition-colors"
                >
                  <span>Open Live Tracker</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </section>
            )}

            {/* 3. Available Technicians Section */}
            <section aria-label="Available Technicians" className="space-y-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="flex items-start gap-2.5 min-w-0">
                  <span className="w-9 h-9 rounded-xl bg-[#EAF6F0] text-[#087F5B] flex items-center justify-center shrink-0 mt-0.5">
                    <Users className="w-4 h-4 sm:w-5 sm:h-5" />
                  </span>
                  <div className="min-w-0">
                    <h2 className="font-display text-base sm:text-lg font-bold text-[#17352B] leading-snug">
                      Available Technicians
                    </h2>
                    <p className="text-xs sm:text-[13px] text-slate-600 leading-snug">
                      Nearby verified professionals have sent their quotations.
                    </p>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={handleRefresh}
                  aria-label="Refresh quotations"
                  className="min-h-[40px] px-3 py-1.5 rounded-xl bg-white hover:bg-[#EAF6F0]/60 border border-[#087F5B]/15 text-xs font-semibold text-[#087F5B] inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
                  <span>Refresh</span>
                </button>
              </div>

              {/* 6. Compact Sorting Bar (only when multiple real offers exist & real fields support sorting) */}
              {availableSortOptions.length > 1 && (
                <div
                  role="group"
                  aria-label="Sort quotations"
                  className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-1"
                >
                  {availableSortOptions.map((opt) => {
                    const isActive = effectiveSortKey === opt.key;
                    return (
                      <button
                        key={opt.key}
                        type="button"
                        onClick={() => setSortBy(opt.key)}
                        className={`min-h-[38px] px-3.5 py-1.5 rounded-full text-xs font-semibold whitespace-nowrap shrink-0 transition-colors ${
                          isActive
                            ? 'bg-[#087F5B] text-white shadow-2xs'
                            : 'bg-white border border-[#087F5B]/15 text-[#17352B] hover:bg-[#EAF6F0]/60'
                        }`}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
              )}

              {/* 7. Empty & Waiting State OR 4. Technician Quotation Cards */}
              {sortedQuotations.length === 0 ? (
                <div className="bg-white rounded-3xl border border-[#087F5B]/12 p-6 sm:p-8 text-center space-y-4 shadow-2xs">
                  <div className="w-12 h-12 rounded-2xl bg-[#EAF6F0] text-[#087F5B] flex items-center justify-center mx-auto">
                    <Loader2 className="w-6 h-6 animate-spin" />
                  </div>

                  <div className="space-y-1.5 max-w-md mx-auto">
                    <h3 className="font-display text-base sm:text-lg font-bold text-[#17352B]">
                      Waiting for Technician Offers
                    </h3>
                    <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">
                      Your request has been shared with nearby professionals. Their quotations will appear here.
                    </p>
                  </div>

                  <p className="text-xs font-semibold text-[#087F5B]">
                    Status: {getDisplayRequestStatus(bookingRecord)}
                  </p>

                  <div className="pt-1">
                    <button
                      type="button"
                      onClick={handleRefresh}
                      className="min-h-[44px] px-5 py-2.5 rounded-full bg-[#087F5B] hover:bg-[#066749] text-white text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors"
                    >
                      <RefreshCw className={`w-4 h-4 ${refreshing ? 'animate-spin' : ''}`} />
                      <span>{refreshing ? 'Checking for Offers...' : 'Refresh Offers'}</span>
                    </button>
                  </div>
                </div>
              ) : (
                <div className="space-y-3.5">
                  {sortedQuotations.map((item) => {
                    const { assignment, tech, quotedAmount, distanceKm, travelMinutes, submittedAt } =
                      item;
                    const isLowest =
                      lowestPriceMeta.hasDistinctLowest &&
                      lowestPriceMeta.minPrice === quotedAmount;
                    const isSelectedForReview = selectedQuotationId === assignment.id;
                    const displayName = tech?.fullName || assignment.technicianName;
                    const isVerified = tech?.verificationStatus === 'verified';
                    const roleLabel =
                      tech && tech.categories.length > 0
                        ? CATEGORY_TECHNICIAN_TITLES[tech.categories[0]]
                        : CATEGORY_TECHNICIAN_TITLES[bookingRecord.categoryId];

                    return (
                      <article
                        key={assignment.id}
                        className={`relative bg-white rounded-2xl border transition-all shadow-2xs ${
                          isSelectedForReview
                            ? 'border-[#087F5B] ring-2 ring-[#087F5B]/20'
                            : isLowest
                              ? 'border-[#087F5B]/45'
                              : 'border-[#087F5B]/12'
                        }`}
                      >
                        {isLowest && (
                          <div className="px-4 pt-3 pb-0 flex items-center justify-between">
                            <span className="inline-flex items-center gap-1 text-[11px] font-bold text-[#087F5B]">
                              <Star className="w-3 h-3 fill-[#087F5B] text-[#087F5B]" />
                              <span>Lowest Quote</span>
                            </span>
                            {isSelectedForReview && (
                              <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#087F5B]">
                                <Check className="w-3.5 h-3.5" />
                                <span>Selected for Review</span>
                              </span>
                            )}
                          </div>
                        )}

                        {!isLowest && isSelectedForReview && (
                          <div className="px-4 pt-3 pb-0 flex justify-end">
                            <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#087F5B]">
                              <Check className="w-3.5 h-3.5" />
                              <span>Selected for Review</span>
                            </span>
                          </div>
                        )}

                        <div className="p-4 sm:p-5 space-y-4">
                          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                            {/* A. Technician Profile */}
                            <div className="flex items-start gap-3.5 min-w-0 flex-1">
                              <div className="relative shrink-0">
                                <UserAvatar
                                  name={displayName}
                                  imageUrl={tech?.profilePicture}
                                  size="md"
                                />
                                {isVerified && (
                                  <span
                                    title="Verified Technician"
                                    className="absolute -bottom-1 -right-1 w-5 h-5 rounded-full bg-[#10A878] border-2 border-white text-white flex items-center justify-center"
                                  >
                                    <Check className="w-3 h-3 stroke-[3]" />
                                  </span>
                                )}
                              </div>

                              <div className="min-w-0 flex-1 space-y-1">
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <h3 className="font-display text-sm sm:text-base font-bold text-[#17352B] leading-snug truncate">
                                    {displayName}
                                  </h3>
                                  {isVerified && (
                                    <span className="inline-flex items-center gap-0.5 text-[11px] font-semibold text-[#087F5B] shrink-0">
                                      <ShieldCheck className="w-3.5 h-3.5" />
                                      <span>Verified</span>
                                    </span>
                                  )}
                                </div>

                                <p className="text-xs text-slate-600 truncate">{roleLabel}</p>

                                <p className="text-[11px] sm:text-xs text-slate-500 flex flex-wrap items-center gap-x-2 gap-y-0.5 tabular-nums">
                                  {tech && tech.reviewCount > 0 ? (
                                    <span className="inline-flex items-center gap-1 font-medium text-[#17352B]">
                                      <Star className="w-3.5 h-3.5 text-amber-500 fill-amber-500 shrink-0" />
                                      <span>{tech.rating.toFixed(1)}</span>
                                      <span className="text-slate-500 font-normal">
                                        ({tech.reviewCount} review{tech.reviewCount === 1 ? '' : 's'})
                                      </span>
                                    </span>
                                  ) : (
                                    <span>New specialist</span>
                                  )}

                                  {tech && tech.experienceYears > 0 && (
                                    <>
                                      <span aria-hidden="true" className="text-slate-300">
                                        |
                                      </span>
                                      <span>
                                        {tech.experienceYears} yr{tech.experienceYears === 1 ? '' : 's'} exp.
                                      </span>
                                    </>
                                  )}
                                </p>
                              </div>
                            </div>

                            {/* B. Quotation Amount & Metadata */}
                            <div className="pt-3 sm:pt-0 sm:pl-5 border-t sm:border-t-0 sm:border-l border-[#087F5B]/10 flex flex-row sm:flex-col items-center sm:items-end justify-between gap-2 shrink-0">
                              <div className="space-y-0.5 sm:text-right">
                                <p className="font-display text-lg sm:text-xl font-bold text-[#17352B] tabular-nums">
                                  {formatPKRBadge(quotedAmount)}
                                </p>
                                {typeof travelMinutes === 'number' && typeof distanceKm === 'number' && (
                                  <p className="text-[11px] sm:text-xs text-slate-600 tabular-nums">
                                    Est. arrival ~{travelMinutes} min ({formatDistanceKm(distanceKm)})
                                  </p>
                                )}
                              </div>

                              <p className="text-[11px] text-slate-500 sm:text-right tabular-nums inline-flex items-center gap-1">
                                <Clock className="w-3 h-3 text-[#087F5B] shrink-0" />
                                <span>{formatQuoteDateTime(submittedAt)}</span>
                              </p>
                            </div>
                          </div>

                          {assignment.negotiationStatus === 'customer_countered' &&
                            assignment.customerCounterRate && (
                              <p className="text-xs font-medium text-amber-800 bg-amber-50 border border-amber-200/80 rounded-xl px-3 py-2 tabular-nums">
                                Counter-offer sent: {formatPKRBadge(assignment.customerCounterRate)} (awaiting technician response)
                              </p>
                            )}

                          {/* C. Actions: Select Offer + View Details */}
                          <div className="pt-1 flex flex-col min-[360px]:flex-row items-stretch sm:items-center justify-end gap-2.5">
                            {bookingRecord.status === 'searching' &&
                              !bookingRecord.assignedTechnicianId && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    setSelectedQuotationId((prev) =>
                                      prev === assignment.id ? null : assignment.id
                                    )
                                  }
                                  className={`min-h-[44px] px-4 py-2 rounded-xl text-xs sm:text-[13px] font-semibold inline-flex items-center justify-center gap-1.5 transition-colors flex-1 sm:flex-initial ${
                                    isSelectedForReview
                                      ? 'bg-[#EAF6F0] border border-[#087F5B] text-[#087F5B]'
                                      : 'bg-white border border-[#087F5B]/25 hover:bg-[#EAF6F0]/60 text-[#17352B]'
                                  }`}
                                >
                                  {isSelectedForReview && <Check className="w-3.5 h-3.5 shrink-0" />}
                                  <span>
                                    {isSelectedForReview ? 'Offer Selected' : 'Select Offer'}
                                  </span>
                                </button>
                              )}

                            <button
                              type="button"
                              onClick={() =>
                                onViewQuotationDetails({
                                  bookingId: bookingRecord.id,
                                  technicianId: assignment.technicianId,
                                  quotationId: assignment.id,
                                })
                              }
                              className="min-h-[44px] px-4 py-2 rounded-xl bg-[#087F5B] hover:bg-[#066749] text-white text-xs sm:text-[13px] font-semibold inline-flex items-center justify-center gap-1.5 transition-colors flex-1 sm:flex-initial"
                            >
                              <span>View Details</span>
                              <ArrowRight className="w-3.5 h-3.5 shrink-0" />
                            </button>
                          </div>
                        </div>
                      </article>
                    );
                  })}
                </div>
              )}

              {/* Declined / Withdrawn Offer Status Updates (only if real updates exist) */}
              {declinedOrWithdrawnOffers.length > 0 && (
                <div className="rounded-2xl bg-white border border-slate-200/80 p-4 space-y-2">
                  <p className="text-xs font-semibold text-slate-700">Offer Updates</p>
                  <div className="space-y-1.5">
                    {declinedOrWithdrawnOffers.map((declined) => (
                      <p key={declined.id} className="text-xs text-slate-600">
                        <span className="font-semibold text-[#17352B]">
                          {declined.technicianName}
                        </span>{' '}
                        declined this request
                        {declined.rejectionReason ? ` (${declined.rejectionReason})` : ''}.
                      </p>
                    ))}
                  </div>
                </div>
              )}

              {/* Verification Assurance + Selected Offer Review CTA */}
              {sortedQuotations.length > 0 && (
                <div className="space-y-3 pt-1">
                  <div className="rounded-2xl bg-[#EAF6F0] border border-[#087F5B]/12 px-4 py-3 flex items-center justify-center gap-2 text-center">
                    <ShieldCheck className="w-4 h-4 text-[#087F5B] shrink-0" />
                    <span className="text-xs sm:text-[13px] font-medium text-[#17352B]">
                      All technicians are verified and trusted professionals
                    </span>
                  </div>

                  {selectedQuotation &&
                    bookingRecord.status === 'searching' &&
                    !bookingRecord.assignedTechnicianId && (
                      <button
                        type="button"
                        onClick={() =>
                          onViewQuotationDetails({
                            bookingId: bookingRecord.id,
                            technicianId: selectedQuotation.assignment.technicianId,
                            quotationId: selectedQuotation.assignment.id,
                          })
                        }
                        className="w-full min-h-[52px] px-6 py-3.5 rounded-full bg-[#087F5B] hover:bg-[#066749] active:scale-[0.995] text-white text-sm sm:text-[15px] font-semibold shadow-sm inline-flex items-center justify-center gap-2 transition-all"
                      >
                        <span>
                          Review {selectedQuotation.tech?.fullName || selectedQuotation.assignment.technicianName}&apos;s Offer
                        </span>
                        <ArrowRight className="w-4 h-4 shrink-0" />
                      </button>
                    )}
                </div>
              )}
            </section>
          </div>
        )}
      </main>
    </>
  );
};
