import React, { useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  Clock,
  MapPin,
  MessageSquare,
  ShieldCheck,
  Star,
} from 'lucide-react';
import { ReviewListItem } from '../components/TechnicianReviewCard';
import { UserAvatar } from '../components/UserAvatar';
import { useAuth } from '../context/AuthContext';
import { formatPKR } from '../data/servicesCatalog';
import { Customer, CustomerTab, ServiceCategoryId, Technician } from '../types/fixnow';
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
}

const CATEGORY_DISPLAY_NAMES: Record<ServiceCategoryId, string> = {
  electrical: 'Electrical Work',
  plumbing: 'Plumbing',
  appliance: 'Home Appliances',
  carpentry: 'Carpentry',
};

export const QuotationDetailsScreen: React.FC<QuotationDetailsScreenProps> = ({
  bookingId,
  technicianId,
  quotationId,
  activeTab,
  onNavigateTab,
  onBack,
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

  const [showCounterForm, setShowCounterForm] = useState(false);
  const [counterRateInput, setCounterRateInput] = useState('');
  const [counterNoteInput, setCounterNoteInput] = useState('');
  const [actionError, setActionError] = useState<string | null>(null);
  const [actionSuccess, setActionSuccess] = useState<string | null>(null);

  const bookingRecord = useMemo(() => {
    if (!bookingId || !customer || customer.role !== 'customer') return null;
    return (
      dbState.requests.find(
        (req) => req.id === bookingId && req.customerId === customer.id
      ) ?? null
    );
  }, [bookingId, customer, dbState.requests]);

  const quotation = useMemo(() => {
    if (!bookingRecord || !quotationId) return null;
    return (
      dbState.assignments.find(
        (asn) =>
          asn.id === quotationId &&
          asn.requestId === bookingRecord.id &&
          (!technicianId || asn.technicianId === technicianId)
      ) ?? null
    );
  }, [bookingRecord, dbState.assignments, quotationId, technicianId]);

  const technician = useMemo(() => {
    const resolvedTechId = technicianId || quotation?.technicianId;
    if (!resolvedTechId) return null;
    return (
      dbState.users.find(
        (u): u is Technician => u.id === resolvedTechId && u.role === 'technician'
      ) ?? null
    );
  }, [dbState.users, quotation?.technicianId, technicianId]);

  const technicianReviews = useMemo(() => {
    if (!technician) return [];
    return dbState.reviews.filter((rev) => rev.technicianId === technician.id);
  }, [dbState.reviews, technician]);

  const distanceInfo = useMemo(() => {
    const refLocation = bookingRecord?.location ?? customer?.location;
    if (!refLocation || !technician?.location) return null;
    const km = calculateHaversineKm(refLocation, technician.location);
    return {
      km,
      minutes: estimateTravelMinutes(km),
    };
  }, [bookingRecord?.location, customer?.location, technician?.location]);

  const handleAcceptOffer = () => {
    if (!bookingRecord || !quotation) return;
    setActionError(null);
    setActionSuccess(null);
    const res = selectTechnicianOffer(bookingRecord.id, quotation.id);
    if (res.error) {
      setActionError(res.error);
      return;
    }
    onAcceptedOffer(bookingRecord.id);
  };

  const handleSendCounterOffer = (e: React.FormEvent) => {
    e.preventDefault();
    if (!bookingRecord || !quotation) return;
    setActionError(null);
    setActionSuccess(null);

    const parsed = Number(counterRateInput);
    if (Number.isNaN(parsed) || parsed < 500) {
      setActionError('Please enter a counter-offer amount of at least Rs. 500.');
      return;
    }

    const res = counterOfferTechnicianRate(
      bookingRecord.id,
      quotation.id,
      parsed,
      counterNoteInput.trim() || undefined
    );
    if (res.error) {
      setActionError(res.error);
      return;
    }

    setShowCounterForm(false);
    setCounterRateInput('');
    setCounterNoteInput('');
    setActionSuccess(
      `Counter-offer of ${formatPKR(Math.round(parsed))} sent to ${technician?.fullName || quotation.technicianName}.`
    );
  };

  const canModifyOffer =
    Boolean(bookingRecord && quotation) &&
    bookingRecord?.status === 'searching' &&
    !bookingRecord?.assignedTechnicianId &&
    quotation?.status === 'rate_offered';

  return (
    <>
      <header className="sticky top-0 z-30 bg-[#F8F7F2]/95 backdrop-blur-md border-b border-[#087F5B]/10">
        <div className="max-w-4xl mx-auto px-4 sm:px-6 h-14 sm:h-16 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={onBack}
              aria-label="Back to quotations"
              className="w-10 h-10 rounded-xl bg-white hover:bg-[#EAF6F0]/70 border border-[#087F5B]/15 text-[#17352B] flex items-center justify-center transition-colors shrink-0"
            >
              <ArrowLeft className="w-5 h-5" />
            </button>
            <div className="min-w-0">
              <h1 className="font-display text-base sm:text-xl font-bold text-[#17352B] leading-tight truncate">
                Quotation Details
              </h1>
              <p className="text-[11px] sm:text-xs text-slate-500 leading-tight truncate">
                Review technician offer before confirming
              </p>
            </div>
          </div>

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
                      ? 'border-[#087F5B] text-[#087F5B] font-semibold'
                      : 'border-transparent text-slate-600 hover:text-[#17352B]'
                  }`}
                >
                  {navItem.label}
                </button>
              );
            })}
          </nav>
        </div>
      </header>

      <main className="flex-1 max-w-3xl w-full mx-auto px-4 sm:px-6 pt-5 pb-[calc(7rem+env(safe-area-inset-bottom))] lg:pb-12 overflow-x-hidden">
        {!bookingRecord || !quotation ? (
          <section
            role="alert"
            className="bg-white rounded-3xl border border-red-200 p-6 sm:p-8 text-center space-y-4 shadow-2xs mt-4"
          >
            <div className="w-12 h-12 rounded-full bg-red-50 text-red-600 flex items-center justify-center mx-auto">
              <AlertCircle className="w-6 h-6" />
            </div>
            <div className="space-y-1.5">
              <h2 className="font-display text-lg sm:text-xl font-bold text-[#17352B]">
                Quotation Not Available
              </h2>
              <p className="text-sm text-slate-600">
                This quotation could not be retrieved or is no longer active for your booking.
              </p>
            </div>
            <div className="flex flex-col sm:flex-row gap-3">
              <button
                type="button"
                onClick={onBack}
                className="w-full sm:flex-1 min-h-[46px] px-5 py-2.5 rounded-full bg-[#087F5B] text-white text-sm font-semibold"
              >
                Back to Quotations
              </button>
              <button
                type="button"
                onClick={onViewBookings}
                className="w-full sm:flex-1 min-h-[46px] px-5 py-2.5 rounded-full border border-[#087F5B]/20 text-[#17352B] text-sm font-semibold"
              >
                View My Bookings
              </button>
            </div>
          </section>
        ) : (
          <div className="space-y-5">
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
                className="p-3.5 rounded-2xl bg-[#EAF6F0] border border-[#087F5B]/25 text-xs sm:text-sm font-medium text-[#17352B] flex items-start gap-2.5"
              >
                <CheckCircle2 className="w-4 h-4 text-[#087F5B] shrink-0 mt-0.5" />
                <span>{actionSuccess}</span>
              </div>
            )}

            {/* Booking Context Summary */}
            <section className="rounded-2xl bg-[#EAF6F0]/85 border border-[#087F5B]/12 p-4 space-y-1">
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="font-semibold text-[#087F5B]">
                  {CATEGORY_DISPLAY_NAMES[bookingRecord.categoryId]}
                </span>
                <span className="font-mono text-slate-600 tabular-nums">
                  #{bookingRecord.id}
                </span>
              </div>
              <p className="font-display text-base font-bold text-[#17352B]">
                {bookingRecord.problemName}
              </p>
              <p className="text-xs text-slate-600 flex items-center gap-1.5">
                <MapPin className="w-3.5 h-3.5 text-[#087F5B] shrink-0" />
                <span>
                  {bookingRecord.addressLine
                    ? `${bookingRecord.addressLine}, ${bookingRecord.area}`
                    : bookingRecord.area}
                </span>
              </p>
            </section>

            {/* Quoted Offer Highlight Card */}
            <section className="bg-white rounded-3xl border border-[#087F5B]/15 p-5 sm:p-6 shadow-2xs space-y-4">
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div className="flex items-start gap-3.5 min-w-0">
                  <UserAvatar
                    name={technician?.fullName || quotation.technicianName}
                    imageUrl={technician?.profilePicture}
                    size="lg"
                  />
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <h2 className="font-display text-lg font-bold text-[#17352B]">
                        {technician?.fullName || quotation.technicianName}
                      </h2>
                      {technician?.verificationStatus === 'verified' && (
                        <span className="inline-flex items-center gap-1 text-xs font-semibold text-[#087F5B]">
                          <ShieldCheck className="w-4 h-4" />
                          <span>CNIC Verified</span>
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-slate-600">
                      {technician?.area}
                      {technician?.experienceYears
                        ? ` · ${technician.experienceYears} yrs experience`
                        : ''}
                      {technician && technician.completedJobsCount > 0
                        ? ` · ${technician.completedJobsCount} jobs completed`
                        : ''}
                    </p>
                    <p className="text-xs text-slate-600 inline-flex items-center gap-1.5 tabular-nums">
                      <Star className="w-3.5 h-3.5 text-amber-500 fill-amber-500" />
                      {technician && technician.reviewCount > 0
                        ? `${technician.rating.toFixed(1)} (${technician.reviewCount} reviews)`
                        : 'New verified specialist'}
                    </p>
                  </div>
                </div>

                <div className="sm:text-right">
                  <p className="text-xs text-slate-500">Quoted Rate</p>
                  <p className="font-display text-2xl font-bold text-[#087F5B] tabular-nums">
                    PKR {(quotation.offeredRate || 0).toLocaleString('en-PK')}
                  </p>
                  {distanceInfo && (
                    <p className="text-xs text-slate-600 mt-0.5 tabular-nums">
                      Est. arrival ~{distanceInfo.minutes} min ({formatDistanceKm(distanceInfo.km)})
                    </p>
                  )}
                </div>
              </div>

              {quotation.offerNote && (
                <div className="rounded-2xl bg-[#F8F7F2] border border-[#087F5B]/10 p-3.5 text-xs sm:text-sm text-slate-700">
                  <p className="font-semibold text-[#17352B] mb-1">Technician Note</p>
                  <p className="leading-relaxed">{quotation.offerNote}</p>
                </div>
              )}

              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-500 tabular-nums">
                <span className="inline-flex items-center gap-1.5">
                  <Clock className="w-3.5 h-3.5 text-[#087F5B]" />
                  Submitted{' '}
                  {new Date(
                    quotation.respondedAt || quotation.assignedAt
                  ).toLocaleString()}
                </span>
                <span>Matching score: {quotation.matchingScore}%</span>
              </div>

              {quotation.negotiationHistory && quotation.negotiationHistory.length > 0 && (
                <div className="pt-3 border-t border-slate-100 space-y-2">
                  <p className="text-xs font-semibold text-[#17352B]">
                    Quotation &amp; Counter-Offer History
                  </p>
                  <div className="space-y-1.5">
                    {quotation.negotiationHistory.map((entry, idx) => (
                      <div
                        key={`${entry.timestamp}-${idx}`}
                        className="rounded-xl bg-[#F8F7F2] border border-[#087F5B]/10 px-3 py-2 text-xs flex flex-wrap items-center justify-between gap-2"
                      >
                        <span className="text-slate-700">
                          <strong className="text-[#17352B]">
                            {entry.sender === 'technician'
                              ? technician?.fullName || quotation.technicianName
                              : 'You'}
                          </strong>{' '}
                          offered{' '}
                          <strong className="text-[#087F5B] tabular-nums">
                            {formatPKR(entry.rate)}
                          </strong>
                          {entry.note ? ` — "${entry.note}"` : ''}
                        </span>
                        <span className="text-[11px] text-slate-400 tabular-nums">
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

              {/* Customer Decision Actions */}
              {canModifyOffer && (
                <div className="pt-2 space-y-3">
                  {showCounterForm && (
                    <form
                      onSubmit={handleSendCounterOffer}
                      className="rounded-2xl bg-[#F8F7F2] border border-[#087F5B]/15 p-4 space-y-3"
                    >
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div>
                          <label
                            htmlFor="qd-counter-rate"
                            className="block text-xs font-semibold text-[#17352B] mb-1"
                          >
                            Your Counter-Offer (PKR)
                          </label>
                          <input
                            id="qd-counter-rate"
                            type="number"
                            min={500}
                            required
                            value={counterRateInput}
                            onChange={(e) => setCounterRateInput(e.target.value)}
                            placeholder="e.g. 2000"
                            className="w-full h-11 px-3.5 rounded-xl border border-[#087F5B]/20 bg-white text-sm tabular-nums focus:outline-none focus:ring-2 focus:ring-[#087F5B]"
                          />
                        </div>
                        <div>
                          <label
                            htmlFor="qd-counter-note"
                            className="block text-xs font-semibold text-[#17352B] mb-1"
                          >
                            Note (Optional)
                          </label>
                          <input
                            id="qd-counter-note"
                            type="text"
                            value={counterNoteInput}
                            onChange={(e) => setCounterNoteInput(e.target.value)}
                            placeholder="Optional message for technician"
                            className="w-full h-11 px-3.5 rounded-xl border border-[#087F5B]/20 bg-white text-sm focus:outline-none focus:ring-2 focus:ring-[#087F5B]"
                          />
                        </div>
                      </div>
                      <div className="flex flex-col-reverse sm:flex-row gap-2 justify-end">
                        <button
                          type="button"
                          onClick={() => setShowCounterForm(false)}
                          className="min-h-[42px] px-4 py-2 rounded-xl border border-slate-300 bg-white text-xs font-semibold text-slate-700"
                        >
                          Cancel
                        </button>
                        <button
                          type="submit"
                          className="min-h-[42px] px-4 py-2 rounded-xl bg-[#087F5B] hover:bg-[#066749] text-white text-xs font-semibold"
                        >
                          Send Counter-Offer
                        </button>
                      </div>
                    </form>
                  )}

                  <div className="flex flex-col sm:flex-row gap-3">
                    <button
                      type="button"
                      onClick={() => setShowCounterForm((prev) => !prev)}
                      className="w-full sm:flex-1 min-h-[48px] px-5 py-3 rounded-full border border-[#087F5B]/25 bg-white hover:bg-[#EAF6F0]/60 text-[#087F5B] text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors"
                    >
                      <MessageSquare className="w-4 h-4 shrink-0" />
                      <span>Send Counter-Offer</span>
                    </button>

                    <button
                      type="button"
                      onClick={handleAcceptOffer}
                      className="w-full sm:flex-1 min-h-[48px] px-5 py-3 rounded-full bg-[#087F5B] hover:bg-[#066749] text-white text-sm font-semibold inline-flex items-center justify-center gap-2 shadow-xs transition-colors"
                    >
                      <CheckCircle2 className="w-4 h-4 shrink-0" />
                      <span>Accept Offer &amp; Confirm</span>
                    </button>
                  </div>
                </div>
              )}
            </section>

            {/* About Technician & Customer Reviews */}
            {technician && (
              <section className="bg-white rounded-3xl border border-[#087F5B]/12 p-5 sm:p-6 shadow-2xs space-y-4">
                <div className="space-y-1.5">
                  <h3 className="font-display text-sm sm:text-base font-bold text-[#17352B]">
                    About {technician.fullName}
                  </h3>
                  <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">
                    {technician.bio}
                  </p>
                </div>

                {technician.skills.length > 0 && (
                  <div className="space-y-1">
                    <p className="text-xs font-semibold text-[#17352B]">Specialties</p>
                    <p className="text-xs text-slate-600">
                      {technician.skills.join(' · ')}
                    </p>
                  </div>
                )}

                <div className="pt-3 border-t border-slate-100 space-y-2">
                  <p className="text-xs sm:text-sm font-semibold text-[#17352B]">
                    Customer Reviews ({technicianReviews.length})
                  </p>
                  {technicianReviews.length === 0 ? (
                    <p className="text-xs text-slate-500">
                      No written reviews yet for this technician.
                    </p>
                  ) : (
                    <div className="divide-y divide-slate-100">
                      {technicianReviews.slice(0, 4).map((review) => (
                        <ReviewListItem key={review.id} review={review} />
                      ))}
                    </div>
                  )}
                </div>
              </section>
            )}
          </div>
        )}
      </main>
    </>
  );
};
