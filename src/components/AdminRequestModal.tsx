import React, { useEffect, useState } from 'react';
import { Clock, MapPin, ShieldCheck, X } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { formatPKR, HOME_SERVICE_CATEGORIES } from '../data/servicesCatalog';
import { AdminBookingDetails, Technician } from '../types/fixnow';
import { TechnicianReviewCard } from './TechnicianReviewCard';

interface AdminRequestModalProps {
  request: AdminBookingDetails | null;
  requestId: string | null;
  loading: boolean;
  detailError: string | null;
  eligibleTechnicians: Technician[];
  actionBusy: boolean;
  actionError: string | null;
  actionSuccess: string | null;
  onClose: () => void;
  onRetry: () => void;
  onCancel: (reason: string) => void;
  onReassign: (technicianId: string, reason: string) => void;
}

export const AdminRequestModal: React.FC<AdminRequestModalProps> = ({
  request,
  requestId,
  loading,
  detailError,
  eligibleTechnicians,
  actionBusy,
  actionError,
  actionSuccess,
  onClose,
  onRetry,
  onCancel,
  onReassign,
}) => {
  const { dbState } = useAuth();
  const [reason, setReason] = useState('');
  const [technicianId, setTechnicianId] = useState('');
  const [confirmAction, setConfirmAction] = useState<'cancel' | 'reassign' | null>(null);

  useEffect(() => {
    setReason('');
    setTechnicianId('');
    setConfirmAction(null);
  }, [request?.id]);

  if (!request) {
    if (!requestId) return null;
    return (
      <div
        className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/50 backdrop-blur-xs p-0 sm:p-4"
        role="dialog"
        aria-modal="true"
        aria-label={`Admin booking ${requestId}`}
      >
        <div className="w-full max-w-xl bg-white rounded-t-3xl sm:rounded-3xl shadow-2xl p-6 space-y-4">
          <div className="flex items-center justify-between gap-3">
            <div>
              <p className="font-mono text-xs text-slate-500 break-all">{requestId}</p>
              <h2 className="font-display text-lg font-semibold text-[#0B1B36]">
                Booking details
              </h2>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close booking details"
              className="w-10 h-10 rounded-xl flex items-center justify-center text-slate-500 hover:bg-slate-100"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
          {loading ? (
            <p role="status" className="rounded-xl bg-slate-50 p-4 text-xs text-slate-600">
              Loading booking details…
            </p>
          ) : (
            <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-xs text-rose-900">
              <p>{detailError || 'Booking details are unavailable.'}</p>
              <button
                type="button"
                onClick={onRetry}
                className="mt-3 rounded-xl border border-rose-300 bg-white px-4 py-2 font-semibold"
              >
                Retry
              </button>
            </div>
          )}
        </div>
      </div>
    );
  }

  const category = HOME_SERVICE_CATEGORIES.find((item) => item.id === request.categoryId);
  const review =
    request.review ?? dbState.reviews.find((item) => item.requestId === request.id);
  const canCancel = !['in_progress', 'completed', 'cancelled'].includes(request.status);
  const canReassign = ['searching', 'assigned'].includes(request.status);
  const canSubmitReason = reason.trim().length >= 5 && reason.trim().length <= 240;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/50 backdrop-blur-xs p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label={`Admin booking ${request.id}`}
    >
      <div className="w-full max-w-3xl bg-white rounded-t-3xl sm:rounded-3xl shadow-2xl max-h-[92vh] flex flex-col overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between gap-4 shrink-0">
          <div className="min-w-0">
            <p className="font-mono text-xs text-slate-500 break-all">
              {request.id} · <span className="font-sans">{category?.name || request.categoryId}</span> ·{' '}
              <span
                className={`font-sans capitalize font-semibold ${
                  request.urgency === 'urgent' ? 'text-rose-700' : 'text-slate-700'
                }`}
              >
                {request.urgency} priority
              </span>
            </p>
            <h2 className="font-display text-lg sm:text-xl font-semibold text-[#0B1B36] truncate">
              {request.problemName}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close booking details"
            className="w-10 h-10 rounded-xl flex items-center justify-center text-slate-500 hover:bg-slate-100 shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-5 sm:p-6 space-y-6">
          <section className="p-4 rounded-2xl bg-slate-50 border border-slate-200/80 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3 text-xs">
              <p className="font-semibold text-slate-900">Customer: {request.customerName}</p>
              <span className="font-semibold capitalize text-emerald-700">
                {request.status.replace(/_/g, ' ')}
              </span>
            </div>
            <p className="text-sm text-slate-700 leading-relaxed">{request.description}</p>
            <div className="flex flex-wrap items-center justify-between gap-3 text-xs text-slate-500 pt-2 border-t border-slate-200/70">
              <span className="inline-flex items-center gap-1.5">
                <MapPin className="w-3.5 h-3.5" />
                Service area: {request.area}
              </span>
              <span className="inline-flex items-center gap-1.5 font-medium text-slate-800">
                <ShieldCheck className="w-3.5 h-3.5 text-emerald-700" />
                Technician: {request.assignedTechnicianName || 'Pending assignment'}
              </span>
            </div>
            <div className="flex flex-wrap gap-x-6 gap-y-2 border-t border-slate-200/70 pt-3 text-xs">
              {request.customerProposedRate !== undefined && (
                <span className="text-slate-600">
                  Customer proposed: <strong>{formatPKR(request.customerProposedRate)}</strong>
                </span>
              )}
              {request.agreedRate !== undefined && (
                <span className="text-slate-600">
                  Current agreed rate: <strong>{formatPKR(request.agreedRate)}</strong>
                </span>
              )}
            </div>
          </section>

          <section className="space-y-2.5">
            <h3 className="font-display text-sm sm:text-base font-semibold text-slate-900">
              Assignment and quotation history
            </h3>
            {request.assignments.length === 0 ? (
              <p className="rounded-xl bg-slate-50 p-3 text-xs text-slate-500">
                No technician offers have been recorded for this booking.
              </p>
            ) : (
              <div className="space-y-2">
                {request.assignments.map((assignment) => (
                  <div
                    key={assignment.id}
                    className="rounded-xl border border-slate-200 bg-white p-3.5 text-xs"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div>
                        <p className="font-semibold text-slate-900">{assignment.technicianName}</p>
                        <p className="text-[11px] text-slate-500 break-all">
                          Assignment {assignment.id}
                        </p>
                      </div>
                      <span className="rounded-full bg-emerald-50 px-2.5 py-1 font-semibold capitalize text-emerald-800">
                        {assignment.status.replace(/_/g, ' ')}
                        {assignment.negotiationStatus
                          ? ` · ${assignment.negotiationStatus.replace(/_/g, ' ')}`
                          : ''}
                      </span>
                    </div>
                    <div className="mt-2 flex flex-wrap gap-x-5 gap-y-1 text-slate-600">
                      {assignment.offeredRate !== undefined && (
                        <span>Quotation: {formatPKR(assignment.offeredRate)}</span>
                      )}
                      {assignment.customerCounterRate !== undefined && (
                        <span>Customer counteroffer: {formatPKR(assignment.customerCounterRate)}</span>
                      )}
                      <span>
                        {new Date(assignment.assignedAt).toLocaleString([], {
                          dateStyle: 'short',
                          timeStyle: 'short',
                        })}
                      </span>
                    </div>
                    {assignment.offerNote && (
                      <p className="mt-2 text-slate-600">{assignment.offerNote}</p>
                    )}
                    {assignment.rejectionReason && (
                      <p className="mt-2 text-rose-700">{assignment.rejectionReason}</p>
                    )}
                  </div>
                ))}
                {request.assignmentsLimited && (
                  <p className="text-[11px] text-amber-800">
                    Assignment history is limited to the latest 100 records.
                  </p>
                )}
              </div>
            )}
          </section>

          {request.estimate && (
            <section className="rounded-2xl border border-slate-200 p-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h3 className="font-display text-sm font-bold text-[#0B1B36]">
                  Estimate Breakdown
                </h3>
                <span className="text-xs font-semibold capitalize text-emerald-700">
                  {request.estimate.status.replace(/_/g, ' ')}
                </span>
              </div>
              <div className="grid grid-cols-3 gap-2 text-xs bg-slate-50 p-3 rounded-xl tabular-nums">
                <div>
                  <p className="text-slate-500">Labour</p>
                  <p className="font-semibold text-slate-900">{formatPKR(request.estimate.labourCost)}</p>
                </div>
                <div>
                  <p className="text-slate-500">Parts</p>
                  <p className="font-semibold text-slate-900">{formatPKR(request.estimate.partsCost)}</p>
                </div>
                <div>
                  <p className="text-slate-500">Total</p>
                  <p className="font-bold text-emerald-700">{formatPKR(request.estimate.totalCost)}</p>
                </div>
              </div>
              {request.estimate.notes && (
                <p className="text-xs text-slate-600">{request.estimate.notes}</p>
              )}
            </section>
          )}

          {request.matchingCandidates && request.matchingCandidates.length > 0 && (
            <section className="space-y-2.5">
              <h3 className="font-display text-sm font-semibold text-slate-900">
                Initial dispatch candidates
              </h3>
              <div className="divide-y divide-slate-100 border border-slate-200 rounded-2xl overflow-hidden">
                {request.matchingCandidates.map((candidate, index) => (
                  <div
                    key={candidate.technicianId}
                    className="p-3.5 bg-white flex items-center justify-between gap-3 text-xs"
                  >
                    <div>
                      <p className="font-semibold text-slate-900">
                        #{index + 1} {candidate.technicianName}
                      </p>
                      <p className="text-[11px] text-slate-500">
                        {candidate.area} · Skill {candidate.skillScore}% · Area {candidate.areaScore}% · Reliability {candidate.reliabilityScore}%
                      </p>
                    </div>
                    <span className="font-display font-bold text-emerald-700 tabular-nums">
                      {candidate.totalScore}%
                    </span>
                  </div>
                ))}
              </div>
            </section>
          )}

          {review && (
            <TechnicianReviewCard
              requestId={request.id}
              technicianName={request.assignedTechnicianName || 'Assigned Technician'}
              existingReview={review}
              canSubmit={false}
            />
          )}

          <section className="space-y-2.5">
            <h3 className="font-display text-sm sm:text-base font-semibold text-slate-900">
              Booking status history
            </h3>
            {request.statusHistory.length === 0 ? (
              <p className="rounded-xl bg-slate-50 p-3 text-xs text-slate-500">
                No status history is available.
              </p>
            ) : (
              <ol className="space-y-2">
                {request.statusHistory.map((item, index) => (
                  <li
                    key={`${item.status}-${item.timestamp}-${index}`}
                    className="p-3 rounded-xl bg-slate-50 border border-slate-200/80 flex items-start justify-between gap-3"
                  >
                    <div className="flex items-start gap-2.5">
                      <Clock className="w-3.5 h-3.5 text-emerald-700 shrink-0 mt-0.5" />
                      <div>
                        <p className="text-xs font-semibold text-slate-900 capitalize">
                          {item.status.replace(/_/g, ' ')}
                        </p>
                        {item.note && (
                          <p className="text-[11px] text-slate-600 mt-0.5">{item.note}</p>
                        )}
                      </div>
                    </div>
                    <span className="text-[11px] text-slate-400 tabular-nums shrink-0">
                      {new Date(item.timestamp).toLocaleString([], {
                        dateStyle: 'short',
                        timeStyle: 'short',
                      })}
                    </span>
                  </li>
                ))}
              </ol>
            )}
          </section>

          <section className="rounded-2xl border border-emerald-200 bg-emerald-50/60 p-4 space-y-3">
            <div>
              <h3 className="font-display text-sm font-semibold text-[#0D3B20]">
                Administrative booking actions
              </h3>
              <p className="mt-1 text-[11px] text-slate-600">
                A reason is required and recorded in the admin action history. No customer contact,
                precise address, or private chat is shown here.
              </p>
            </div>
            <label className="block text-xs font-semibold text-slate-700">
              Reason
              <textarea
                value={reason}
                onChange={(event) => {
                  setReason(event.target.value);
                  setConfirmAction(null);
                }}
                maxLength={240}
                rows={2}
                className="mt-1.5 w-full rounded-xl border border-emerald-200 bg-white px-3 py-2 text-xs font-normal focus:outline-none focus:ring-2 focus:ring-emerald-600"
                placeholder="Enter at least 5 characters"
              />
            </label>
            {canReassign && (
              <label className="block text-xs font-semibold text-slate-700">
                New technician
                <select
                  value={technicianId}
                  onChange={(event) => {
                    setTechnicianId(event.target.value);
                    setConfirmAction(null);
                  }}
                  className="mt-1.5 w-full rounded-xl border border-emerald-200 bg-white px-3 py-2.5 text-xs font-normal focus:outline-none focus:ring-2 focus:ring-emerald-600"
                >
                  <option value="">Select an online, verified technician</option>
                  {eligibleTechnicians
                    .filter((technician) => technician.id !== request.assignedTechnicianId)
                    .map((technician) => (
                      <option key={technician.id} value={technician.id}>
                        {technician.fullName} · {technician.availability}
                      </option>
                    ))}
                </select>
                <span className="mt-1 block font-normal text-slate-500">
                  The booking returns to searching; the customer must still approve the new quotation.
                </span>
              </label>
            )}

            {actionError && (
              <p role="alert" className="rounded-lg bg-rose-50 px-3 py-2 text-xs text-rose-800">
                {actionError}
              </p>
            )}
            {actionSuccess && (
              <p role="status" className="rounded-lg bg-white px-3 py-2 text-xs text-emerald-800">
                {actionSuccess}
              </p>
            )}

            {confirmAction ? (
              <div className="rounded-xl border border-amber-300 bg-amber-50 p-3 space-y-2">
                <p className="text-xs font-semibold text-amber-900">
                  {confirmAction === 'cancel'
                    ? 'Confirm cancellation? Open technician offers will be withdrawn.'
                    : 'Confirm new offer? The current assignment will end and customer approval will remain required.'}
                </p>
                <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2">
                  <button
                    type="button"
                    disabled={actionBusy}
                    onClick={() => setConfirmAction(null)}
                    className="px-4 py-2 rounded-xl border border-slate-300 bg-white text-slate-700 text-xs font-semibold disabled:opacity-60"
                  >
                    Keep booking
                  </button>
                  <button
                    type="button"
                    disabled={
                      actionBusy ||
                      !canSubmitReason ||
                      (confirmAction === 'reassign' && !technicianId)
                    }
                    onClick={() => {
                      if (confirmAction === 'cancel') onCancel(reason.trim());
                      else onReassign(technicianId, reason.trim());
                    }}
                    className="px-4 py-2 rounded-xl bg-[#16803C] hover:bg-[#11662F] text-white text-xs font-semibold disabled:opacity-60"
                  >
                    {actionBusy ? 'Saving…' : 'Confirm action'}
                  </button>
                </div>
              </div>
            ) : (
              <div className="flex flex-col sm:flex-row gap-2">
                {canCancel && (
                  <button
                    type="button"
                    disabled={!canSubmitReason || actionBusy}
                    onClick={() => setConfirmAction('cancel')}
                    className="flex-1 px-4 py-2.5 rounded-xl border border-rose-300 bg-white text-rose-800 text-xs font-semibold disabled:opacity-50"
                  >
                    Cancel booking
                  </button>
                )}
                {canReassign && (
                  <button
                    type="button"
                    disabled={!canSubmitReason || !technicianId || actionBusy}
                    onClick={() => setConfirmAction('reassign')}
                    className="flex-1 px-4 py-2.5 rounded-xl bg-[#16803C] hover:bg-[#11662F] text-white text-xs font-semibold disabled:opacity-50"
                  >
                    Offer to new technician
                  </button>
                )}
              </div>
            )}
          </section>
        </div>

        <div className="px-6 py-4 border-t border-slate-200 flex justify-end shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="w-full sm:w-auto px-5 py-2.5 rounded-xl border border-slate-300 text-slate-700 hover:bg-slate-50 text-xs font-semibold min-h-[44px] inline-flex items-center justify-center text-center"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
};
