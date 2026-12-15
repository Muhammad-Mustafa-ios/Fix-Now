import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  ArrowLeft,
  Check,
  CheckCircle2,
  Clock,
  FileText,
  HandCoins,
  Heart,
  MapPin,
  ReceiptText,
  Share2,
  ShieldCheck,
  Star,
  Wrench,
} from 'lucide-react';
import electricalHeroImg from '../assets/images/service_electrical_hero_1797360559501.jpg';
import plumbingHeroImg from '../assets/images/service_plumbing_hero_1797360556924.jpg';
import applianceHeroImg from '../assets/images/service_appliance_hero_1797360557922.jpg';
import carpentryHeroImg from '../assets/images/service_carpentry_hero_1797360558667.jpg';
import { CategoryIllustration } from '../components/CategoryIllustration';
import { HeroBannerVisual } from '../components/HeroBannerVisual';
import { SlideToBookButton } from '../components/SlideToBookButton';
import { UserAvatar } from '../components/UserAvatar';
import {
  CustomerTab,
  GeoLocation,
  ServiceCategory,
  ServiceCategoryId,
  ServiceReview,
  Technician,
} from '../types/fixnow';
import { calculateHaversineKm, formatDistanceKm } from '../utils/geo';

interface ServiceDetailsScreenProps {
  serviceId: string | null;
  categories: ServiceCategory[];
  users: { id: string; role: string }[];
  reviews: ServiceReview[];
  customerId?: string;
  customerLocation?: GeoLocation;
  isAuthenticatedCustomer: boolean;
  activeTab: CustomerTab;
  onNavigateTab: (tab: CustomerTab) => void;
  onBack: () => void;
  onBrowseAllServices: () => void;
  onViewTechnicianProfile: (technician: Technician) => void;
  onBookService: (
    categoryId: ServiceCategoryId,
    serviceId: string,
    preferredTechnicianId?: string
  ) => void;
  onRequireAuth: () => void;
}

const CATEGORY_DISPLAY_NAMES: Record<ServiceCategoryId, string> = {
  electrical: 'Electrical Work',
  plumbing: 'Plumbing',
  appliance: 'Home Appliances',
  carpentry: 'Carpentry',
};

const SERVICE_HERO_IMAGES: Record<ServiceCategoryId, string> = {
  electrical: electricalHeroImg,
  plumbing: plumbingHeroImg,
  appliance: applianceHeroImg,
  carpentry: carpentryHeroImg,
};

const ELECTRICAL_SAFETY_WARNING =
  'Do not touch sparking electrical panels. Keep away from the affected area and contact a qualified electrician. Electrical isolation and inspection must be performed by a qualified professional.';

function getFavoriteStorageKey(customerId?: string): string {
  return `fixnow_favorite_services_${customerId || 'guest'}`;
}

function parseDurationDisplay(rawDuration: string): { value: string; unit: string } {
  const cleaned = rawDuration.trim();
  const match = cleaned.match(/^(\d+\s*[–-]\s*\d+|\d+)\s*(mins?|minutes?|hrs?|hours?)$/i);
  if (match) {
    const normalizedRange = match[1].replace(/\s*[–-]\s*/g, '–').trim();
    const rawUnit = match[2].toLowerCase();
    const unit =
      rawUnit.startsWith('hr') || rawUnit.startsWith('hour') ? 'Hours' : 'Minutes';
    return { value: normalizedRange, unit };
  }
  return { value: cleaned, unit: 'Estimated Time' };
}

