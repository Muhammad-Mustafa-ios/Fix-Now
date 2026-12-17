import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  Briefcase,
  Calendar,
  Check,
  CheckCircle2,
  Clock,
  Droplets,
  Hammer,
  Home,
  MessageSquare,
  ReceiptText,
  ShieldCheck,
  Snowflake,
  Star,
  Wrench,
  X,
  Zap,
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

interface OfferAcceptanceScreenProps {
  bookingId: string | null;
  technicianId: string | null;
  quotationId: string | null;
  activeTab: CustomerTab;
  onNavigateTab: (tab: CustomerTab) => void;
  onBack: () => void;
  onBackToQuotations: (bookingId: string) => void;
  onAcceptedOffer: (bookingId: string) => void;
  onViewBookings: () => void;
}

type OptionalQuotationMeta = JobAssignment & {
  validityPeriod?: string;
  validUntil?: string;
  estimatedDuration?: string;
};

type NegotiationDisplayStatus =
  | 'Counter Offer Sent'
  | 'Awaiting Technician Response'
  | 'Counter Offer Accepted'
  | 'Counter Offer Rejected'
  | 'New Offer Received'
  | 'Quotation Active'
  | 'Offer Accepted'
  | 'Offer Declined'
  | 'Awaiting Quotation';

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

const CATEGORY_ICONS: Record<
  ServiceCategoryId,
  React.ComponentType<{ className?: string }>
> = {
  electrical: Zap,
  plumbing: Droplets,
  appliance: Snowflake,
  carpentry: Hammer,
};

function formatDateTimeShort(iso?: string): string {
  if (!iso) return 'Not provided';
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return 'Not provided';
  return (
    dt.toLocaleDateString('en-US', { month: 'short', day: 'numeric' }) +
    ' · ' +
    dt.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })
  );
}

function resolveNegotiationInfo(quotation: JobAssignment): {
  hasNegotiation: boolean;
  statusLabel: NegotiationDisplayStatus;
  tone: 'emerald' | 'amber' | 'rose' | 'slate';
  originalTechnicianQuote: number | null;
  customerCounterRate: number | null;
  latestTechnicianResponse: { rate: number; note?: string; timestamp: string } | null;
  isRevisedOffer: boolean;
} {
  const history = Array.isArray(quotation.negotiationHistory)
    ? quotation.negotiationHistory
    : [];
  const techEntries = history.filter((e) => e.sender === 'technician');
  const customerEntries = history.filter((e) => e.sender === 'customer');

  const originalTechnicianQuote =
    techEntries.length > 0
      ? techEntries[0].rate
      : typeof quotation.offeredRate === 'number'
        ? quotation.offeredRate
        : null;

  const customerCounterRate =
    typeof quotation.customerCounterRate === 'number'
      ? quotation.customerCounterRate
      : customerEntries.length > 0
        ? customerEntries[customerEntries.length - 1].rate
        : null;

  const latestTechEntry =
    techEntries.length > 1 ? techEntries[techEntries.length - 1] : null;
  const isRevisedOffer =
    techEntries.length > 1 &&
    quotation.negotiationStatus === 'pending_customer' &&
    quotation.status === 'rate_offered';

  const hasCounter = typeof customerCounterRate === 'number' && customerCounterRate > 0;
  const hasNegotiation = hasCounter || history.length > 1;

  if (quotation.status === 'rejected' && hasCounter) {
    return {
      hasNegotiation: true,
      statusLabel: 'Counter Offer Rejected',
      tone: 'rose',
      originalTechnicianQuote,
      customerCounterRate,
      latestTechnicianResponse: latestTechEntry,
      isRevisedOffer: false,
    };
  }

  if (quotation.status === 'accepted' && hasCounter) {
    return {
      hasNegotiation: true,
      statusLabel: 'Counter Offer Accepted',
      tone: 'emerald',
      originalTechnicianQuote,
      customerCounterRate,
      latestTechnicianResponse: latestTechEntry,
      isRevisedOffer: false,
    };
  }

  if (quotation.status === 'accepted') {
    return {
      hasNegotiation,
      statusLabel: 'Offer Accepted',
      tone: 'emerald',
      originalTechnicianQuote,
      customerCounterRate,
      latestTechnicianResponse: latestTechEntry,
      isRevisedOffer: false,
    };
  }

  if (quotation.status === 'rejected') {
    return {
      hasNegotiation,
      statusLabel: 'Offer Declined',
      tone: 'rose',
      originalTechnicianQuote,
      customerCounterRate,
      latestTechnicianResponse: latestTechEntry,
      isRevisedOffer: false,
    };
  }

  if (quotation.negotiationStatus === 'customer_countered') {
    return {
      hasNegotiation: true,
      statusLabel: 'Awaiting Technician Response',
      tone: 'amber',
      originalTechnicianQuote,
      customerCounterRate,
      latestTechnicianResponse: latestTechEntry,
      isRevisedOffer: false,
    };
  }

  if (isRevisedOffer) {
    return {
      hasNegotiation: true,
      statusLabel: 'New Offer Received',
      tone: 'emerald',
      originalTechnicianQuote,
      customerCounterRate,
      latestTechnicianResponse: latestTechEntry,
      isRevisedOffer: true,
    };
  }

  if (quotation.status === 'rate_offered') {
    return {
      hasNegotiation,
      statusLabel: 'Quotation Active',
      tone: 'emerald',
      originalTechnicianQuote,
      customerCounterRate,
      latestTechnicianResponse: latestTechEntry,
      isRevisedOffer: false,
    };
  }

  return {
    hasNegotiation,
    statusLabel: 'Awaiting Quotation',
    tone: 'slate',
    originalTechnicianQuote,
    customerCounterRate,
    latestTechnicianResponse: latestTechEntry,
    isRevisedOffer: false,
  };
}

