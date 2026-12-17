import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  Briefcase,
  Calendar,
  Car,
  Check,
  CheckCircle2,
  Clock,
  Home,
  Info,
  MessageSquare,
  MinusCircle,
  ReceiptText,
  RefreshCw,
  ShieldCheck,
  Star,
  UserCheck,
  Wrench,
  X,
} from 'lucide-react';
import { UserAvatar } from '../components/UserAvatar';
import { useAuth } from '../context/AuthContext';
import { formatPKR, HOME_SERVICE_CATEGORIES } from '../data/servicesCatalog';
import {
  Customer,
  CustomerTab,
  JobAssignment,
  ServiceCategoryId,
  Technician,
} from '../types/fixnow';
import {
  calculateHaversineKm,
  estimateTravelMinutes,
  formatDistanceKm,
} from '../utils/geo';

interface QuotationDetailsScreenProps {
  bookingId: string | null;
  technicianId: string | null;
  quotationId: string | null;
  activeTab: CustomerTab;
  onNavigateTab: (tab: CustomerTab) => void;
  onBack: () => void;
  onAcceptedOffer: (bookingId: string) => void;
  onViewBookings: () => void;
  onViewTechnicianProfile?: (technician: Technician) => void;
  onProceedToAcceptOffer?: () => void;
}

type OptionalQuotationMeta = JobAssignment & {
  validityPeriod?: string;
  validUntil?: string;
  estimatedDuration?: string;
  expectedArrival?: string;
  partsIncluded?: string;
  exclusions?: string;
};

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

function formatSubmissionTimestamp(iso?: string): string {
  if (!iso) return 'Not provided';
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return 'Not provided';
  const datePart = dt.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
  const timePart = dt.toLocaleTimeString('en-US', {
    hour: 'numeric',
    minute: '2-digit',
  });
  return `${datePart} • ${timePart}`;
}

function getQuotationStatusMeta(quotation: JobAssignment): {
  label: string;
  tone: 'emerald' | 'amber' | 'slate' | 'rose';
} {
  if (quotation.status === 'accepted') {
    return { label: 'Offer Accepted', tone: 'emerald' };
  }
  if (quotation.status === 'completed') {
    return { label: 'Service Completed', tone: 'emerald' };
  }
  if (quotation.status === 'rejected') {
    return { label: 'Offer Declined', tone: 'rose' };
  }
  if (
    quotation.status === 'rate_offered' &&
    quotation.negotiationStatus === 'customer_countered'
  ) {
    return { label: 'Counter-Offer Sent', tone: 'amber' };
  }
  if (quotation.status === 'rate_offered') {
    return { label: 'Quotation Active', tone: 'emerald' };
  }
  return { label: 'Awaiting Quotation', tone: 'slate' };
}