export const ServiceDetailsScreen: React.FC<ServiceDetailsScreenProps> = ({
  serviceId,
  categories,
  users,
  reviews,
  customerId,
  customerLocation,
  isAuthenticatedCustomer,
  activeTab,
  onNavigateTab,
  onBack,
  onBrowseAllServices,
  onViewTechnicianProfile,
  onBookService,
  onRequireAuth,
}) => {
  const [isLoading, setIsLoading] = useState(true);
  const [heroImgFailed, setHeroImgFailed] = useState(false);
  const [selectedTechnicianId, setSelectedTechnicianId] = useState<string | undefined>(undefined);
  const [shareFeedback, setShareFeedback] = useState<string | null>(null);
  const [favoriteIds, setFavoriteIds] = useState<string[]>(() => {
    try {
      const raw = localStorage.getItem(getFavoriteStorageKey(customerId));
      return raw ? (JSON.parse(raw) as string[]) : [];
    } catch {
      return [];
    }
  });

  useEffect(() => {
    setSelectedTechnicianId(undefined);
    setShareFeedback(null);
    setHeroImgFailed(false);
    setIsLoading(true);
    const timer = window.setTimeout(() => setIsLoading(false), 100);
    return () => window.clearTimeout(timer);
  }, [serviceId]);

  const serviceRecord = useMemo(() => {
    if (!serviceId) return null;
    for (const category of categories) {
      const problem = category.problems.find((p) => p.id === serviceId);
      if (problem) {
        return { category, problem };
      }
    }
    return null;
  }, [categories, serviceId]);

  const serviceReviews = useMemo(() => {
    if (!serviceRecord) return [];
    return reviews.filter((r) => r.problemName === serviceRecord.problem.name);
  }, [reviews, serviceRecord]);

  const serviceAverageRating = useMemo(() => {
    if (serviceReviews.length === 0) return null;
    const sum = serviceReviews.reduce((acc, r) => acc + r.rating, 0);
    return Number((sum / serviceReviews.length).toFixed(1));
  }, [serviceReviews]);

  const safetyNotice = useMemo(() => {
    if (!serviceRecord) return null;
    if (serviceRecord.category.id === 'electrical') {
      return ELECTRICAL_SAFETY_WARNING;
    }
    const note = serviceRecord.problem.safetyNote?.trim();
    return note ? note : null;
  }, [serviceRecord]);

  const durationParts = useMemo(
    () =>
      serviceRecord
        ? parseDurationDisplay(serviceRecord.problem.typicalDuration)
        : { value: '—', unit: 'Minutes' },
    [serviceRecord]
  );

  const matchingProfessionals = useMemo(() => {
    if (!serviceRecord) return [];
    const { category, problem } = serviceRecord;

    const list = users
      .filter((u): u is Technician => {
        if (u.role !== 'technician') return false;
        const tech = u as Technician;
        if (tech.verificationStatus !== 'verified') return false;
        return (
          tech.skills.includes(problem.name) ||
          tech.categories.includes(category.id)
        );
      })
      .map((tech) => ({
        tech,
        distanceKm:
          customerLocation && tech.location
            ? calculateHaversineKm(customerLocation, tech.location)
            : undefined,
      }));

    const availRank = (t: Technician) =>
      t.availability === 'online' ? 0 : t.availability === 'busy' ? 1 : 2;

    list.sort((a, b) => {
      const availDiff = availRank(a.tech) - availRank(b.tech);
      if (availDiff !== 0) return availDiff;
      if (a.distanceKm !== undefined && b.distanceKm !== undefined) {
        if (a.distanceKm !== b.distanceKm) return a.distanceKm - b.distanceKm;
      } else if (a.distanceKm !== undefined) {
        return -1;
      } else if (b.distanceKm !== undefined) {
        return 1;
      }
      return b.tech.rating - a.tech.rating;
    });

    return list;
  }, [customerLocation, serviceRecord, users]);

  const selectedProfessional = useMemo(
    () =>
      selectedTechnicianId
        ? matchingProfessionals.find((item) => item.tech.id === selectedTechnicianId)?.tech ?? null
        : null,
    [matchingProfessionals, selectedTechnicianId]
  );

  const isFavorite = Boolean(serviceId && favoriteIds.includes(serviceId));

  const handleToggleFavorite = () => {
    if (!serviceId) return;
    setFavoriteIds((prev) => {
      const next = prev.includes(serviceId)
        ? prev.filter((id) => id !== serviceId)
        : [...prev, serviceId];
      try {
        localStorage.setItem(getFavoriteStorageKey(customerId), JSON.stringify(next));
      } catch {
        // Ignore storage write restriction
      }
      return next;
    });
  };

  const handleShareService = async () => {
    if (!serviceRecord) return;
    const shareTitle = `FixNow — ${serviceRecord.problem.name}`;
    const shareText = `${serviceRecord.problem.name} (${CATEGORY_DISPLAY_NAMES[serviceRecord.category.id]}): ${serviceRecord.problem.shortDescription}`;

    try {
      if (typeof navigator !== 'undefined' && navigator.share) {
        await navigator.share({
          title: shareTitle,
          text: shareText,
          url: window.location.href,
        });
        setShareFeedback('Service details shared.');
      } else if (typeof navigator !== 'undefined' && navigator.clipboard) {
        await navigator.clipboard.writeText(`${shareTitle} — ${shareText}`);
        setShareFeedback('Service details copied to clipboard.');
      } else {
        setShareFeedback('Ready to book directly from this screen.');
      }
    } catch {
      setShareFeedback('Share cancelled.');
    }

    window.setTimeout(() => {
      setShareFeedback(null);
    }, 2600);
  };

  const handleBookClick = () => {
    if (!serviceRecord) return;
    if (!isAuthenticatedCustomer) {
      onRequireAuth();
      return;
    }
    onBookService(
      serviceRecord.category.id,
      serviceRecord.problem.id,
      selectedTechnicianId
    );
  };

  return (
    <>
      {/* 1. Header: Back, Service Details Title, Favorite & Share */}
      <header className="sticky top-0 z-30 bg-[#F8F7F2]/95 backdrop-blur-md border-b border-[#087F5B]/10">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 h-14 sm:h-16 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
            <button
              type="button"
              onClick={onBack}
              aria-label="Go back"
              className="w-10 h-10 rounded-xl bg-white hover:bg-[#EAF6F0]/70 border border-[#087F5B]/15 text-[#17352B] flex items-center justify-center transition-colors shrink-0"
            >
              <ArrowLeft className="w-5 h-5" />
            </button>
            <h1 className="font-display text-lg sm:text-xl font-bold text-[#17352B] truncate">
              Service Details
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
              const active =
                activeTab === navItem.id ||
                (activeTab === 'service_details' && navItem.id === 'services');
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

          {/* Right Actions: Favorite & Share */}
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleToggleFavorite}
              aria-label={isFavorite ? 'Remove from favorites' : 'Save to favorites'}
              aria-pressed={isFavorite}
              disabled={!serviceRecord}
              className={`w-10 h-10 rounded-xl border flex items-center justify-center transition-colors disabled:opacity-40 ${
                isFavorite
                  ? 'bg-[#EAF6F0] border-[#087F5B] text-[#087F5B]'
                  : 'bg-white border-[#087F5B]/15 text-[#17352B] hover:bg-[#EAF6F0]/60'
              }`}
            >
              <Heart className={`w-[18px] h-[18px] ${isFavorite ? 'fill-[#087F5B]' : ''}`} />
            </button>

            <button
              type="button"
              onClick={() => void handleShareService()}
              aria-label="Share service"
              disabled={!serviceRecord}
              className="w-10 h-10 rounded-xl bg-white border border-[#087F5B]/15 text-[#17352B] hover:bg-[#EAF6F0]/60 flex items-center justify-center transition-colors disabled:opacity-40"
            >
              <Share2 className="w-[18px] h-[18px]" />
            </button>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1 max-w-5xl w-full mx-auto px-4 sm:px-6 pt-5 pb-[calc(6rem+env(safe-area-inset-bottom))] lg:py-8 lg:pb-12 overflow-x-hidden">
        {shareFeedback && (
          <div
            role="status"
            className="mb-4 px-4 py-2.5 rounded-xl bg-[#EAF6F0] border border-[#087F5B]/20 text-xs font-semibold text-[#17352B] flex items-center gap-2"
          >
            <CheckCircle2 className="w-4 h-4 text-[#087F5B] shrink-0" />
            <span>{shareFeedback}</span>
          </div>
        )}

        {isLoading ? (
          <div role="status" aria-label="Loading service details" className="space-y-5 animate-pulse">
            <div className="h-56 sm:h-64 rounded-3xl bg-[#EAF6F0]" />
            <div className="bg-white rounded-2xl border border-[#087F5B]/10 p-5 space-y-3">
              <div className="h-4 w-32 rounded bg-slate-200" />
              <div className="h-7 w-2/3 rounded bg-slate-200" />
              <div className="h-4 w-full rounded bg-slate-100" />
              <div className="h-4 w-4/5 rounded bg-slate-100" />
            </div>
            <div className="bg-white rounded-2xl border border-[#087F5B]/10 p-5 space-y-3">
              <div className="h-5 w-44 rounded bg-slate-200" />
              <div className="h-16 w-full rounded-xl bg-slate-100" />
            </div>
          </div>
        ) : !serviceRecord ? (
          <div className="bg-white rounded-3xl border border-[#087F5B]/12 p-8 sm:p-10 text-center shadow-2xs max-w-lg mx-auto my-6 space-y-4">
            <div className="w-12 h-12 rounded-2xl bg-[#EAF6F0] text-[#087F5B] flex items-center justify-center mx-auto">
              <AlertCircle className="w-6 h-6" />
            </div>
            <div className="space-y-1.5">
              <h2 className="font-display text-xl font-bold text-[#17352B]">
                Service Unavailable
              </h2>
              <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">
                This service is currently unavailable or could not be found in our home services catalog.
              </p>
            </div>
            <button
              type="button"
              onClick={onBrowseAllServices}
              className="px-5 py-2.5 rounded-xl bg-[#087F5B] hover:bg-[#066749] text-white text-xs sm:text-sm font-semibold min-h-[44px] inline-flex items-center justify-center transition-colors"
            >
              Browse All Services
            </button>
          </div>
        ) : (
          <div className="space-y-5 sm:space-y-6">
            {/* 2. Service Hero Section with Category-Specific 4:3 Illustration */}
            <section
              aria-label={`${serviceRecord.problem.name} visual overview`}
              className="rounded-3xl bg-gradient-to-br from-[#EAF6F0] via-[#E4F4EC] to-[#D8EFE2] border border-[#087F5B]/12 p-5 sm:p-7 overflow-hidden shadow-xs"
            >
              <div className="flex flex-col sm:flex-row items-center justify-between gap-5 sm:gap-8">
                <div className="flex flex-col items-center sm:items-start text-center sm:text-left gap-3 sm:flex-1 min-w-0">
                  <div className="flex items-center gap-3">
                    <CategoryIllustration
                      categoryId={serviceRecord.category.id}
                      className="w-12 h-12 sm:w-14 sm:h-14 shrink-0"
                    />
                    <span className="text-xs sm:text-sm font-semibold text-[#087F5B]">
                      {CATEGORY_DISPLAY_NAMES[serviceRecord.category.id]}
                    </span>
                  </div>

                  <p className="font-display text-lg sm:text-2xl font-bold text-[#17352B] leading-snug max-w-md">
                    {serviceRecord.category.tagline}
                  </p>
                </div>

                <div className="w-full max-w-[260px] sm:max-w-[290px] aspect-[4/3] shrink-0 rounded-2xl overflow-hidden flex items-center justify-center bg-[#EAF6F0]/40">
                  {heroImgFailed ? (
                    <HeroBannerVisual className="w-full h-full object-contain" />
                  ) : (
                    <img
                      src={SERVICE_HERO_IMAGES[serviceRecord.category.id]}
                      alt={`${CATEGORY_DISPLAY_NAMES[serviceRecord.category.id]} technician illustration for ${serviceRecord.problem.name}`}
                      referrerPolicy="no-referrer"
                      onError={() => setHeroImgFailed(true)}
                      className="w-full h-full object-contain select-none mix-blend-multiply [mask-image:radial-gradient(ellipse_92%_90%_at_50%_50%,black_72%,transparent_100%)]"
                    />
                  )}
                </div>
              </div>
            </section>

            {/* 3. Service Information */}
            <section
              aria-label="Service Information"
              className="bg-white rounded-2xl border border-[#087F5B]/10 p-5 sm:p-6 shadow-2xs space-y-4"
            >
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="space-y-1.5 min-w-0 flex-1">
                  <p className="text-xs font-semibold text-[#087F5B]">
                    {CATEGORY_DISPLAY_NAMES[serviceRecord.category.id]}
                  </p>
                  <h2 className="font-display text-2xl sm:text-3xl font-bold text-[#17352B] tracking-tight leading-tight break-words">
                    {serviceRecord.problem.name}
                  </h2>
                </div>

                {serviceAverageRating !== null && (
                  <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#17352B] bg-[#EAF6F0] px-3 py-1.5 rounded-xl tabular-nums shrink-0">
                    <Star className="w-3.5 h-3.5 text-amber-500 fill-amber-500 shrink-0" />
                    <span>{serviceAverageRating.toFixed(1)}</span>
                    <span className="text-slate-500 font-normal">
                      ({serviceReviews.length} review{serviceReviews.length === 1 ? '' : 's'})
                    </span>
                  </div>
                )}
              </div>

              <div className="space-y-2">
                <p className="text-sm text-slate-700 font-normal leading-relaxed">
                  {serviceRecord.problem.shortDescription}
                </p>
                <p className="text-xs sm:text-sm text-slate-500 font-normal leading-relaxed">
                  {serviceRecord.category.description}
                </p>
              </div>

              <div className="grid grid-cols-1 min-[385px]:grid-cols-2 gap-3.5 pt-1 items-stretch">
                <div className="h-full flex flex-col justify-between gap-3.5 p-4 sm:p-5 rounded-[18px] bg-[#EAF6F0] border border-[#087F5B]/12 shadow-2xs transition-colors">
                  <div className="w-10 h-10 rounded-xl bg-white text-[#087F5B] shadow-2xs flex items-center justify-center shrink-0">
                    <Clock className="w-5 h-5" />
                  </div>

                  <div className="space-y-1 min-w-0">
                    <p className="text-[10px] sm:text-[11px] font-semibold uppercase tracking-[0.07em] text-[#087F5B] leading-tight">
                      ESTIMATED DURATION
                    </p>
                    <p className="font-display text-[22px] sm:text-[26px] font-bold text-[#17352B] leading-tight tabular-nums tracking-tight break-words">
                      {durationParts.value}
                    </p>
                    <p className="text-xs sm:text-[13px] font-medium text-[#17352B]/75 leading-snug">
                      {durationParts.unit}
                    </p>
                  </div>
                </div>

                <div
                  aria-label="Pricing Model: Technician Quotation"
                  className="h-full flex flex-col justify-between gap-3.5 p-4 sm:p-5 rounded-[18px] bg-[#EEF5F4] border border-[#087F5B]/10 shadow-2xs transition-colors"
                >
                  <div className="w-10 h-10 rounded-xl bg-white text-[#087F5B] shadow-2xs flex items-center justify-center shrink-0">
                    <HandCoins className="w-5 h-5" />
                  </div>

                  <div className="space-y-1 min-w-0">
                    <p className="text-[10px] sm:text-[11px] font-semibold uppercase tracking-[0.07em] text-[#087F5B] leading-tight">
                      PRICING MODEL
                    </p>
                    <p className="font-display text-[22px] sm:text-[26px] font-bold text-[#17352B] leading-tight tracking-tight break-words">
                      Technician
                    </p>
                    <p className="text-xs sm:text-[13px] font-medium text-[#17352B]/75 leading-snug">
                      Quotation / Offer
                    </p>
                  </div>
                </div>
              </div>
            </section>

            {/* 4. What This Service Covers & Safety Info */}
            <section
              aria-label="Service Features"
              className="bg-white rounded-2xl border border-[#087F5B]/10 p-5 sm:p-6 shadow-2xs space-y-5"
            >
              <h2 className="font-display text-base sm:text-lg font-semibold text-[#17352B]">
                What This Service Covers
              </h2>

              <div className="space-y-3">
                <p className="text-xs font-semibold text-[#17352B]">
                  Included Inspection &amp; Repair Checks
                </p>
                <ul className="space-y-2.5">
                  {serviceRecord.problem.includedChecks.map((check) => (
                    <li
                      key={check}
                      className="flex items-start gap-2.5 text-xs sm:text-sm text-slate-700"
                    >
                      <CheckCircle2 className="w-4 h-4 text-[#087F5B] shrink-0 mt-[2px]" />
                      <span className="leading-relaxed min-w-0">{check}</span>
                    </li>
                  ))}
                </ul>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-4 border-t border-slate-100">
                <div className="flex items-start gap-3">
                  <span className="w-9 h-9 rounded-xl bg-[#EAF6F0] text-[#087F5B] flex items-center justify-center shrink-0 mt-0.5">
                    <Wrench className="w-4 h-4" />
                  </span>
                  <div className="min-w-0 space-y-0.5">
                    <p className="text-xs sm:text-sm font-semibold text-[#17352B]">
                      Problems Solved
                    </p>
                    <p className="text-xs text-slate-600 leading-relaxed">
                      {serviceRecord.problem.shortDescription}
                    </p>
                  </div>
                </div>

                <div className="flex items-start gap-3">
                  <span className="w-9 h-9 rounded-xl bg-[#EAF6F0] text-[#087F5B] flex items-center justify-center shrink-0 mt-0.5">
                    <Clock className="w-4 h-4" />
                  </span>
                  <div className="min-w-0 space-y-0.5">
                    <p className="text-xs sm:text-sm font-semibold text-[#17352B]">
                      Expected Duration
                    </p>
                    <p className="text-xs text-slate-600 leading-relaxed tabular-nums">
                      Most {serviceRecord.problem.name.toLowerCase()} visits complete within{' '}
                      {serviceRecord.problem.typicalDuration}.
                    </p>
                  </div>
                </div>
              </div>

              {safetyNotice && (
                <div className="p-3.5 sm:p-4 rounded-xl bg-amber-50/90 border border-amber-200/90 flex items-start gap-3 text-xs text-amber-950">
                  <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                  <div className="space-y-1 min-w-0">
                    <p className="font-semibold text-amber-950">
                      Important Booking &amp; Safety Information
                    </p>
                    <p className="leading-relaxed text-amber-900">{safetyNotice}</p>
                  </div>
                </div>
              )}
            </section>

            {/* 5. Available Professionals */}
            <section aria-label="Available Professionals" className="space-y-3.5">
              <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-1.5 sm:gap-3">
                <div className="min-w-0">
                  <h2 className="font-display text-base sm:text-lg font-semibold text-[#17352B]">
                    Available Professionals
                  </h2>
                  <p className="text-xs text-slate-500 mt-0.5 leading-relaxed">
                    Select a verified technician to prioritize, or leave unselected to notify all nearby specialists.
                  </p>
                </div>
                {matchingProfessionals.length > 0 && (
                  <span className="text-xs font-medium text-[#087F5B] tabular-nums shrink-0 sm:pt-0.5">
                    {matchingProfessionals.length} available
                  </span>
                )}
              </div>

              {matchingProfessionals.length === 0 ? (
                <div className="bg-white rounded-2xl border border-[#087F5B]/10 px-5 sm:px-6 py-7 text-center shadow-2xs flex flex-col items-center">
                  <div className="w-11 h-11 rounded-2xl bg-[#EAF6F0] text-[#087F5B] flex items-center justify-center mb-3">
                    <ShieldCheck className="w-5 h-5" />
                  </div>
                  <p className="text-sm font-semibold text-[#17352B]">
                    No verified professionals available right now.
                  </p>
                  <p className="text-xs text-slate-500 mt-1 max-w-md leading-relaxed">
                    You can still book this service below—your request stays active so verified specialists can send rate offers as soon as they come online.
                  </p>
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
                  {matchingProfessionals.map(({ tech, distanceKm }) => {
                    const isSelected = selectedTechnicianId === tech.id;
                    return (
                      <div
                        key={tech.id}
                        className={`bg-white rounded-2xl border p-4 sm:p-5 shadow-2xs transition-colors flex flex-col justify-between gap-4 ${
                          isSelected
                            ? 'border-[#087F5B] ring-1 ring-[#087F5B]/25 bg-[#EAF6F0]/25'
                            : 'border-[#087F5B]/10'
                        }`}
                      >
                        <div className="flex items-start gap-3 min-w-0">
                          <UserAvatar
                            name={tech.fullName}
                            imageUrl={tech.profilePicture}
                            size="md"
                          />
                          <div className="min-w-0 flex-1 space-y-1">
                            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                              <h3 className="text-sm font-bold text-[#17352B] break-words">
                                {tech.fullName}
                              </h3>
                              {tech.verificationStatus === 'verified' && (
                                <span className="inline-flex items-center gap-0.5 text-[11px] font-semibold text-[#087F5B] shrink-0">
                                  <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
                                  Verified
                                </span>
                              )}
                            </div>

                            <p className="text-xs text-slate-600 leading-relaxed line-clamp-2">
                              {tech.skills.slice(0, 3).join(' · ') ||
                                tech.categories.map((c) => CATEGORY_DISPLAY_NAMES[c]).join(' · ')}
                            </p>

                            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-slate-500 tabular-nums pt-0.5">
                              <span>
                                {tech.reviewCount > 0
                                  ? `${tech.rating.toFixed(1)} ★ (${tech.reviewCount})`
                                  : 'No reviews yet'}
                              </span>
                              <span aria-hidden="true">·</span>
                              <span
                                className={`capitalize font-medium ${
                                  tech.availability === 'online'
                                    ? 'text-[#087F5B]'
                                    : tech.availability === 'busy'
                                      ? 'text-amber-700'
                                      : 'text-slate-500'
                                }`}
                              >
                                {tech.availability}
                              </span>
                              {tech.experienceYears > 0 && (
                                <>
                                  <span aria-hidden="true">·</span>
                                  <span>{tech.experienceYears} yrs exp</span>
                                </>
                              )}
                              {typeof distanceKm === 'number' && (
                                <>
                                  <span aria-hidden="true">·</span>
                                  <span className="text-[#087F5B] font-semibold inline-flex items-center gap-0.5">
                                    <MapPin className="w-3 h-3 shrink-0" />
                                    {formatDistanceKm(distanceKm)}
                                  </span>
                                </>
                              )}
                            </div>
                          </div>
                        </div>

                        <div className="grid grid-cols-2 gap-2.5 pt-1">
                          <button
                            type="button"
                            onClick={() => onViewTechnicianProfile(tech)}
                            className="min-h-[44px] px-3 py-2 rounded-xl border border-[#087F5B]/20 hover:bg-[#EAF6F0]/60 text-xs font-semibold text-[#17352B] inline-flex items-center justify-center whitespace-nowrap transition-colors"
                          >
                            View Profile
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              setSelectedTechnicianId((prev) =>
                                prev === tech.id ? undefined : tech.id
                              )
                            }
                            aria-pressed={isSelected}
                            className={`min-h-[44px] px-3 py-2 rounded-xl text-xs font-semibold inline-flex items-center justify-center gap-1.5 whitespace-nowrap transition-colors ${
                              isSelected
                                ? 'bg-[#087F5B] text-white'
                                : 'bg-[#EAF6F0] hover:bg-[#D7EFE3] text-[#087F5B]'
                            }`}
                          >
                            {isSelected && <Check className="w-3.5 h-3.5 shrink-0" />}
                            <span>{isSelected ? 'Selected' : 'Select'}</span>
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>

            {/* 6. Booking Price & Quotation */}
            <section
              aria-label="Booking Price Information"
              className="bg-white rounded-2xl border border-[#087F5B]/10 p-5 sm:p-6 shadow-2xs space-y-4"
            >
              <div className="flex flex-col sm:flex-row sm:items-baseline justify-between gap-1">
                <h2 className="font-display text-base sm:text-lg font-semibold text-[#17352B]">
                  Booking Price &amp; Quotation
                </h2>
                <p className="text-xs sm:text-sm font-semibold text-[#087F5B]">
                  Rate Offered &amp; Agreed by You
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-stretch">
                <div className="h-full p-4 rounded-xl bg-[#EAF6F0]/55 border border-[#087F5B]/12 flex items-start gap-3">
                  <span className="w-8 h-8 rounded-lg bg-white text-[#087F5B] flex items-center justify-center shrink-0 mt-0.5">
                    <FileText className="w-4 h-4" />
                  </span>
                  <div className="space-y-1 min-w-0">
                    <p className="text-xs sm:text-sm font-semibold text-[#17352B]">
                      Technician Quotation
                    </p>
                    <p className="text-xs text-slate-600 leading-relaxed">
                      After you submit your request, nearby verified technicians send competitive PKR rate offers. You can accept or counter-offer before anyone dispatches.
                    </p>
                  </div>
                </div>

                <div className="h-full p-4 rounded-xl bg-[#F8F7F2] border border-[#087F5B]/10 flex items-start gap-3">
                  <span className="w-8 h-8 rounded-lg bg-white text-[#087F5B] flex items-center justify-center shrink-0 mt-0.5">
                    <ReceiptText className="w-4 h-4" />
                  </span>
                  <div className="space-y-1 min-w-0">
                    <p className="text-xs sm:text-sm font-semibold text-[#17352B]">
                      Estimated On-Site Parts &amp; Labour
                    </p>
                    <p className="text-xs text-slate-600 leading-relaxed">
                      If additional parts or repairs are discovered during inspection, an itemized PKR estimate is shared for your approval before work begins.
                    </p>
                  </div>
                </div>
              </div>
            </section>

            {/* 7. Book This Service — Slide-to-Book */}
            <section
              aria-label="Book Service Action"
              className="bg-white rounded-2xl border border-[#087F5B]/15 p-4 sm:p-5 shadow-xs space-y-4"
            >
              <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1 sm:gap-4 min-w-0">
                <div className="min-w-0 space-y-0.5">
                  <p className="text-xs font-medium text-slate-500">
                    {selectedProfessional
                      ? 'Preferred Professional Selected'
                      : 'Matching Mode'}
                  </p>
                  <p className="text-sm font-semibold text-[#17352B] leading-snug break-words">
                    {selectedProfessional
                      ? `${selectedProfessional.fullName} · ${selectedProfessional.area}`
                      : 'Notify nearby verified specialists'}
                  </p>
                </div>

                <p className="text-xs font-medium text-[#087F5B] shrink-0">
                  {serviceRecord.problem.name}
                </p>
              </div>

              <SlideToBookButton
                label="Swipe to Book This Service"
                onComplete={handleBookClick}
              />
            </section>
          </div>
        )}
      </main>
    </>
  );
};
