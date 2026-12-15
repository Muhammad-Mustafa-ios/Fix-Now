import React from 'react';
import { Clock, MapPin, ShieldCheck, X } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { formatPKR, HOME_SERVICE_CATEGORIES } from '../data/servicesCatalog';
import { ServiceRequest, Technician } from '../types/fixnow';
import { formatCoordinates } from '../utils/geo';
import { TechnicianReviewCard } from './TechnicianReviewCard';
import { UserAvatar } from './UserAvatar';

interface AdminRequestModalProps {
  request: ServiceRequest | null;
  onClose: () => void;
}

export const AdminRequestModal: React.FC<AdminRequestModalProps> = ({
  request,
  onClose,
}) => {
  const { dbState } = useAuth();

  if (!request) return null;

  const category = HOME_SERVICE_CATEGORIES.find((c) => c.id === request.categoryId);
  const customerUser = dbState.users.find((u) => u.id === request.customerId);
  const assignedTechUser = request.assignedTechnicianId
    ? (dbState.users.find(
        (u) => u.id === request.assignedTechnicianId && u.role === 'technician'
      ) as Technician | undefined)
    : undefined;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/50 backdrop-blur-xs p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label={`Admin Inspection ${request.id}`}
    >
      <div className="w-full max-w-2xl bg-white rounded-t-3xl sm:rounded-3xl shadow-2xl max-h-[92vh] flex flex-col overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between gap-4 shrink-0">
          <div>
            <p className="font-mono text-xs text-slate-500">
              {request.id} · <span className="font-sans">{category?.name || request.categoryId}</span> ·{' '}
              <span
                className={`font-sans capitalize font-semibold ${
                  request.urgency === 'urgent' ? 'text-rose-700' : 'text-slate-700'
                }`}
              >
                {request.urgency} priority
              </span>
            </p>
            <h2 className="font-display text-lg sm:text-xl font-semibold text-[#0B1B36]">
              {request.problemName}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close request inspection"
            className="w-10 h-10 rounded-xl flex items-center justify-center text-slate-500 hover:bg-slate-100"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-6 space-y-6">
          {/* Customer & Assignment Overview */}
          <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200/80 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3 text-xs">
              <div className="flex items-center gap-2.5">
                <UserAvatar
                  name={request.customerName}
                  imageUrl={customerUser?.profilePicture}
                  size="sm"
                />
                <div>
                  <p className="font-semibold text-slate-900">
                    Customer: {request.customerName}
                  </p>
                  {customerUser?.phone && (
                    <p className="text-[11px] text-slate-500">{customerUser.phone}</p>
                  )}
                </div>
              </div>
              <span className="font-semibold capitalize text-emerald-700">
                {request.status.replace('_', ' ')}
              </span>
            </div>

            <p className="text-sm text-slate-700 leading-relaxed">{request.description}</p>

            <div className="flex flex-wrap items-center justify-between gap-3 text-xs text-slate-500 pt-2 border-t border-slate-200/70">
              <div className="space-y-1">
                <span className="inline-flex items-center gap-1.5">
                  <MapPin className="w-3.5 h-3.5" />
                  {request.addressLine ? `${request.addressLine}, ${request.area}` : request.area}
                </span>
                {request.location && (
                  <p className="text-[11px] font-mono text-slate-500">
                    GPS: {formatCoordinates(request.location.lat, request.location.lng)}
                  </p>
                )}
              </div>

              <div className="flex items-center gap-2">
                {assignedTechUser && (
                  <UserAvatar
                    name={assignedTechUser.fullName}
                    imageUrl={assignedTechUser.profilePicture}
                    size="sm"
                  />
                )}
                <div>
                  <span className="inline-flex items-center gap-1.5 font-medium text-slate-800">
                    <ShieldCheck className="w-3.5 h-3.5 text-emerald-700" />
                    Technician: {request.assignedTechnicianName || 'Pending Assignment'}
                  </span>
                  {assignedTechUser?.cnicNumber && (
                    <p className="text-[11px] font-mono text-slate-500">
                      CNIC: {assignedTechUser.cnicNumber}
                    </p>
                  )}
                </div>
              </div>
            </div>
          </div>

          {/* Estimate Details */}
          {request.estimate && (
            <div className="rounded-2xl border border-slate-200 p-4 space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="font-display text-sm font-bold text-[#0B1B36]">
                  Estimate Breakdown ({request.estimate.id})
                </h3>
                <span className="text-xs font-semibold capitalize text-emerald-700">
                  {request.estimate.status}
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
            </div>
          )}

          {/* Customer Review */}
          {(() => {
            const reqReview =
              request.review ?? dbState.reviews.find((r) => r.requestId === request.id);
            if (!reqReview) return null;
            return (
              <TechnicianReviewCard
                requestId={request.id}
                technicianName={
                  assignedTechUser?.fullName ||
                  request.assignedTechnicianName ||
                  'Assigned Technician'
                }
                technicianPicture={assignedTechUser?.profilePicture}
                existingReview={reqReview}
                canSubmit={false}
              />
            );
          })()}

          {/* Matching Candidates Score Snapshot */}
          {request.matchingCandidates && request.matchingCandidates.length > 0 && (
            <div className="space-y-2.5">
              <h3 className="font-display text-sm sm:text-base font-semibold text-slate-900">
                Ranked Matching Candidates
              </h3>
              <div className="divide-y divide-slate-100 border border-slate-200 rounded-2xl overflow-hidden">
                {request.matchingCandidates.map((cand, index) => (
                  <div
                    key={cand.technicianId}
                    className="p-3.5 bg-white flex items-center justify-between gap-3 text-xs"
                  >
                    <div>
                      <p className="font-semibold text-slate-900">
                        #{index + 1} {cand.technicianName}
                      </p>
                      <p className="text-[11px] text-slate-500">
                        {cand.area} · Skill {cand.skillScore}% · Area {cand.areaScore}% · Reliability {cand.reliabilityScore}%
                      </p>
                    </div>
                    <span className="font-display font-bold text-emerald-700 tabular-nums">
                      {cand.totalScore}%
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Status History */}
          <div className="space-y-2.5">
            <h3 className="font-display text-sm sm:text-base font-semibold text-slate-900">
              Audit Status Timeline
            </h3>
            <ol className="space-y-2">
              {request.statusHistory.map((item, idx) => (
                <li
                  key={`${item.status}-${idx}`}
                  className="p-3 rounded-xl bg-slate-50 border border-slate-200/80 flex items-start justify-between gap-3"
                >
                  <div className="flex items-start gap-2.5">
                    <Clock className="w-3.5 h-3.5 text-emerald-700 shrink-0 mt-0.5" />
                    <div>
                      <p className="text-xs font-semibold text-slate-900 capitalize">
                        {item.status.replace('_', ' ')}
                      </p>
                      {item.note && <p className="text-[11px] text-slate-600 mt-0.5">{item.note}</p>}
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
          </div>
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