export const OfferAcceptanceScreen: React.FC<OfferAcceptanceScreenProps> = ({
  bookingId,
  technicianId,
  quotationId,
  activeTab,
  onNavigateTab,
  onBack,
  onBackToQuotations,
  onAcceptedOffer,
  onViewBookings,
}) => {
  const {
    currentUser,
    dbState,
    selectTechnicianOffer,
    counterOfferTechnicianRate,
  } = useAuth();
  const customer = currentUser as Customer | null;

  const [isInitialLoading, setIsInitialLoading] = useState(true);

  // Acceptance confirmation dialog state
  const [confirmAcceptOpen, setConfirmAcceptOpen] = useState(false);
  const [acceptSubmitting, setAcceptSubmitting] = useState(false);

  // Counter-offer bottom sheet / modal state
  const [counterSheetOpen, setCounterSheetOpen] = useState(false);
  const [counterRateInput, setCounterRateInput] = useState('');
  const [counterNoteInput, setCounterNoteInput] = useState('');
  const [counterError, setCounterError] = useState<string | null>(null);
  const [counterSubmitting, setCounterSubmitting] = useState(false);

  const [actionError, setActionError] = useState<string | null>(null);
  const [actionSuccess, setActionSuccess] = useState<string | null>(null);

  const counterInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    setIsInitialLoading(true);
    const timer = window.setTimeout(() => setIsInitialLoading(false), 80);
    return () => window.clearTimeout(timer);
  }, [bookingId, quotationId, technicianId]);

  useEffect(() => {
    if (counterSheetOpen) {
      const timer = window.setTimeout(() => counterInputRef.current?.focus(), 60);
      return () => window.clearTimeout(timer);
    }
  }, [counterSheetOpen]);

  // Retrieve authenticated customer's booking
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

  // Retrieve selected technician profile
  const technician = useMemo(() => {
    const resolvedTechId = technicianId || quotation?.technicianId;
    if (!resolvedTechId) return null;
    return (
      dbState.users.find(
        (u): u is Technician => u.id === resolvedTechId && u.role === 'technician'
      ) ?? null
    );
  }, [dbState.users, quotation?.technicianId, technicianId]);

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

  const resolvedAddress = useMemo(() => {
    if (!bookingRecord) return 'Not provided';
    const streetOrHouse = bookingRecord.addressLine?.trim() || '';
    const areaCity = bookingRecord.area?.trim() || '';
    if (streetOrHouse && areaCity) {
      return streetOrHouse.toLowerCase().includes(areaCity.toLowerCase())
        ? streetOrHouse
        : `${streetOrHouse}, ${areaCity}`;
    }
    return streetOrHouse || areaCity || 'Not provided';
  }, [bookingRecord]);

  const negotiationInfo = useMemo(
    () => (quotation ? resolveNegotiationInfo(quotation) : null),
    [quotation]
  );

  const canActOnOffer =
    Boolean(bookingRecord && quotation) &&
    bookingRecord?.status === 'searching' &&
    !bookingRecord?.assignedTechnicianId &&
    quotation?.status === 'rate_offered';

  const isCounterPendingTechResponse =
    quotation?.negotiationStatus === 'customer_countered';

  const handleConfirmAccept = async () => {
    if (!bookingRecord || !quotation || acceptSubmitting) return;
    setActionError(null);
    setActionSuccess(null);
    setAcceptSubmitting(true);

    try {
      const res = await selectTechnicianOffer(bookingRecord.id, quotation.id);
      if (res.error) {
        setConfirmAcceptOpen(false);
        setActionError(res.error);
        return;
      }

      setConfirmAcceptOpen(false);
      onAcceptedOffer(bookingRecord.id);
    } finally {
      setAcceptSubmitting(false);
    }
  };

  const handleOpenCounterSheet = () => {
    if (isCounterPendingTechResponse) {
      setActionError(
        'A counter-offer has already been sent for this quotation. Please wait for the technician to accept, decline, or send a revised quotation.'
      );
      return;
    }
    setActionError(null);
    setCounterError(null);
    setCounterRateInput('');
    setCounterNoteInput('');
    setCounterSheetOpen(true);
  };

  const handleSubmitCounterOffer = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!bookingRecord || !quotation || counterSubmitting) return;

    setCounterError(null);
    setActionError(null);
    setActionSuccess(null);

    if (quotation.negotiationStatus === 'customer_countered') {
      setCounterError(
        'Your previous counter-offer is still awaiting technician response.'
      );
      return;
    }

    const raw = counterRateInput.trim();
    if (!raw) {
      setCounterError('Please enter your proposed offer in PKR.');
      return;
    }

    const parsed = Number(raw);
    if (!Number.isFinite(parsed) || Number.isNaN(parsed)) {
      setCounterError('Offer amount must be a valid numeric value.');
      return;
    }

    if (parsed <= 0) {
      setCounterError('Offer amount must be greater than zero.');
      return;
    }

    const rounded = Math.round(parsed);
    if (rounded <= 0) {
      setCounterError('Offer amount must be at least PKR 1.');
      return;
    }

    setCounterSubmitting(true);
    try {
      const res = await counterOfferTechnicianRate(
        bookingRecord.id,
        quotation.id,
        rounded,
        counterNoteInput.trim() || undefined
      );

      if (res.error) {
        setCounterError(res.error);
        return;
      }

      setCounterSheetOpen(false);
      setCounterRateInput('');
      setCounterNoteInput('');
      setActionSuccess(
        `Counter Offer Sent: PKR ${rounded.toLocaleString('en-PK')} sent to ${
          technician?.fullName || quotation.technicianName
        }. Awaiting technician response.`
      );
    } finally {
      setCounterSubmitting(false);
    }
  };

  const technicianDisplayName =
    technician?.fullName || quotation?.technicianName || 'Technician';
  const isVerified = technician?.verificationStatus === 'verified';
  const professionalCategory =
    technician && technician.categories.length > 0
      ? technician.categories
          .map((c) => CATEGORY_TECHNICIAN_TITLES[c])
          .join(' · ')
      : bookingRecord
        ? CATEGORY_TECHNICIAN_TITLES[bookingRecord.categoryId]
        : 'Home Repair Technician';

  const hasValidPrice =
    typeof quotation?.offeredRate === 'number' &&
    Number.isFinite(quotation.offeredRate) &&
    quotation.offeredRate > 0;

  const validityLabel = quotation?.validityPeriod
    ? quotation.validityPeriod
    : quotation?.validUntil
      ? `Valid until ${formatDateTimeShort(quotation.validUntil)}`
      : null;

  const estimatedDuration =
    quotation?.estimatedDuration?.trim() ||
    serviceProblem?.typicalDuration ||
    'Not provided';

  const CategoryIcon = bookingRecord
    ? CATEGORY_ICONS[bookingRecord.categoryId]
    : Zap;

  return (
    <>
      {/* 1. HEADER AND PROGRESS */}
      <header className="sticky top-0 z-30 fixnow-glass-bar border-b">
        <div className="max-w-4xl mx-auto px-4 sm:px-6">
          <div className="h-14 sm:h-16 flex items-center justify-between gap-2.5">
            <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
              <button
                type="button"
                onClick={onBack}
                aria-label="Go back"
                className="w-10 h-10 rounded-xl bg-white/75 hover:bg-[#DCFCE7] border border-white/70 text-[#143321] flex items-center justify-center transition-colors shrink-0"
              >
                <ArrowLeft className="w-5 h-5" />
              </button>
              <h1 className="font-display text-lg sm:text-xl font-bold text-[#143321] leading-tight truncate">
                Accept Offer
              </h1>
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
                  (activeTab === 'offer_acceptance' && navItem.id === 'requests');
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

            <span className="px-3 py-1 rounded-full bg-[#ECFDF3] border border-[#16803C]/15 text-xs font-semibold text-[#16803C] whitespace-nowrap shrink-0 tabular-nums">
              Step 3 of 4
            </span>
          </div>

          {/* Thin Green Progress Bar (3/4 = 75%) */}
          <div className="pb-3 pt-0.5">
            <div
              aria-label="Booking progress: Step 3 of 4"
              className="w-full h-1.5 rounded-full bg-[#16803C]/15 overflow-hidden"
            >
              <div
                style={{ width: '75%' }}
                className="h-full bg-[#16803C] rounded-full transition-all duration-300"
              />
            </div>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1 max-w-3xl w-full mx-auto px-4 sm:px-6 pt-4 sm:pt-6 pb-[calc(6.75rem+env(safe-area-inset-bottom))] lg:pb-12 overflow-x-hidden">
        {isInitialLoading ? (
          <div aria-label="Loading offer acceptance" className="space-y-4 animate-pulse">
            <div className="fixnow-glass-card rounded-3xl p-5 h-28" />
            <div className="fixnow-mint-glass rounded-3xl p-5 h-32" />
            <div className="fixnow-glass-card rounded-3xl p-5 h-36" />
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
              <h2 className="font-display text-lg font-bold text-[#143321]">
                Customer Authorization Required
              </h2>
              <p className="text-sm text-slate-600">
                Sign in with your customer account to accept or negotiate this offer.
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
                Offer Not Available
              </h2>
              <p className="text-sm text-slate-600">
                We could not retrieve this technician quotation for your booking.
              </p>
            </div>
            <div className="flex flex-col sm:flex-row gap-3">
              <button
                type="button"
                onClick={onBack}
                className="w-full sm:flex-1 min-h-[46px] px-5 py-2.5 rounded-full bg-[#16803C] hover:bg-[#11662F] text-white text-sm font-semibold transition-colors"
              >
                Go Back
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

            {/* 2. TECHNICIAN SUMMARY */}
            <section
              aria-label="Technician Summary"
              className="fixnow-glass-card rounded-3xl p-4 sm:p-5"
            >
              <div className="flex items-start gap-3.5 min-w-0">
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

                  <p className="text-xs sm:text-[13px] font-medium text-slate-600 pt-0.5">
                    {professionalCategory}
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
                  </div>
                </div>
              </div>
            </section>

            {/* 3. SELECTED QUOTATION */}
            <section
              aria-label="Selected Quotation"
              className="rounded-3xl fixnow-mint-glass p-4 sm:p-5 space-y-3"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <ReceiptText className="w-5 h-5 text-[#16803C] shrink-0" />
                  <h2 className="font-display text-sm sm:text-base font-bold text-[#16803C] truncate">
                    Selected Quotation
                  </h2>
                </div>

                {negotiationInfo && (
                  <span
                    className={`px-2.5 py-0.5 rounded-full text-[11px] font-semibold whitespace-nowrap shrink-0 ${
                      negotiationInfo.tone === 'emerald'
                        ? 'bg-[#D1FADF] text-[#16803C]'
                        : negotiationInfo.tone === 'amber'
                          ? 'bg-amber-100 text-amber-900'
                          : negotiationInfo.tone === 'rose'
                            ? 'bg-rose-100 text-rose-800'
                            : 'bg-white text-slate-700'
                    }`}
                  >
                    {negotiationInfo.statusLabel}
                  </span>
                )}
              </div>

              <div className="grid grid-cols-1 min-[380px]:grid-cols-12 items-start min-[380px]:items-center gap-3">
                <div className="min-[380px]:col-span-6 space-y-1.5 min-w-0">
                  <p className="font-display text-2xl min-[390px]:text-[26px] sm:text-[30px] font-bold text-[#143321] tabular-nums leading-none break-words">
                    {hasValidPrice
                      ? `PKR ${(quotation.offeredRate as number).toLocaleString('en-PK')}`
                      : 'Not provided'}
                  </p>

                  {validityLabel && (
                    <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-[#D1FADF] text-[#16803C] text-[11px] font-semibold">
                      <Calendar className="w-3 h-3 shrink-0" />
                      <span>{validityLabel}</span>
                    </span>
                  )}
                </div>

                <div className="min-[380px]:col-span-6 pt-2.5 min-[380px]:pt-0 min-[380px]:pl-3.5 border-t min-[380px]:border-t-0 min-[380px]:border-l border-[#16803C]/15 flex items-center gap-2.5 min-w-0">
                  <span className="w-9 h-9 rounded-full bg-white text-[#16803C] flex items-center justify-center shrink-0 shadow-2xs">
                    <Clock className="w-4 h-4" />
                  </span>
                  <div className="min-w-0">
                    <p className="text-[11px] font-medium text-slate-600 leading-tight">
                      Estimated Duration
                    </p>
                    <p className="font-display text-xs sm:text-sm font-bold text-[#143321] mt-0.5 leading-snug break-words tabular-nums">
                      {estimatedDuration}
                    </p>
                  </div>
                </div>
              </div>
            </section>

            {/* 7. NEGOTIATION STATUS (displayed when a counter-offer or multi-round negotiation exists) */}
            {negotiationInfo && negotiationInfo.hasNegotiation && (
              <section
                aria-label="Negotiation Status"
                className="fixnow-glass-card rounded-3xl p-4 sm:p-5 space-y-3"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h2 className="font-display text-sm sm:text-base font-bold text-[#143321]">
                    Negotiation Status
                  </h2>
                  <span
                    className={`px-2.5 py-0.5 rounded-full text-[11px] font-semibold ${
                      negotiationInfo.tone === 'emerald'
                        ? 'bg-[#ECFDF3] text-[#16803C]'
                        : negotiationInfo.tone === 'amber'
                          ? 'bg-amber-50 text-amber-900 border border-amber-200'
                          : negotiationInfo.tone === 'rose'
                            ? 'bg-rose-50 text-rose-800 border border-rose-200'
                            : 'bg-slate-100 text-slate-700'
                    }`}
                  >
                    {negotiationInfo.statusLabel}
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-xs">
                  <div className="rounded-2xl fixnow-transparent-card p-3 space-y-0.5">
                    <p className="text-[11px] text-slate-500">Original Technician Quote</p>
                    <p className="font-display text-sm font-bold text-[#143321] tabular-nums">
                      {negotiationInfo.originalTechnicianQuote
                        ? `PKR ${negotiationInfo.originalTechnicianQuote.toLocaleString('en-PK')}`
                        : 'Not provided'}
                    </p>
                  </div>

                  <div className="rounded-2xl fixnow-transparent-card p-3 space-y-0.5">
                    <p className="text-[11px] text-slate-500">Your Counter-Offer</p>
                    <p className="font-display text-sm font-bold text-[#16803C] tabular-nums">
                      {negotiationInfo.customerCounterRate
                        ? `PKR ${negotiationInfo.customerCounterRate.toLocaleString('en-PK')}`
                        : 'Not submitted'}
                    </p>
                  </div>

                  <div className="rounded-2xl fixnow-transparent-card p-3 space-y-0.5">
                    <p className="text-[11px] text-slate-500">Latest Technician Response</p>
                    <p className="font-display text-sm font-bold text-[#143321] tabular-nums">
                      {quotation.status === 'accepted'
                        ? `Accepted (${formatPKR(quotation.offeredRate || 0)})`
                        : quotation.status === 'rejected'
                          ? quotation.rejectionReason || 'Offer declined'
                          : negotiationInfo.latestTechnicianResponse
                            ? `New Offer: PKR ${negotiationInfo.latestTechnicianResponse.rate.toLocaleString('en-PK')}`
                            : 'Awaiting response'}
                    </p>
                  </div>
                </div>

                {negotiationInfo.isRevisedOffer && (
                  <p className="text-xs font-medium text-[#16803C] bg-[#ECFDF3]/75 border border-[#16803C]/15 rounded-xl px-3 py-2">
                    New Offer Received: {technicianDisplayName} sent a revised quotation of{' '}
                    <strong className="tabular-nums">
                      PKR {(quotation.offeredRate || 0).toLocaleString('en-PK')}
                    </strong>
                    . Review it above before accepting or sending another counter-offer.
                  </p>
                )}

                {quotation.customerCounterNote && (
                  <p className="text-xs text-slate-600">
                    Your note: &ldquo;{quotation.customerCounterNote}&rdquo;
                  </p>
                )}
              </section>
            )}

            {/* 4. SERVICE DETAILS */}
            <section aria-label="Service Details" className="space-y-2.5">
              <div className="flex items-center justify-between gap-2 px-0.5">
                <div className="flex items-center gap-2">
                  <Wrench className="w-[18px] h-[18px] text-[#16803C] shrink-0" />
                  <h2 className="font-display text-sm sm:text-base font-bold text-[#143321]">
                    Service Details
                  </h2>
                </div>
                <span className="font-mono text-xs font-semibold text-[#16803C] tabular-nums">
                  #{bookingRecord.id}
                </span>
              </div>

              <div className="fixnow-glass-card rounded-3xl p-4 divide-y divide-emerald-950/10">
                <div className="pb-3 flex items-center gap-3">
                  <span className="w-12 h-9 rounded-full bg-[#ECFDF3] text-[#16803C] flex items-center justify-center shrink-0">
                    <CategoryIcon className="w-4 h-4" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="font-display text-sm font-bold text-[#143321] leading-snug">
                      {CATEGORY_DISPLAY_NAMES[bookingRecord.categoryId]}
                    </p>
                    <p className="text-xs sm:text-[13px] text-slate-600 leading-snug break-words">
                      {bookingRecord.problemName}
                    </p>
                  </div>
                </div>

                <div className="pt-3 flex items-start gap-3">
                  <span className="w-12 h-9 rounded-full bg-[#ECFDF3] text-[#16803C] flex items-center justify-center shrink-0 mt-0.5">
                    <Home className="w-4 h-4" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="font-display text-sm font-bold text-[#143321] leading-snug">
                      Service Address
                    </p>
                    <p className="text-xs sm:text-[13px] text-slate-600 leading-snug break-words">
                      {resolvedAddress}
                    </p>
                  </div>
                </div>
              </div>
            </section>

            {/* 5 & 6. ACCEPT THIS OFFER + MAKE A COUNTER OFFER */}
            {canActOnOffer ? (
              <section aria-label="Offer Decision Actions" className="space-y-3 pt-1">
                <button
                  type="button"
                  onClick={() => {
                    setActionError(null);
                    setConfirmAcceptOpen(true);
                  }}
                  className="w-full min-h-[54px] px-6 py-3.5 rounded-full bg-[#16803C] hover:bg-[#11662F] active:scale-[0.995] text-white text-sm sm:text-[15px] font-semibold shadow-sm inline-flex items-center justify-center gap-2.5 transition-all"
                >
                  <CheckCircle2 className="w-5 h-5 shrink-0" />
                  <span>Accept This Offer</span>
                </button>

                <button
                  type="button"
                  onClick={handleOpenCounterSheet}
                  className={`w-full min-h-[50px] px-6 py-3 rounded-full border-[1.5px] text-sm sm:text-[15px] font-semibold inline-flex items-center justify-center gap-2.5 transition-colors ${
                    isCounterPendingTechResponse
                      ? 'bg-white/60 border-slate-300/70 text-slate-500 cursor-not-allowed'
                      : 'bg-white hover:bg-[#DCFCE7] border-[#16803C] text-[#0D3B20]'
                  }`}
                >
                  <MessageSquare className="w-5 h-5 shrink-0" />
                  <span>
                    {isCounterPendingTechResponse
                      ? 'Counter Offer Sent (Awaiting Response)'
                      : 'Make a Counter Offer'}
                  </span>
                </button>
              </section>
            ) : (
              <section className="fixnow-glass-card rounded-3xl p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="space-y-0.5">
                  <p className="text-sm font-bold text-[#143321]">
                    {quotation.status === 'accepted'
                      ? 'Offer Accepted'
                      : quotation.status === 'rejected'
                        ? 'Quotation Closed'
                        : 'Booking Assigned'}
                  </p>
                  <p className="text-xs text-slate-600">
                    {quotation.status === 'accepted'
                      ? `${technicianDisplayName} is assigned to booking #${bookingRecord.id}.`
                      : quotation.rejectionReason ||
                        'This quotation is no longer open for acceptance or negotiation.'}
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

            {/* 8. BACK TO QUOTATIONS */}
            <div className="flex justify-center pt-1">
              <button
                type="button"
                onClick={() => onBackToQuotations(bookingRecord.id)}
                className="min-h-[44px] px-4 py-2 rounded-xl text-sm font-semibold text-[#16803C] hover:bg-[#ECFDF3]/80 inline-flex items-center gap-2 transition-colors"
              >
                <ArrowLeft className="w-4 h-4 shrink-0" />
                <span>Back to Quotations</span>
              </button>
            </div>
          </div>
        )}
      </main>

      {/* 5. ACCEPT OFFER CONFIRMATION DIALOG */}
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
                  Please confirm you want to accept this quotation and assign the technician.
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
                <span className="text-slate-600">Final Quoted Price</span>
                <span className="font-display text-base font-bold text-[#16803C] tabular-nums">
                  {hasValidPrice
                    ? `PKR ${(quotation.offeredRate as number).toLocaleString('en-PK')}`
                    : 'Not provided'}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2 pt-1.5 border-t border-[#16803C]/12">
                <span className="text-slate-600">Booking ID</span>
                <span className="font-mono font-semibold text-[#143321]">
                  #{bookingRecord.id}
                </span>
              </div>
            </div>

            <p className="text-[11px] text-slate-500 leading-relaxed">
              Accepting this offer confirms {technicianDisplayName} for your booking and prevents competing quotations from being accepted simultaneously.
            </p>

            <div className="flex flex-col-reverse sm:flex-row gap-2.5 pt-1">
              <button
                type="button"
                disabled={acceptSubmitting}
                onClick={() => setConfirmAcceptOpen(false)}
                className="w-full sm:flex-1 min-h-[46px] px-4 py-2.5 rounded-full border-[1.5px] border-[#16803C] bg-white hover:bg-[#DCFCE7] text-xs sm:text-sm font-semibold text-[#0D3B20]"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={acceptSubmitting}
                onClick={handleConfirmAccept}
                className="w-full sm:flex-1 min-h-[46px] px-5 py-2.5 rounded-full bg-[#16803C] hover:bg-[#11662F] disabled:opacity-60 text-white text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors"
              >
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                <span>{acceptSubmitting ? 'Accepting...' : 'Confirm Acceptance'}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 6. MAKE A COUNTER OFFER BOTTOM SHEET / MODAL */}
      {counterSheetOpen && bookingRecord && quotation && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/50 backdrop-blur-xs p-0 sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Propose Your Price"
        >
          <form
            onSubmit={handleSubmitCounterOffer}
            noValidate
            className="w-full max-w-md bg-white rounded-t-3xl sm:rounded-3xl p-5 sm:p-6 shadow-2xl space-y-4"
          >
            <div className="flex items-start justify-between gap-3">
              <div className="space-y-1">
                <h2 className="font-display text-lg font-bold text-[#143321]">
                  Propose Your Price
                </h2>
                <p className="text-xs text-slate-600">
                  Original quote from {technicianDisplayName}:{' '}
                  <strong className="text-[#143321] tabular-nums">
                    {hasValidPrice
                      ? `PKR ${(quotation.offeredRate as number).toLocaleString('en-PK')}`
                      : 'Not provided'}
                  </strong>
                </p>
              </div>
              <button
                type="button"
                onClick={() => setCounterSheetOpen(false)}
                aria-label="Close counter-offer sheet"
                className="w-9 h-9 rounded-xl text-slate-400 hover:text-slate-700 hover:bg-slate-100 flex items-center justify-center shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {counterError && (
              <div
                role="alert"
                className="p-3 rounded-xl bg-red-50 border border-red-200 text-xs text-red-800 flex items-start gap-2"
              >
                <AlertCircle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
                <span>{counterError}</span>
              </div>
            )}

            <div>
              <label
                htmlFor="page09-counter-input"
                className="block text-xs font-semibold text-[#143321] mb-1.5"
              >
                Your Offer (PKR)
              </label>
              <div className="relative">
                <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-xs font-bold text-[#16803C] pointer-events-none">
                  PKR
                </span>
                <input
                  ref={counterInputRef}
                  id="page09-counter-input"
                  type="number"
                  inputMode="numeric"
                  min={1}
                  step={1}
                  value={counterRateInput}
                  onChange={(e) => {
                    setCounterRateInput(e.target.value);
                    if (counterError) setCounterError(null);
                  }}
                  placeholder="Enter proposed amount"
                  className="w-full h-12 pl-12 pr-4 rounded-xl border border-[#16803C]/25 bg-[#F8F7F2]/60 text-base font-bold text-[#143321] tabular-nums focus:outline-none focus:ring-2 focus:ring-[#16803C]"
                />
              </div>
            </div>

            <div>
              <label
                htmlFor="page09-counter-note"
                className="block text-xs font-semibold text-[#143321] mb-1.5"
              >
                Note for Technician (Optional)
              </label>
              <input
                id="page09-counter-note"
                type="text"
                value={counterNoteInput}
                onChange={(e) => setCounterNoteInput(e.target.value)}
                placeholder="Optional note about scope or rate"
                className="w-full h-11 px-3.5 rounded-xl border border-[#16803C]/20 bg-[#F8F7F2]/60 text-xs sm:text-sm text-[#143321] focus:outline-none focus:ring-2 focus:ring-[#16803C]"
              />
            </div>

            <div className="flex flex-col-reverse sm:flex-row gap-2.5 pt-1">
              <button
                type="button"
                disabled={counterSubmitting}
                onClick={() => setCounterSheetOpen(false)}
                className="w-full sm:flex-1 min-h-[46px] px-4 py-2.5 rounded-full border border-slate-300 bg-white hover:bg-slate-50 text-xs sm:text-sm font-semibold text-slate-700"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={counterSubmitting}
                className="w-full sm:flex-1 min-h-[46px] px-5 py-2.5 rounded-full bg-[#16803C] hover:bg-[#11662F] disabled:opacity-60 text-white text-xs sm:text-sm font-semibold transition-colors"
              >
                {counterSubmitting ? 'Submitting...' : 'Submit Counter Offer'}
              </button>
            </div>
          </form>
        </div>
      )}
    </>
  );
};