export const QuotationDetailsScreen: React.FC<QuotationDetailsScreenProps> = ({
  bookingId,
  technicianId,
  quotationId,
  activeTab,
  onNavigateTab,
  onBack,
  onAcceptedOffer,
  onViewBookings,
  onViewTechnicianProfile,
  onProceedToAcceptOffer,
}) => {
  const {
    currentUser,
    dbState,
    refreshState,
    selectTechnicianOffer,
    counterOfferTechnicianRate,
  } = useAuth();
  const customer = currentUser as Customer | null;

  const [isInitialLoading, setIsInitialLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  // Counter-offer UI state
  const [showCounterForm, setShowCounterForm] = useState(false);
  const [counterRateInput, setCounterRateInput] = useState('');
  const [counterNoteInput, setCounterNoteInput] = useState('');
  const [counterSubmitting, setCounterSubmitting] = useState(false);
  const [counterFieldError, setCounterFieldError] = useState<string | null>(null);

  // Acceptance confirmation modal state
  const [confirmAcceptOpen, setConfirmAcceptOpen] = useState(false);
  const [acceptSubmitting, setAcceptSubmitting] = useState(false);

  const [actionError, setActionError] = useState<string | null>(null);
  const [actionSuccess, setActionSuccess] = useState<string | null>(null);

  const counterInputRef = useRef<HTMLInputElement | null>(null);
  const counterSectionRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    setIsInitialLoading(true);
    const timer = window.setTimeout(() => setIsInitialLoading(false), 90);
    return () => window.clearTimeout(timer);
  }, [bookingId, quotationId, technicianId]);

  // Retrieve booking belonging strictly to the authenticated customer
  const bookingRecord = useMemo(() => {
    if (!bookingId || !customer || customer.role !== 'customer') return null;
    return (
      dbState.requests.find(
        (req) => req.id === bookingId && req.customerId === customer.id
      ) ?? null
    );
  }, [bookingId, customer, dbState.requests]);

  // Retrieve exact quotation assignment record
  const quotation = useMemo<OptionalQuotationMeta | null>(() => {
    if (!bookingRecord || !quotationId) return null;
    return (
      (dbState.assignments.find(
        (asn) =>
          asn.id === quotationId &&
          asn.requestId === bookingRecord.id &&
          (!technicianId || asn.technicianId === technicianId)
      ) as OptionalQuotationMeta | undefined) ?? null
    );
  }, [bookingRecord, dbState.assignments, quotationId, technicianId]);

  // Retrieve actual technician profile
  const technician = useMemo(() => {
    const resolvedTechId = technicianId || quotation?.technicianId;
    if (!resolvedTechId) return null;
    return (
      dbState.users.find(
        (u): u is Technician => u.id === resolvedTechId && u.role === 'technician'
      ) ?? null
    );
  }, [dbState.users, quotation?.technicianId, technicianId]);

  // Resolve matching service catalog entry for work details & typical duration
  const serviceProblem = useMemo(() => {
    if (!bookingRecord) return null;
    const category = HOME_SERVICE_CATEGORIES.find(
      (c) => c.id === bookingRecord.categoryId
    );
    return (
      category?.problems.find(
        (p) =>
          p.id === bookingRecord.problemId ||
          p.name.toLowerCase() === bookingRecord.problemName.toLowerCase()
      ) ?? null
    );
  }, [bookingRecord]);

  // Live GPS travel estimate when both locations exist
  const distanceInfo = useMemo(() => {
    const refLocation = bookingRecord?.location ?? customer?.location;
    if (!refLocation || !technician?.location) return null;
    const km = calculateHaversineKm(refLocation, technician.location);
    return {
      km,
      minutes: estimateTravelMinutes(km),
    };
  }, [bookingRecord?.location, customer?.location, technician?.location]);

  // Resolve customer service address cleanly without modifying it
  const resolvedAddress = useMemo(() => {
    if (!bookingRecord) {
      return { label: 'Saved Address', fullAddress: 'Not provided', areaCity: '' };
    }

    const matchedSaved = customer?.savedAddresses?.find(
      (addr) =>
        (bookingRecord.addressLine &&
          addr.houseOrApartment.toLowerCase() ===
            bookingRecord.addressLine.toLowerCase()) ||
        (bookingRecord.addressLine &&
          addr.fullAddressLine.toLowerCase() ===
            bookingRecord.addressLine.toLowerCase())
    );

    const label =
      bookingRecord.addressLabel?.trim() ||
      matchedSaved?.label ||
      'Saved Address';

    const streetOrHouse = bookingRecord.addressLine?.trim() || '';
    const areaCity = bookingRecord.area?.trim() || '';

    let fullAddress = '';
    if (streetOrHouse && areaCity) {
      fullAddress = streetOrHouse.toLowerCase().includes(areaCity.toLowerCase())
        ? streetOrHouse
        : `${streetOrHouse}, ${areaCity}`;
    } else {
      fullAddress = streetOrHouse || areaCity || 'Not provided';
    }

    return { label, fullAddress, areaCity };
  }, [bookingRecord, customer?.savedAddresses]);

  const professionalCategoryLabel = useMemo(() => {
    if (technician && technician.categories.length > 0) {
      return technician.categories
        .map((c) => CATEGORY_TECHNICIAN_TITLES[c])
        .join(' · ');
    }
    if (bookingRecord) {
      return CATEGORY_TECHNICIAN_TITLES[bookingRecord.categoryId];
    }
    return 'Home Repair Technician';
  }, [bookingRecord, technician]);

  const quotationStatusMeta = useMemo(
    () => (quotation ? getQuotationStatusMeta(quotation) : null),
    [quotation]
  );

  const canModifyOffer =
    Boolean(bookingRecord && quotation) &&
    bookingRecord?.status === 'searching' &&
    !bookingRecord?.assignedTechnicianId &&
    quotation?.status === 'rate_offered';

  const handleRefresh = async () => {
    setRefreshing(true);
    try {
      await refreshState();
    } finally {
      window.setTimeout(() => setRefreshing(false), 280);
    }
  };

  const handleOpenCounterOffer = () => {
    setActionError(null);
    setCounterFieldError(null);
    setShowCounterForm(true);
    window.setTimeout(() => {
      counterSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      counterInputRef.current?.focus();
    }, 60);
  };

  const handleSendCounterOffer = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!bookingRecord || !quotation || counterSubmitting) return;

    setActionError(null);
    setActionSuccess(null);
    setCounterFieldError(null);

    const raw = counterRateInput.trim();
    if (!raw) {
      setCounterFieldError('Please enter your proposed counter-offer amount in PKR.');
      return;
    }

    const parsed = Number(raw);
    if (!Number.isFinite(parsed) || Number.isNaN(parsed)) {
      setCounterFieldError('Counter-offer amount must be a valid number.');
      return;
    }

    if (parsed <= 0) {
      setCounterFieldError('Counter-offer amount must be greater than zero.');
      return;
    }

    const roundedAmount = Math.round(parsed);
    if (roundedAmount <= 0) {
      setCounterFieldError('Counter-offer amount must be at least PKR 1.');
      return;
    }

    setCounterSubmitting(true);
    try {
      const res = await counterOfferTechnicianRate(
        bookingRecord.id,
        quotation.id,
        roundedAmount,
        counterNoteInput.trim() || undefined
      );

      if (res.error) {
        setCounterFieldError(res.error);
        return;
      }

      setShowCounterForm(false);
      setCounterRateInput('');
      setCounterNoteInput('');
      setActionSuccess(
        `Counter-offer of PKR ${roundedAmount.toLocaleString('en-PK')} sent to ${
          technician?.fullName || quotation.technicianName
        }. The original quotation remains preserved until they respond.`
      );
    } finally {
      setCounterSubmitting(false);
    }
  };

  const handleConfirmAcceptOffer = async () => {
    if (!bookingRecord || !quotation || acceptSubmitting) return;
    setActionError(null);
    setActionSuccess(null);
    setAcceptSubmitting(true);

    try {
      const res = await selectTechnicianOffer(bookingRecord.id, quotation.id);
      if (res.error) {
        setActionError(res.error);
        setConfirmAcceptOpen(false);
        return;
      }

      setConfirmAcceptOpen(false);
      onAcceptedOffer(bookingRecord.id);
    } finally {
      setAcceptSubmitting(false);
    }
  };

  const technicianDisplayName =
    technician?.fullName || quotation?.technicianName || 'Technician';
  const isVerified = technician?.verificationStatus === 'verified';

  const hasValidOfferPrice =
    typeof quotation?.offeredRate === 'number' &&
    Number.isFinite(quotation.offeredRate) &&
    quotation.offeredRate > 0;

  const validityLabel = quotation?.validityPeriod
    ? quotation.validityPeriod
    : quotation?.validUntil
      ? `Valid until ${formatSubmissionTimestamp(quotation.validUntil)}`
      : null;

  const estimatedDurationDisplay =
    quotation?.estimatedDuration?.trim() ||
    serviceProblem?.typicalDuration ||
    'Not provided';

  const expectedArrivalDisplay =
    quotation?.expectedArrival?.trim() ||
    (distanceInfo
      ? `~${distanceInfo.minutes} min (${formatDistanceKm(distanceInfo.km)})`
      : 'Not provided');

  return (
    <>
      {/* 1. Header */}
      <header className="sticky top-0 z-30 fixnow-glass-bar border-b">
        <div className="max-w-4xl mx-auto px-4 sm:px-6 h-14 sm:h-16 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={onBack}
              aria-label="Back to technician quotations"
              className="w-10 h-10 rounded-xl bg-white/75 hover:bg-[#DCFCE7] border border-white/70 text-[#143321] flex items-center justify-center transition-colors shrink-0"
            >
              <ArrowLeft className="w-5 h-5" />
            </button>
            <h1 className="font-display text-lg sm:text-xl font-bold text-[#143321] leading-tight truncate">
              Offer Details
            </h1>
          </div>

          <div className="flex items-center gap-3 shrink-0">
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
                  (activeTab === 'quotation_details' && navItem.id === 'requests');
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

            <button
              type="button"
              onClick={handleRefresh}
              aria-label="Refresh offer status"
              title="Refresh offer status"
              className="w-9 h-9 rounded-xl bg-white/75 hover:bg-[#DCFCE7] border border-white/70 text-[#16803C] flex items-center justify-center transition-colors"
            >
              <RefreshCw className={`w-4 h-4 ${refreshing ? 'animate-spin' : ''}`} />
            </button>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1 max-w-3xl w-full mx-auto px-4 sm:px-6 pt-4 sm:pt-6 pb-[calc(6.75rem+env(safe-area-inset-bottom))] lg:pb-12 overflow-x-hidden">
        {isInitialLoading ? (
          <div
            aria-label="Loading offer details"
            className="space-y-4 animate-pulse"
          >
            <div className="fixnow-glass-card rounded-3xl p-5 h-32" />
            <div className="fixnow-mint-glass rounded-3xl p-5 h-36" />
            <div className="grid grid-cols-2 gap-3">
              <div className="fixnow-mint-glass rounded-2xl h-20" />
              <div className="fixnow-mint-glass rounded-2xl h-20" />
            </div>
            <div className="fixnow-glass-card rounded-3xl p-5 h-48" />
          </div>
        ) : !customer || customer.role !== 'customer' ? (
          <section
            role="alert"
            className="fixnow-glass-card rounded-3xl border-red-200/80 p-6 sm:p-8 text-center space-y-4 mt-4"
          >
            <div className="w-12 h-12 rounded-full bg-red-50 text-red-600 flex items-center justify-center mx-auto">
              <AlertCircle className="w-6 h-6" />
            </div>
            <div className="space-y-1.5">
              <h2 className="font-display text-lg sm:text-xl font-bold text-[#143321]">
                Customer Authorization Required
              </h2>
              <p className="text-sm text-slate-600">
                Please sign in with your customer account to view quotation details.
              </p>
            </div>
          </section>
        ) : !bookingRecord || !quotation ? (
          <section
            role="alert"
            className="fixnow-glass-card rounded-3xl border-red-200/80 p-6 sm:p-8 text-center space-y-4 mt-4"
          >
            <div className="w-12 h-12 rounded-full bg-red-50 text-red-600 flex items-center justify-center mx-auto">
              <AlertCircle className="w-6 h-6" />
            </div>
            <div className="space-y-1.5">
              <h2 className="font-display text-lg sm:text-xl font-bold text-[#143321]">
                Quotation Not Available
              </h2>
              <p className="text-sm text-slate-600">
                We could not retrieve this technician offer for your booking. It may have expired or been closed.
              </p>
            </div>
            <div className="flex flex-col sm:flex-row gap-3">
              <button
                type="button"
                onClick={onBack}
                className="w-full sm:flex-1 min-h-[46px] px-5 py-2.5 rounded-full bg-[#16803C] hover:bg-[#11662F] text-white text-sm font-semibold transition-colors"
              >
                Back to Quotations
              </button>
              <button
                type="button"
                onClick={onViewBookings}
                className="w-full sm:flex-1 min-h-[46px] px-5 py-2.5 rounded-full border-[1.5px] border-[#16803C] bg-white hover:bg-[#DCFCE7] text-[#0D3B20] text-sm font-semibold transition-colors"
              >
                View My Bookings
              </button>
            </div>
          </section>
        ) : (
          <div className="space-y-4 sm:space-y-5">
            {actionError && (
              <div
                role="alert"
                className="p-3.5 rounded-2xl bg-red-50 border border-red-200 text-xs sm:text-sm text-red-800 flex items-start gap-2.5"
              >
                <AlertCircle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
                <span>{actionError}</span>
              </div>
            )}

            {actionSuccess && (
              <div
                role="status"
                className="p-3.5 rounded-2xl fixnow-mint-glass text-xs sm:text-sm font-medium text-[#143321] flex items-start gap-2.5"
              >
                <CheckCircle2 className="w-4 h-4 text-[#16803C] shrink-0 mt-0.5" />
                <span>{actionSuccess}</span>
              </div>
            )}

            {/* 2. TECHNICIAN PROFILE CARD */}
            <section
              aria-label="Technician Profile"
              className="fixnow-glass-card rounded-3xl p-4 sm:p-5"
            >
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-start gap-3 sm:gap-4 min-w-0 flex-1">
                  <div className="relative shrink-0">
                    <UserAvatar
                      name={technicianDisplayName}
                      imageUrl={technician?.profilePicture}
                      size="lg"
                    />
                    {isVerified && (
                      <span
                        title="Verified Technician"
                        className="absolute -bottom-0.5 -right-0.5 w-5 h-5 rounded-full bg-[#22B14C] border-2 border-white text-white flex items-center justify-center shadow-2xs"
                      >
                        <Check className="w-3 h-3 stroke-[3]" />
                      </span>
                    )}
                  </div>

                  <div className="min-w-0 flex-1 space-y-1.5">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="min-w-0 flex-1 space-y-1">
                        <h2 className="font-display text-base sm:text-lg font-bold text-[#143321] leading-snug break-words">
                          {technicianDisplayName}
                        </h2>

                        {isVerified && (
                          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-[#ECFDF3] text-[#16803C] text-[11px] font-semibold">
                            <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
                            <span>Verified Technician</span>
                          </span>
                        )}
                      </div>

                      {technician && onViewTechnicianProfile && (
                        <button
                          type="button"
                          onClick={() => onViewTechnicianProfile(technician)}
                          className="shrink-0 min-h-[36px] px-2.5 sm:px-3 py-1.5 rounded-xl border-[1.5px] border-[#16803C] bg-white hover:bg-[#DCFCE7] text-[#0D3B20] text-[11px] sm:text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap transition-colors"
                        >
                          <UserCheck className="w-3.5 h-3.5 shrink-0" />
                          <span>View Profile</span>
                        </button>
                      )}
                    </div>

                    <p className="text-xs sm:text-[13px] font-medium text-slate-600">
                      {professionalCategoryLabel}
                    </p>

                    <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-slate-600 tabular-nums pt-0.5">
                      {technician && technician.reviewCount > 0 ? (
                        <span className="inline-flex items-center gap-1 font-semibold text-[#143321]">
                          <Star className="w-3.5 h-3.5 text-amber-500 fill-amber-500 shrink-0" />
                          <span>{technician.rating.toFixed(1)}</span>
                          <span className="text-slate-500 font-normal">
                            ({technician.reviewCount} review
                            {technician.reviewCount === 1 ? '' : 's'})
                          </span>
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-slate-500">
                          <Star className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                          <span>No reviews yet</span>
                        </span>
                      )}

                      {technician && technician.experienceYears > 0 && (
                        <>
                          <span aria-hidden="true" className="text-slate-300">
                            |
                          </span>
                          <span className="inline-flex items-center gap-1 text-slate-700 font-medium">
                            <Briefcase className="w-3.5 h-3.5 text-[#16803C] shrink-0" />
                            <span>
                              {technician.experienceYears} yr
                              {technician.experienceYears === 1 ? '' : 's'} experience
                            </span>
                          </span>
                        </>
                      )}

                      {technician && technician.completedJobsCount > 0 && (
                        <>
                          <span aria-hidden="true" className="text-slate-300">
                            |
                          </span>
                          <span className="inline-flex items-center gap-1 text-slate-700 font-medium">
                            <CheckCircle2 className="w-3.5 h-3.5 text-[#16803C] shrink-0" />
                            <span>
                              {technician.completedJobsCount} completed job
                              {technician.completedJobsCount === 1 ? '' : 's'}
                            </span>
                          </span>
                        </>
                      )}
                    </div>
                  </div>
                </div>
              </div>
            </section>

            {/* 3. QUOTATION PRICE CARD */}
            <section
              aria-label="Technician's Quotation"
              className="rounded-3xl fixnow-mint-glass p-4 sm:p-5 space-y-3.5"
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <ReceiptText className="w-5 h-5 text-[#16803C] shrink-0" />
                  <h2 className="font-display text-sm sm:text-base font-bold text-[#143321] truncate">
                    Technician&apos;s <span className="text-[#16803C]">Quotation</span>
                  </h2>
                </div>

                {quotationStatusMeta && (
                  <span
                    className={`px-2.5 py-1 rounded-full text-[11px] font-semibold whitespace-nowrap shrink-0 ${
                      quotationStatusMeta.tone === 'emerald'
                        ? 'bg-[#D1FADF] text-[#16803C]'
                        : quotationStatusMeta.tone === 'amber'
                          ? 'bg-amber-100 text-amber-900'
                          : quotationStatusMeta.tone === 'rose'
                            ? 'bg-rose-100 text-rose-800'
                            : 'bg-white text-slate-700'
                    }`}
                  >
                    {quotationStatusMeta.label}
                  </span>
                )}
              </div>

              <div className="grid grid-cols-1 min-[390px]:grid-cols-12 items-start min-[390px]:items-center gap-3 pt-0.5">
                <div className="min-[390px]:col-span-6 space-y-1.5">
                  <p className="font-display text-2xl sm:text-[30px] font-bold text-[#143321] tabular-nums leading-none">
                    {hasValidOfferPrice
                      ? `PKR ${(quotation.offeredRate as number).toLocaleString('en-PK')}`
                      : 'Not provided'}
                  </p>

                  {validityLabel && (
                    <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-[#D1FADF] text-[#16803C] text-[11px] font-semibold">
                      <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                      <span>{validityLabel}</span>
                    </span>
                  )}
                </div>

                <div className="min-[390px]:col-span-6 pt-2.5 min-[390px]:pt-0 min-[390px]:pl-4 border-t min-[390px]:border-t-0 min-[390px]:border-l border-[#16803C]/15 flex items-start gap-2.5">
                  <span className="w-8 h-8 rounded-xl bg-white/80 text-[#16803C] flex items-center justify-center shrink-0">
                    <Calendar className="w-4 h-4" />
                  </span>
                  <div className="min-w-0">
                    <p className="text-[11px] font-medium text-slate-600">Submitted On</p>
                    <p className="text-xs sm:text-[13px] font-semibold text-[#143321] tabular-nums break-words">
                      {formatSubmissionTimestamp(
                        quotation.respondedAt || quotation.assignedAt
                      )}
                    </p>
                  </div>
                </div>
              </div>

              {/* Active Customer Counter-Offer & Negotiation History */}
              {quotation.negotiationStatus === 'customer_countered' &&
                typeof quotation.customerCounterRate === 'number' && (
                  <div className="rounded-2xl bg-amber-50 border border-amber-200/90 px-3.5 py-2.5 space-y-1">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                      <span className="font-semibold text-amber-950">
                        Your Counter-Offer:{' '}
                        <span className="tabular-nums font-bold">
                          PKR {quotation.customerCounterRate.toLocaleString('en-PK')}
                        </span>
                      </span>
                      <span className="text-[11px] font-medium text-amber-800">
                        Awaiting technician response
                      </span>
                    </div>
                    {quotation.customerCounterNote && (
                      <p className="text-[11px] text-amber-900">
                        Note: &ldquo;{quotation.customerCounterNote}&rdquo;
                      </p>
                    )}
                  </div>
                )}

              {quotation.negotiationHistory && quotation.negotiationHistory.length > 1 && (
                <div className="pt-2 border-t border-[#16803C]/12 space-y-1.5">
                  <p className="text-[11px] font-semibold text-[#143321]">
                    Negotiation Timeline
                  </p>
                  <div className="space-y-1">
                    {quotation.negotiationHistory.map((entry, idx) => (
                      <div
                        key={`${entry.timestamp}-${idx}`}
                        className="rounded-xl bg-white/80 border border-[#16803C]/10 px-3 py-1.5 text-[11px] sm:text-xs flex flex-wrap items-center justify-between gap-1.5"
                      >
                        <span className="text-slate-700">
                          <strong className="text-[#143321]">
                            {entry.sender === 'technician'
                              ? technicianDisplayName
                              : 'You'}
                          </strong>{' '}
                          offered{' '}
                          <strong className="text-[#16803C] tabular-nums">
                            {formatPKR(entry.rate)}
                          </strong>
                          {entry.note ? ` — "${entry.note}"` : ''}
                        </span>
                        <span className="text-[10px] text-slate-400 tabular-nums">
                          {new Date(entry.timestamp).toLocaleTimeString([], {
                            hour: '2-digit',
                            minute: '2-digit',
                          })}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </section>

            {/* 4. SERVICE ESTIMATION */}
            <section
              aria-label="Service Estimation"
              className="grid grid-cols-1 min-[360px]:grid-cols-2 gap-2.5 sm:gap-3"
            >
              <div className="rounded-2xl fixnow-mint-glass p-2.5 sm:p-3.5 flex items-center gap-2 sm:gap-3">
                <span className="w-9 h-9 sm:w-10 sm:h-10 rounded-full bg-white/80 text-[#16803C] flex items-center justify-center shrink-0 shadow-2xs">
                  <Clock className="w-4 h-4 sm:w-5 sm:h-5" />
                </span>
                <div className="min-w-0">
                  <p className="text-[11px] font-medium text-slate-600 leading-tight">
                    Estimated Duration
                  </p>
                  <p className="font-display text-xs sm:text-sm font-bold text-[#143321] mt-0.5 leading-snug break-words tabular-nums">
                    {estimatedDurationDisplay}
                  </p>
                </div>
              </div>

              <div className="rounded-2xl fixnow-mint-glass p-2.5 sm:p-3.5 flex items-center gap-2 sm:gap-3">
                <span className="w-9 h-9 sm:w-10 sm:h-10 rounded-full bg-white/80 text-[#16803C] flex items-center justify-center shrink-0 shadow-2xs">
                  <Car className="w-4 h-4 sm:w-5 sm:h-5" />
                </span>
                <div className="min-w-0">
                  <p className="text-[11px] font-medium text-slate-600 leading-tight">
                    Expected Arrival
                  </p>
                  <p className="font-display text-xs sm:text-sm font-bold text-[#143321] mt-0.5 leading-snug break-words tabular-nums">
                    {expectedArrivalDisplay}
                  </p>
                </div>
              </div>
            </section>

            {/* 5. WORK DETAILS */}
            <section
              aria-label="Service and Work Details"
              className="fixnow-glass-card rounded-3xl p-4 sm:p-5 space-y-3.5"
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <Wrench className="w-[18px] h-[18px] text-[#16803C] shrink-0" />
                  <h2 className="font-display text-sm sm:text-base font-bold text-[#143321] truncate">
                    Service &amp; Work Details
                  </h2>
                </div>
                <span className="font-mono text-[11px] font-semibold text-[#16803C] tabular-nums shrink-0">
                  #{bookingRecord.id}
                </span>
              </div>

              <div className="space-y-1 text-xs sm:text-sm">
                <p className="text-slate-600">
                  <span className="font-semibold text-[#143321]">Service Category:</span>{' '}
                  {CATEGORY_DISPLAY_NAMES[bookingRecord.categoryId]}
                </p>
                <p className="text-slate-600">
                  <span className="font-semibold text-[#143321]">Service Name:</span>{' '}
                  {bookingRecord.problemName}
                </p>
              </div>

              {serviceProblem && serviceProblem.includedChecks.length > 0 && (
                <div className="pt-2.5 border-t border-slate-100 space-y-2">
                  <p className="text-xs font-semibold text-[#143321]">
                    Work Included
                  </p>
                  <ul className="space-y-1.5">
                    {serviceProblem.includedChecks.map((item) => (
                      <li
                        key={item}
                        className="flex items-start gap-2 text-xs sm:text-[13px] text-slate-700 leading-snug"
                      >
                        <CheckCircle2 className="w-4 h-4 text-[#22B14C] shrink-0 mt-0.5" />
                        <span>{item}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {(quotation.partsIncluded ||
                quotation.offerNote ||
                quotation.exclusions ||
                serviceProblem?.safetyNote) && (
                <div className="pt-2.5 border-t border-slate-100 space-y-2 text-xs sm:text-[13px]">
                  {quotation.partsIncluded && (
                    <div className="flex items-start gap-2 text-slate-700">
                      <Info className="w-4 h-4 text-[#16803C] shrink-0 mt-0.5" />
                      <p>
                        <span className="font-semibold text-[#143321]">
                          Parts &amp; Materials:
                        </span>{' '}
                        {quotation.partsIncluded}
                      </p>
                    </div>
                  )}

                  {quotation.offerNote && (
                    <div className="flex items-start gap-2 text-slate-700">
                      <Info className="w-4 h-4 text-[#16803C] shrink-0 mt-0.5" />
                      <p>
                        <span className="font-semibold text-[#143321]">
                          Technician Conditions:
                        </span>{' '}
                        {quotation.offerNote}
                      </p>
                    </div>
                  )}

                  {quotation.exclusions && (
                    <div className="flex items-start gap-2 text-slate-700">
                      <MinusCircle className="w-4 h-4 text-slate-400 shrink-0 mt-0.5" />
                      <p>
                        <span className="font-semibold text-[#143321]">Exclusions:</span>{' '}
                        {quotation.exclusions}
                      </p>
                    </div>
                  )}

                  {serviceProblem?.safetyNote && (
                    <div className="flex items-start gap-2 text-slate-600">
                      <Info className="w-4 h-4 text-[#16803C] shrink-0 mt-0.5" />
                      <p>
                        <span className="font-semibold text-[#143321]">Note:</span>{' '}
                        {serviceProblem.safetyNote}
                      </p>
                    </div>
                  )}
                </div>
              )}
            </section>

            {/* 6. CUSTOMER LOCATION (Compact Address Card — No Map, No Address Editing) */}
            <section
              aria-label="Service Address"
              className="fixnow-glass-card rounded-3xl p-4 flex items-start gap-3"
            >
              <span className="w-10 h-10 rounded-xl bg-[#ECFDF3] text-[#16803C] flex items-center justify-center shrink-0 mt-0.5">
                <Home className="w-5 h-5" />
              </span>
              <div className="min-w-0 flex-1 space-y-0.5">
                <p className="text-xs font-bold text-[#16803C]">Service Address</p>
                <p className="text-xs sm:text-sm font-bold text-[#143321] leading-snug">
                  {resolvedAddress.label}
                </p>
                <p className="text-xs sm:text-[13px] text-slate-600 leading-snug break-words">
                  {resolvedAddress.fullAddress}
                </p>
                {bookingRecord.locationInstructions && (
                  <p className="text-[11px] text-slate-500 pt-0.5 break-words">
                    Instructions: {bookingRecord.locationInstructions}
                  </p>
                )}
              </div>
            </section>

            {/* 7. CUSTOMER ACTIONS */}
            {canModifyOffer ? (
              <section aria-label="Offer Decision Actions" className="space-y-3 pt-1">
                {showCounterForm && (
                  <div
                    ref={counterSectionRef}
                    className="fixnow-glass-card rounded-3xl border-[#16803C]/30 p-4 sm:p-5 space-y-3.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div>
                        <h3 className="font-display text-sm sm:text-base font-bold text-[#143321]">
                          Make a Counter Offer
                        </h3>
                        <p className="text-[11px] sm:text-xs text-slate-500 mt-0.5">
                          Propose a PKR rate. The technician can accept, decline, or send a new quote.
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setShowCounterForm(false);
                          setCounterFieldError(null);
                        }}
                        aria-label="Close counter-offer form"
                        className="w-8 h-8 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 flex items-center justify-center shrink-0"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    </div>

                    {counterFieldError && (
                      <div
                        role="alert"
                        className="p-2.5 rounded-xl bg-red-50 border border-red-200 text-xs text-red-800 flex items-start gap-2"
                      >
                        <AlertCircle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
                        <span>{counterFieldError}</span>
                      </div>
                    )}

                    <form onSubmit={handleSendCounterOffer} noValidate className="space-y-3">
                      <div>
                        <label
                          htmlFor="offer-counter-amount"
                          className="block text-xs font-semibold text-[#143321] mb-1"
                        >
                          Proposed Amount (PKR)
                        </label>
                        <div className="relative">
                          <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-xs font-bold text-[#16803C] pointer-events-none">
                            PKR
                          </span>
                          <input
                            ref={counterInputRef}
                            id="offer-counter-amount"
                            type="number"
                            inputMode="numeric"
                            min={1}
                            step={1}
                            value={counterRateInput}
                            onChange={(e) => {
                              setCounterRateInput(e.target.value);
                              if (counterFieldError) setCounterFieldError(null);
                            }}
                            placeholder="e.g. 3000"
                            className="w-full h-11 pl-12 pr-3.5 rounded-xl fixnow-glass-input text-sm font-semibold text-[#143321] tabular-nums focus:outline-none focus:ring-2 focus:ring-[#16803C]"
                          />
                        </div>
                      </div>

                      <div>
                        <label
                          htmlFor="offer-counter-note"
                          className="block text-xs font-semibold text-[#143321] mb-1"
                        >
                          Note for Technician (Optional)
                        </label>
                        <input
                          id="offer-counter-note"
                          type="text"
                          value={counterNoteInput}
                          onChange={(e) => setCounterNoteInput(e.target.value)}
                          placeholder="e.g. Standard inspection and installation only"
                          className="w-full h-11 px-3.5 rounded-xl fixnow-glass-input text-xs sm:text-sm text-[#143321] focus:outline-none focus:ring-2 focus:ring-[#16803C]"
                        />
                      </div>

                      <div className="flex flex-col-reverse sm:flex-row gap-2 pt-0.5">
                        <button
                          type="button"
                          onClick={() => {
                            setShowCounterForm(false);
                            setCounterFieldError(null);
                          }}
                          className="w-full sm:w-auto min-h-[44px] px-4 py-2 rounded-full border-[1.5px] border-[#16803C] bg-white hover:bg-[#DCFCE7] text-xs font-semibold text-[#0D3B20]"
                        >
                          Cancel
                        </button>
                        <button
                          type="submit"
                          disabled={counterSubmitting}
                          className="w-full sm:flex-1 min-h-[44px] px-5 py-2 rounded-full bg-[#16803C] hover:bg-[#11662F] disabled:opacity-60 text-white text-xs sm:text-sm font-semibold transition-colors"
                        >
                          {counterSubmitting ? 'Sending Counter-Offer...' : 'Submit Counter Offer'}
                        </button>
                      </div>
                    </form>
                  </div>
                )}

                {/* Primary Green Full-Width Button */}
                <button
                  type="button"
                  onClick={() => {
                    setActionError(null);
                    if (onProceedToAcceptOffer) {
                      onProceedToAcceptOffer();
                    } else {
                      setConfirmAcceptOpen(true);
                    }
                  }}
                  className="w-full min-h-[52px] px-6 py-3.5 rounded-full bg-[#16803C] hover:bg-[#11662F] active:scale-[0.995] text-white text-sm sm:text-[15px] font-semibold shadow-sm inline-flex items-center justify-center gap-2.5 transition-all"
                >
                  <CheckCircle2 className="w-5 h-5 shrink-0" />
                  <span>Accept This Offer</span>
                </button>

                {/* Secondary White Outlined Green Button */}
                <button
                  type="button"
                  onClick={handleOpenCounterOffer}
                  className="w-full min-h-[50px] px-6 py-3 rounded-full bg-white hover:bg-[#DCFCE7] border-[1.5px] border-[#16803C] text-[#0D3B20] text-sm sm:text-[15px] font-semibold inline-flex items-center justify-center gap-2.5 transition-colors"
                >
                  <MessageSquare className="w-5 h-5 shrink-0" />
                  <span>Make a Counter Offer</span>
                </button>
              </section>
            ) : (
              <section className="rounded-3xl fixnow-glass-card p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="space-y-0.5">
                  <p className="text-sm font-bold text-[#143321]">
                    {quotation.status === 'accepted'
                      ? 'Offer Accepted'
                      : quotation.status === 'rejected'
                        ? 'Offer No Longer Active'
                        : 'Booking Assigned'}
                  </p>
                  <p className="text-xs text-slate-600">
                    {quotation.status === 'accepted'
                      ? 'You have confirmed this technician for your booking.'
                      : quotation.rejectionReason ||
                        'This booking is no longer accepting changes on this quotation.'}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={onViewBookings}
                  className="w-full sm:w-auto min-h-[44px] px-5 py-2.5 rounded-full bg-[#16803C] hover:bg-[#11662F] text-white text-xs sm:text-sm font-semibold whitespace-nowrap shrink-0 transition-colors"
                >
                  View My Bookings
                </button>
              </section>
            )}
          </div>
        )}
      </main>

      {/* Offer Acceptance Confirmation Dialog (prevents immediate dispatch before confirmation) */}
      {confirmAcceptOpen && bookingRecord && quotation && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/50 backdrop-blur-xs p-0 sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Confirm Offer Acceptance"
        >
          <div className="w-full max-w-md bg-white rounded-t-3xl sm:rounded-3xl p-5 sm:p-6 shadow-2xl space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div className="space-y-1">
                <h2 className="font-display text-lg font-bold text-[#143321]">
                  Confirm Offer Acceptance
                </h2>
                <p className="text-xs text-slate-600">
                  Review your booking details before assigning {technicianDisplayName}.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setConfirmAcceptOpen(false)}
                aria-label="Close confirmation dialog"
                className="w-9 h-9 rounded-xl text-slate-400 hover:text-slate-700 hover:bg-slate-100 flex items-center justify-center shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="rounded-2xl bg-[#ECFDF3] border border-[#16803C]/15 p-4 space-y-2.5 text-xs">
              <div className="flex items-center justify-between gap-2">
                <span className="text-slate-600">Technician</span>
                <span className="font-bold text-[#143321]">{technicianDisplayName}</span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-slate-600">Service</span>
                <span className="font-semibold text-[#143321]">
                  {bookingRecord.problemName}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-slate-600">Quoted Price</span>
                <span className="font-display text-base font-bold text-[#16803C] tabular-nums">
                  {hasValidOfferPrice
                    ? `PKR ${(quotation.offeredRate as number).toLocaleString('en-PK')}`
                    : 'Not provided'}
                </span>
              </div>
              <div className="flex items-start justify-between gap-3 pt-1.5 border-t border-[#16803C]/12">
                <span className="text-slate-600 shrink-0">Address</span>
                <span className="font-medium text-[#143321] text-right break-words">
                  {resolvedAddress.fullAddress}
                </span>
              </div>
            </div>

            <p className="text-[11px] text-slate-500 leading-relaxed">
              Confirming assigns {technicianDisplayName} to booking #{bookingRecord.id} and closes any competing offers.
            </p>

            <div className="flex flex-col-reverse sm:flex-row gap-2.5 pt-1">
              <button
                type="button"
                disabled={acceptSubmitting}
                onClick={() => setConfirmAcceptOpen(false)}
                className="w-full sm:flex-1 min-h-[46px] px-4 py-2.5 rounded-full border-[1.5px] border-[#16803C] bg-white hover:bg-[#DCFCE7] text-xs sm:text-sm font-semibold text-[#0D3B20]"
              >
                Go Back
              </button>
              <button
                type="button"
                disabled={acceptSubmitting}
                onClick={handleConfirmAcceptOffer}
                className="w-full sm:flex-1 min-h-[46px] px-5 py-2.5 rounded-full bg-[#16803C] hover:bg-[#11662F] disabled:opacity-60 text-white text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors"
              >
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                <span>{acceptSubmitting ? 'Confirming...' : 'Confirm & Accept'}</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
};
