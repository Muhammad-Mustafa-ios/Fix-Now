import React, { useMemo, useState } from 'react';
import {
  Activity,
  AlertCircle,
  Ban,
  BarChart3,
  CheckCircle2,
  ClipboardList,
  Eye,
  History,
  IdCard,
  MapPin,
  RotateCcw,
  Search,
  ShieldCheck,
  Star,
  Users,
  X,
  XCircle,
} from 'lucide-react';
import { AdminRequestModal } from '../components/AdminRequestModal';
import { AppShell, NavDestination } from '../components/AppShell';
import { GpsMapMarkerItem, LiveGpsMap } from '../components/LiveGpsMap';
import { ReviewListItem, StarRatingDisplay } from '../components/TechnicianReviewCard';
import { UserAvatar } from '../components/UserAvatar';
import { useAuth } from '../context/AuthContext';
import { formatPKR } from '../data/servicesCatalog';
import { AdminTab, AdminUser, Technician, VerificationStatus } from '../types/fixnow';

const ADMIN_NAV: NavDestination[] = [
  { id: 'overview', label: 'Analytics', icon: BarChart3 },
  { id: 'technicians', label: 'Technicians', icon: Users },
  { id: 'requests', label: 'Requests', icon: ClipboardList },
  { id: 'actions', label: 'Action Log', icon: History },
];

export const AdminDashboard: React.FC = () => {
  const {
    currentUser,
    dbState,
    performAdminTechnicianAction,
    undoLastAdminAction,
  } = useAuth();
  const admin = currentUser as AdminUser;

  const [activeTab, setActiveTab] = useState<AdminTab>('overview');
  const [techFilter, setTechFilter] = useState<'all' | VerificationStatus>('all');
  const [techQuery, setTechQuery] = useState('');
  const [requestQuery, setRequestQuery] = useState('');
  const [requestStatusFilter, setRequestStatusFilter] = useState<
    'all' | 'active' | 'urgent' | 'completed' | 'cancelled'
  >('all');
  const [selectedRequestId, setSelectedRequestId] = useState<string | null>(null);
  const [inspectingTechnicianId, setInspectingTechnicianId] = useState<string | null>(null);

  const [adminFeedback, setAdminFeedback] = useState<{ ok: boolean; text: string } | null>(null);
  const [reasonTarget, setReasonTarget] = useState<{
    techId: string;
    techName: string;
    actionType: 'reject_technician' | 'suspend_technician';
  } | null>(null);
  const [actionReason, setActionReason] = useState('');

  const customers = useMemo(
    () => dbState.users.filter((u) => u.role === 'customer'),
    [dbState.users]
  );

  const technicians = useMemo(
    () => dbState.users.filter((u): u is Technician => u.role === 'technician'),
    [dbState.users]
  );

  const verifiedCount = technicians.filter((t) => t.verificationStatus === 'verified').length;
  const pendingCount = technicians.filter((t) => t.verificationStatus === 'pending').length;

  const activeRequests = dbState.requests.filter(
    (r) => r.status !== 'completed' && r.status !== 'cancelled'
  );
  const completedRequests = dbState.requests.filter((r) => r.status === 'completed');
  const urgentRequests = dbState.requests.filter((r) => r.urgency === 'urgent');

  const completedRevenue = useMemo(
    () => dbState.history.reduce((sum, rec) => sum + rec.finalCost, 0),
    [dbState.history]
  );

  const totalReqSafe = Math.max(1, dbState.requests.length);

  const topUndoableAction = useMemo(
    () => dbState.adminActions.find((a) => a.reversible && !a.undone && a.previousState) ?? null,
    [dbState.adminActions]
  );

  const filteredTechnicians = technicians.filter((t) => {
    const matchesTab = techFilter === 'all' || t.verificationStatus === techFilter;
    const q = techQuery.trim().toLowerCase();
    const matchesSearch =
      !q ||
      t.fullName.toLowerCase().includes(q) ||
      t.email.toLowerCase().includes(q) ||
      t.area.toLowerCase().includes(q) ||
      (t.cnicNumber || '').toLowerCase().includes(q) ||
      t.skills.some((s) => s.toLowerCase().includes(q));
    return matchesTab && matchesSearch;
  });

  const filteredRequests = dbState.requests.filter((r) => {
    const q = requestQuery.trim().toLowerCase();
    const matchesSearch =
      !q ||
      r.id.toLowerCase().includes(q) ||
      r.problemName.toLowerCase().includes(q) ||
      r.customerName.toLowerCase().includes(q) ||
      r.area.toLowerCase().includes(q) ||
      (r.assignedTechnicianName?.toLowerCase().includes(q) ?? false);

    if (!matchesSearch) return false;
    if (requestStatusFilter === 'active') {
      return r.status !== 'completed' && r.status !== 'cancelled';
    }
    if (requestStatusFilter === 'urgent') return r.urgency === 'urgent';
    if (requestStatusFilter === 'completed') return r.status === 'completed';
    if (requestStatusFilter === 'cancelled') return r.status === 'cancelled';
    return true;
  });

  const selectedRequest = selectedRequestId
    ? dbState.requests.find((r) => r.id === selectedRequestId) ?? null
    : null;

  const inspectingTechnician = inspectingTechnicianId
    ? technicians.find((t) => t.id === inspectingTechnicianId) ?? null
    : null;

  const inspectingTechReviews = useMemo(
    () =>
      inspectingTechnician
        ? dbState.reviews.filter((r) => r.technicianId === inspectingTechnician.id)
        : [],
    [dbState.reviews, inspectingTechnician]
  );

  const adminMapMarkers: GpsMapMarkerItem[] = useMemo(() => {
    const markers: GpsMapMarkerItem[] = [];
    technicians.forEach((tech) => {
      if (!tech.location) return;
      markers.push({
        id: `admin-tech-${tech.id}`,
        kind:
          tech.availability === 'online'
            ? 'technician_online'
            : tech.availability === 'busy'
              ? 'technician_busy'
              : 'technician_offline',
        position: { lat: tech.location.lat, lng: tech.location.lng },
        title: tech.fullName,
        subtitle: `${tech.area} · ${tech.verificationStatus} · ${tech.availability}`,
        meta: `${formatPKR(tech.hourlyRate)}/visit`,
        updatedAt: tech.location.updatedAt,
      });
    });

    activeRequests.forEach((req) => {
      if (!req.location) return;
      markers.push({
        id: `admin-req-${req.id}`,
        kind: 'request',
        position: { lat: req.location.lat, lng: req.location.lng },
        title: `${req.problemName} (${req.id})`,
        subtitle: `${req.customerName} · ${req.area}`,
        meta: req.assignedTechnicianName ? `Assigned: ${req.assignedTechnicianName}` : req.status.replace('_', ' '),
        updatedAt: req.location.updatedAt,
        actionLabel: 'Inspect Request',
        onAction: () => setSelectedRequestId(req.id),
      });
    });

    return markers;
  }, [activeRequests, technicians]);

  const handleTechAction = (
    techId: string,
    actionType: 'verify_technician' | 'reject_technician' | 'suspend_technician' | 'reactivate_technician',
    reason?: string
  ) => {
    setAdminFeedback(null);
    const res = performAdminTechnicianAction(techId, actionType, reason);
    if (res.error) {
      setAdminFeedback({ ok: false, text: res.error });
      return;
    }
    setReasonTarget(null);
    setActionReason('');
    if (res.technician && res.action) {
      setAdminFeedback({
        ok: true,
        text: `${res.technician.fullName}: ${res.action.summary}`,
      });
    }
  };

  const handleUndo = () => {
    setAdminFeedback(null);
    const res = undoLastAdminAction();
    if (res.error) {
      setAdminFeedback({ ok: false, text: res.error });
      return;
    }
    if (res.undoneAction && res.technician) {
      setAdminFeedback({
        ok: true,
        text: `Undid "${res.undoneAction.actionType.replace('_', ' ')}" — ${res.technician.fullName} restored to "${res.technician.verificationStatus}".`,
      });
    }
  };

  const renderFeedbackBanner = () =>
    adminFeedback ? (
      <div
        role="alert"
        className={`p-3.5 rounded-2xl border text-xs font-medium flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
          adminFeedback.ok
            ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
            : 'bg-rose-50 border-rose-200 text-rose-800'
        }`}
      >
        <div className="flex items-start gap-2.5">
          {adminFeedback.ok ? (
            <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-emerald-700" />
          ) : (
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-rose-600" />
          )}
          <span>{adminFeedback.text}</span>
        </div>

        {adminFeedback.ok && topUndoableAction && (
          <button
            type="button"
            onClick={handleUndo}
            className="w-full sm:w-auto px-3.5 py-2 rounded-xl bg-white border border-emerald-300 text-emerald-800 hover:bg-emerald-100/60 text-xs font-semibold inline-flex items-center justify-center text-center gap-1.5 shrink-0 min-h-[38px]"
          >
            <RotateCcw className="w-3.5 h-3.5 shrink-0" />
            <span>Undo</span>
          </button>
        )}
      </div>
    ) : null;

  return (
    <AppShell
      roleLabel="Administrator Console"
      navItems={ADMIN_NAV}
      activeNavId={activeTab}
      onSelectNav={(id) => setActiveTab(id as AdminTab)}
      primaryActionLabel={pendingCount > 0 ? `Review Queue (${pendingCount})` : 'Technicians'}
      onPrimaryAction={() => {
        setActiveTab('technicians');
        setTechFilter(pendingCount > 0 ? 'pending' : 'all');
      }}
    >
      {activeTab === 'overview' && (
        <div className="space-y-8">
          <section className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
            <div>
              <p className="text-xs font-medium text-emerald-700">
                {admin.department} · {admin.fullName}
              </p>
              <h1 className="font-display text-2xl sm:text-3xl font-bold text-[#0B1B36] mt-1">
                FixNow Pakistan Analytics
              </h1>
            </div>
            <p className="text-xs text-slate-500 tabular-nums">
              Recorded Completed Volume: <span className="font-bold text-slate-900">{formatPKR(completedRevenue)}</span>
            </p>
          </section>

          {renderFeedbackBanner()}

          {/* 8-Metric System Analytics Grid */}
          <section className="grid grid-cols-2 md:grid-cols-4 gap-4">
            <div className="bg-white rounded-2xl border border-slate-200 p-5">
              <p className="text-xs text-slate-500">Total Customers</p>
              <p className="font-display text-2xl font-bold text-slate-900 mt-1 tabular-nums">
                {customers.length}
              </p>
            </div>
            <div className="bg-white rounded-2xl border border-slate-200 p-5">
              <p className="text-xs text-slate-500">Total Technicians</p>
              <p className="font-display text-2xl font-bold text-slate-900 mt-1 tabular-nums">
                {technicians.length}
              </p>
            </div>
            <div className="bg-white rounded-2xl border border-slate-200 p-5">
              <p className="text-xs text-slate-500">Verified Technicians</p>
              <p className="font-display text-2xl font-bold text-emerald-700 mt-1 tabular-nums">
                {verifiedCount}
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                setActiveTab('technicians');
                setTechFilter('pending');
              }}
              className="text-left bg-white rounded-2xl border border-slate-200 hover:border-amber-400 p-5 transition-colors"
            >
              <p className="text-xs text-slate-500">Pending Verifications</p>
              <p className="font-display text-2xl font-bold text-amber-600 mt-1 tabular-nums">
                {pendingCount}
              </p>
            </button>
            <div className="bg-white rounded-2xl border border-slate-200 p-5">
              <p className="text-xs text-slate-500">Total Requests</p>
              <p className="font-display text-2xl font-bold text-slate-900 mt-1 tabular-nums">
                {dbState.requests.length}
              </p>
            </div>
            <div className="bg-white rounded-2xl border border-slate-200 p-5">
              <p className="text-xs text-slate-500">Active Requests</p>
              <p className="font-display text-2xl font-bold text-[#0B1B36] mt-1 tabular-nums">
                {activeRequests.length}
              </p>
            </div>
            <div className="bg-white rounded-2xl border border-slate-200 p-5">
              <p className="text-xs text-slate-500">Completed Requests</p>
              <p className="font-display text-2xl font-bold text-emerald-700 mt-1 tabular-nums">
                {completedRequests.length}
              </p>
            </div>
            <div className="bg-white rounded-2xl border border-slate-200 p-5">
              <p className="text-xs text-slate-500">Urgent Requests</p>
              <p className="font-display text-2xl font-bold text-rose-700 mt-1 tabular-nums">
                {urgentRequests.length}
              </p>
            </div>
          </section>

          {/* Visual Distribution & Pending Review Queue */}
          <section className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <div className="lg:col-span-6 bg-white rounded-2xl border border-slate-200 p-6 space-y-5">
              <div className="flex items-center justify-between">
                <h2 className="font-display text-base sm:text-lg font-semibold text-slate-900">
                  Home Service Demand
                </h2>
                <Activity className="w-4 h-4 text-emerald-700" />
              </div>

              <div className="space-y-4">
                {(
                  [
                    { id: 'electrical', label: 'Electrical Services', color: 'bg-[#0B1B36]' },
                    { id: 'plumbing', label: 'Plumbing Services', color: 'bg-emerald-700' },
                    { id: 'appliance', label: 'Appliance & Cooling', color: 'bg-cyan-700' },
                    { id: 'carpentry', label: 'Carpentry & Handyman', color: 'bg-amber-600' },
                  ] as const
                ).map((cat) => {
                  const count = dbState.requests.filter((r) => r.categoryId === cat.id).length;
                  const pct = Math.round((count / totalReqSafe) * 100);
                  return (
                    <div key={cat.id}>
                      <div className="flex items-center justify-between text-xs mb-1.5">
                        <span className="font-semibold text-slate-800">{cat.label}</span>
                        <span className="text-slate-500 tabular-nums">
                          {count} requests ({pct}%)
                        </span>
                      </div>
                      <div className="w-full h-2.5 rounded-full bg-slate-100 overflow-hidden">
                        <div className={`h-full ${cat.color} rounded-full`} style={{ width: `${pct}%` }} />
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            <div className="lg:col-span-6 bg-white rounded-2xl border border-slate-200 p-6 space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="font-display text-base sm:text-lg font-semibold text-slate-900">
                  Pending Verification Queue
                </h2>
                <button
                  type="button"
                  onClick={() => setActiveTab('technicians')}
                  className="text-xs font-semibold text-emerald-700 hover:text-emerald-800"
                >
                  Open Directory
                </button>
              </div>

              {technicians.filter((t) => t.verificationStatus === 'pending').length === 0 ? (
                <p className="text-xs text-slate-500 py-6">
                  All technician applications have been reviewed.
                </p>
              ) : (
                <div className="divide-y divide-slate-100">
                  {technicians
                    .filter((t) => t.verificationStatus === 'pending')
                    .map((tech) => (
                      <div key={tech.id} className="py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                        <div className="flex items-start gap-3 min-w-0">
                          <UserAvatar
                            name={tech.fullName}
                            imageUrl={tech.profilePicture}
                            size="sm"
                          />
                          <div className="min-w-0">
                            <p className="text-sm font-semibold text-slate-900">{tech.fullName}</p>
                            <p className="text-xs text-slate-500">
                              {tech.area} · {tech.skills.join(', ')}
                            </p>
                            <p className="text-[11px] font-mono text-slate-600 mt-0.5">
                              CNIC: {tech.cnicNumber || 'Not provided'}
                              {tech.cnicImage ? ' · ID Photo Attached' : ''}
                            </p>
                          </div>
                        </div>
                        <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto shrink-0">
                          <button
                            type="button"
                            onClick={() => setInspectingTechnicianId(tech.id)}
                            className="flex-1 sm:flex-initial px-3.5 py-2 rounded-xl border border-slate-300 text-slate-700 hover:bg-slate-50 text-xs font-semibold inline-flex items-center justify-center text-center gap-1.5 min-h-[40px]"
                          >
                            <Eye className="w-3.5 h-3.5 shrink-0" />
                            <span>Inspect</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => handleTechAction(tech.id, 'reject_technician', 'CNIC or credentials did not pass verification')}
                            className="flex-1 sm:flex-initial px-3.5 py-2 rounded-xl border border-rose-300 text-rose-700 hover:bg-rose-50 text-xs font-semibold inline-flex items-center justify-center text-center min-h-[40px]"
                          >
                            Reject
                          </button>
                          <button
                            type="button"
                            onClick={() => handleTechAction(tech.id, 'verify_technician')}
                            className="flex-1 sm:flex-initial px-4 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-semibold inline-flex items-center justify-center text-center min-h-[40px]"
                          >
                            Verify
                          </button>
                        </div>
                      </div>
                    ))}
                </div>
              )}
            </div>
          </section>

          {/* Live Incoming Customer Service Requests */}
          <section className="bg-white rounded-2xl border border-slate-200 p-6 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div>
                <h2 className="font-display text-base sm:text-lg font-semibold text-slate-900 inline-flex items-center gap-2">
                  <ClipboardList className="w-4 h-4 text-emerald-700" />
                  <span>Incoming Customer Service Requests</span>
                </h2>
                <p className="text-xs sm:text-sm text-slate-500 font-normal mt-0.5">
                  Customer service submissions appear here in real time for full dispatch oversight.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setActiveTab('requests')}
                className="text-xs font-semibold text-emerald-700 hover:text-emerald-800 self-start sm:self-auto"
              >
                Open Request Monitor ({dbState.requests.length})
              </button>
            </div>

            {dbState.requests.length === 0 ? (
              <p className="text-xs text-slate-500 py-4">
                No customer service requests submitted yet. New requests will appear here immediately.
              </p>
            ) : (
              <div className="divide-y divide-slate-100">
                {dbState.requests.slice(0, 5).map((req) => {
                  const reqCustomer = customers.find((c) => c.id === req.customerId);
                  return (
                    <div
                      key={req.id}
                      className="py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                    >
                      <div className="flex items-start gap-3 min-w-0">
                        <UserAvatar
                          name={req.customerName}
                          imageUrl={reqCustomer?.profilePicture}
                          size="sm"
                        />
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-mono text-xs font-semibold text-slate-500">
                              {req.id}
                            </span>
                            <p className="text-sm font-semibold text-slate-900">
                              {req.problemName}
                            </p>
                            <span
                              className={`text-[11px] font-semibold capitalize ${
                                req.urgency === 'urgent' ? 'text-rose-700' : 'text-slate-600'
                              }`}
                            >
                              · {req.urgency}
                            </span>
                          </div>
                          <p className="text-xs text-slate-500 mt-0.5">
                            Customer: {req.customerName} · {req.area} ·{' '}
                            {req.assignedTechnicianName
                              ? `Assigned: ${req.assignedTechnicianName}`
                              : 'Awaiting technician acceptance'}
                          </p>
                        </div>
                      </div>

                      <div className="flex items-center justify-between sm:justify-end gap-3 w-full sm:w-auto shrink-0">
                        <div className="flex items-center gap-2.5">
                          {(req.review || dbState.reviews.find((r) => r.requestId === req.id)) && (
                            <span className="inline-flex items-center gap-1 text-xs font-semibold text-amber-700 tabular-nums">
                              <Star className="w-3.5 h-3.5 text-amber-500 fill-amber-500" />
                              {(
                                req.review ?? dbState.reviews.find((r) => r.requestId === req.id)
                              )?.rating.toFixed(1)}
                            </span>
                          )}
                          <span className="text-xs font-semibold capitalize text-emerald-700">
                            {req.status.replace('_', ' ')}
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={() => setSelectedRequestId(req.id)}
                          className="px-3.5 py-2 rounded-xl border border-slate-300 text-slate-700 hover:bg-slate-50 text-xs font-semibold inline-flex items-center justify-center text-center gap-1.5 min-h-[38px]"
                        >
                          <Eye className="w-3.5 h-3.5 shrink-0" />
                          <span>Inspect</span>
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          {/* Live Dispatch GPS Overview */}
          <section className="bg-white rounded-2xl border border-slate-200 p-6 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div>
                <h2 className="font-display text-base sm:text-lg font-semibold text-slate-900 inline-flex items-center gap-2">
                  <MapPin className="w-4 h-4 text-emerald-700" />
                  <span>Live Dispatch GPS Overview</span>
                </h2>
                <p className="text-xs sm:text-sm text-slate-500 font-normal mt-0.5">
                  Real-time locations of registered technicians and active customer service requests.
                </p>
              </div>
              <span className="text-xs text-slate-500 tabular-nums">
                {technicians.filter((t) => Boolean(t.location)).length} technician GPS ·{' '}
                {activeRequests.filter((r) => Boolean(r.location)).length} active request GPS
              </span>
            </div>

            <LiveGpsMap
              markers={adminMapMarkers}
              heightClassName="h-[300px] sm:h-[360px]"
              emptyStateLabel="No live GPS pins shared by technicians or customers yet"
              focusKey="admin-overview-map"
            />

            <div className="flex flex-wrap items-center gap-4 text-[11px] text-slate-600">
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-full bg-emerald-700" /> Online Technician (T)
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-full bg-amber-600" /> Busy Technician (B)
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-full bg-slate-500" /> Offline Technician (O)
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-full bg-rose-700" /> Active Service Request (R)
              </span>
            </div>
          </section>
        </div>
      )}

      {activeTab === 'technicians' && (
        <div className="space-y-6">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
            <div>
              <h1 className="font-display text-2xl sm:text-3xl font-bold text-[#0B1B36]">
                Technician Verification & Directory
              </h1>
              <p className="text-xs sm:text-sm text-slate-500 font-normal mt-1">
                Verify credentials, reject unqualified applicants, suspend accounts, or reactivate technicians.
              </p>
            </div>

            <div className="flex flex-col sm:flex-row sm:items-center gap-3">
              <div className="relative w-full sm:w-56">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="search"
                  value={techQuery}
                  onChange={(e) => setTechQuery(e.target.value)}
                  placeholder="Search technician..."
                  className="w-full h-10 pl-9 pr-3 rounded-xl bg-white border border-slate-300 text-xs focus:outline-none focus:ring-2 focus:ring-emerald-600"
                />
              </div>

              <div className="inline-flex flex-wrap items-center gap-1 p-1 bg-slate-200/70 rounded-xl w-full sm:w-auto">
                {(['all', 'pending', 'verified', 'suspended', 'rejected'] as const).map((tab) => {
                  const count =
                    tab === 'all'
                      ? technicians.length
                      : technicians.filter((t) => t.verificationStatus === tab).length;
                  return (
                    <button
                      key={tab}
                      type="button"
                      onClick={() => setTechFilter(tab)}
                      className={`px-3 py-1.5 rounded-lg text-xs font-semibold capitalize transition-colors min-h-[38px] inline-flex items-center justify-center text-center tabular-nums ${
                        techFilter === tab
                          ? 'bg-white text-[#0B1B36] shadow-xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      {tab} ({count})
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {renderFeedbackBanner()}

          {/* Optional Reason Prompt Bar for Reject / Suspend */}
          {reasonTarget && (
            <div className="p-4 rounded-2xl bg-slate-50 border border-slate-300 space-y-3">
              <div className="flex items-center justify-between">
                <p className="text-xs font-bold text-[#0B1B36]">
                  {reasonTarget.actionType === 'reject_technician'
                    ? `Reject Application: ${reasonTarget.techName}`
                    : `Suspend Account: ${reasonTarget.techName}`}
                </p>
                <button
                  type="button"
                  onClick={() => setReasonTarget(null)}
                  className="text-xs text-slate-500 hover:text-slate-800"
                >
                  Cancel
                </button>
              </div>
              <div className="flex flex-col sm:flex-row gap-2.5">
                <input
                  type="text"
                  value={actionReason}
                  onChange={(e) => setActionReason(e.target.value)}
                  placeholder="Enter reason for audit log & technician notification (optional)"
                  className="flex-1 h-10 px-3 rounded-xl border border-slate-300 bg-white text-xs focus:outline-none focus:ring-2 focus:ring-rose-500"
                />
                <button
                  type="button"
                  onClick={() =>
                    handleTechAction(reasonTarget.techId, reasonTarget.actionType, actionReason)
                  }
                  className="w-full sm:w-auto px-4 py-2 min-h-[42px] rounded-xl bg-rose-700 hover:bg-rose-800 text-white text-xs font-semibold inline-flex items-center justify-center text-center"
                >
                  Confirm Action
                </button>
              </div>
            </div>
          )}

          <div className="bg-white rounded-2xl border border-slate-200 overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 text-xs font-semibold text-slate-500">
                  <th className="py-3.5 px-5">Technician</th>
                  <th className="py-3.5 px-5">Skills & Rate</th>
                  <th className="py-3.5 px-5">Area</th>
                  <th className="py-3.5 px-5 text-right">Reliability</th>
                  <th className="py-3.5 px-5">Status</th>
                  <th className="py-3.5 px-5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {filteredTechnicians.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-8 px-5 text-center text-xs text-slate-500">
                      No technicians match the selected filter.
                    </td>
                  </tr>
                ) : (
                  filteredTechnicians.map((tech) => (
                    <tr key={tech.id} className="hover:bg-slate-50/70">
                      <td className="py-3.5 px-5">
                        <div className="flex items-center gap-3">
                          <UserAvatar
                            name={tech.fullName}
                            imageUrl={tech.profilePicture}
                            size="sm"
                          />
                          <div>
                            <p className="font-semibold text-slate-900">{tech.fullName}</p>
                            <p className="text-xs text-slate-500">{tech.email}</p>
                            <p className="text-[11px] font-mono text-slate-600 mt-0.5">
                              CNIC: {tech.cnicNumber || 'Not provided'}
                              {tech.cnicImage ? ' · Photo' : ''}
                            </p>
                          </div>
                        </div>
                      </td>
                      <td className="py-3.5 px-5 text-xs text-slate-600">
                        <p>{tech.skills.join(' · ')}</p>
                        <p className="text-[11px] text-slate-400 mt-0.5 tabular-nums">
                          {formatPKR(tech.hourlyRate)} visit · {tech.experienceYears} yrs exp
                        </p>
                      </td>
                      <td className="py-3.5 px-5 text-xs text-slate-600 whitespace-nowrap">
                        {tech.area}
                      </td>
                      <td className="py-3.5 px-5 text-xs text-right tabular-nums text-slate-800">
                        <p className="font-mono">{tech.reliabilityScore}%</p>
                        <p className="text-[11px] text-slate-500 mt-0.5">
                          {tech.reviewCount > 0
                            ? `${tech.rating.toFixed(1)} ★ (${tech.reviewCount})`
                            : 'No reviews'}
                        </p>
                      </td>
                      <td className="py-3.5 px-5 text-xs font-semibold capitalize whitespace-nowrap">
                        <span
                          className={
                            tech.verificationStatus === 'verified'
                              ? 'text-emerald-700 inline-flex items-center gap-1'
                              : tech.verificationStatus === 'pending'
                                ? 'text-amber-700'
                                : 'text-rose-700'
                          }
                        >
                          {tech.verificationStatus === 'verified' && (
                            <ShieldCheck className="w-3.5 h-3.5" />
                          )}
                          {tech.verificationStatus}
                        </span>
                        <p className="text-[11px] font-normal text-slate-400 capitalize">
                          {tech.availability}
                        </p>
                      </td>
                      <td className="py-3.5 px-5 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => setInspectingTechnicianId(tech.id)}
                            className="px-3 py-1.5 rounded-xl border border-slate-300 text-slate-700 hover:bg-slate-100 text-xs font-semibold inline-flex items-center justify-center text-center gap-1.5 min-h-[38px]"
                          >
                            <Eye className="w-3.5 h-3.5 shrink-0" />
                            <span>Inspect</span>
                          </button>
                          {tech.verificationStatus === 'pending' && (
                            <>
                              <button
                                type="button"
                                onClick={() => handleTechAction(tech.id, 'verify_technician')}
                                className="px-3 py-1.5 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-semibold inline-flex items-center justify-center text-center gap-1.5 min-h-[38px]"
                              >
                                <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                                <span>Verify</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setReasonTarget({
                                    techId: tech.id,
                                    techName: tech.fullName,
                                    actionType: 'reject_technician',
                                  });
                                  setActionReason('');
                                }}
                                className="px-3 py-1.5 rounded-xl border border-rose-300 text-rose-700 hover:bg-rose-50 text-xs font-semibold inline-flex items-center justify-center text-center gap-1.5 min-h-[38px]"
                              >
                                <XCircle className="w-3.5 h-3.5 shrink-0" />
                                <span>Reject</span>
                              </button>
                            </>
                          )}

                          {tech.verificationStatus === 'verified' && (
                            <button
                              type="button"
                              onClick={() => {
                                setReasonTarget({
                                  techId: tech.id,
                                  techName: tech.fullName,
                                  actionType: 'suspend_technician',
                                });
                                setActionReason('');
                              }}
                              className="px-3 py-1.5 rounded-xl border border-amber-300 text-amber-800 hover:bg-amber-50 text-xs font-semibold inline-flex items-center justify-center text-center gap-1.5 min-h-[38px]"
                            >
                              <Ban className="w-3.5 h-3.5 shrink-0" />
                              <span>Suspend</span>
                            </button>
                          )}

                          {(tech.verificationStatus === 'suspended' ||
                            tech.verificationStatus === 'rejected') && (
                            <button
                              type="button"
                              onClick={() => handleTechAction(tech.id, 'reactivate_technician')}
                              className="px-3 py-1.5 rounded-xl bg-[#0B1B36] hover:bg-[#13294b] text-white text-xs font-semibold inline-flex items-center justify-center text-center gap-1.5 min-h-[38px]"
                            >
                              <RotateCcw className="w-3.5 h-3.5 shrink-0" />
                              <span>Reactivate</span>
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {activeTab === 'requests' && (
        <div className="space-y-6">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
            <div>
              <h1 className="font-display text-2xl sm:text-3xl font-bold text-[#0B1B36]">
                Service Request Monitor
              </h1>
              <p className="text-xs sm:text-sm text-slate-500 font-normal mt-1">
                Search, filter, and inspect every residential service request, estimate, and timeline.
              </p>
            </div>

            <div className="flex flex-col sm:flex-row sm:items-center gap-3">
              <div className="relative w-full sm:w-64">
                <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="search"
                  value={requestQuery}
                  onChange={(e) => setRequestQuery(e.target.value)}
                  placeholder="Search ID, problem, area..."
                  className="w-full h-10 pl-10 pr-3 rounded-xl bg-white border border-slate-300 text-xs focus:outline-none focus:ring-2 focus:ring-emerald-600"
                />
              </div>

              <div className="inline-flex flex-wrap items-center gap-1 p-1 bg-slate-200/70 rounded-xl w-full sm:w-auto">
                {(['all', 'active', 'urgent', 'completed', 'cancelled'] as const).map((tab) => (
                  <button
                    key={tab}
                    type="button"
                    onClick={() => setRequestStatusFilter(tab)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold capitalize transition-colors min-h-[38px] inline-flex items-center justify-center text-center ${
                      requestStatusFilter === tab
                        ? 'bg-white text-[#0B1B36] shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {tab}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="bg-white rounded-2xl border border-slate-200 overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 text-xs font-semibold text-slate-500">
                  <th className="py-3.5 px-5">Request ID</th>
                  <th className="py-3.5 px-5">Problem</th>
                  <th className="py-3.5 px-5">Customer</th>
                  <th className="py-3.5 px-5">Area</th>
                  <th className="py-3.5 px-5">Priority</th>
                  <th className="py-3.5 px-5">Assigned Technician</th>
                  <th className="py-3.5 px-5">Status</th>
                  <th className="py-3.5 px-5 text-right">Inspect</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {filteredRequests.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="py-8 px-5 text-center text-xs text-slate-500">
                      No matching service requests found.
                    </td>
                  </tr>
                ) : (
                  filteredRequests.map((req) => (
                    <tr key={req.id} className="hover:bg-slate-50/70">
                      <td className="py-3.5 px-5 font-mono text-xs font-semibold text-slate-800">
                        {req.id}
                      </td>
                      <td className="py-3.5 px-5">
                        <p className="font-semibold text-slate-900 text-xs">{req.problemName}</p>
                        <p className="text-[11px] text-slate-500 capitalize">{req.categoryId}</p>
                      </td>
                      <td className="py-3.5 px-5 text-xs text-slate-700">{req.customerName}</td>
                      <td className="py-3.5 px-5 text-xs text-slate-600 whitespace-nowrap">
                        {req.area}
                      </td>
                      <td className="py-3.5 px-5 text-xs capitalize font-semibold">
                        <span className={req.urgency === 'urgent' ? 'text-rose-700' : 'text-slate-700'}>
                          {req.urgency}
                        </span>
                      </td>
                      <td className="py-3.5 px-5 text-xs text-slate-700">
                        {req.assignedTechnicianName || 'Unassigned'}
                      </td>
                      <td className="py-3.5 px-5 text-xs capitalize font-medium text-emerald-700 whitespace-nowrap">
                        <div>{req.status.replace('_', ' ')}</div>
                        {(req.review || dbState.reviews.find((r) => r.requestId === req.id)) && (
                          <div className="text-[11px] text-amber-700 font-semibold tabular-nums mt-0.5">
                            {(
                              req.review ?? dbState.reviews.find((r) => r.requestId === req.id)
                            )?.rating.toFixed(1)}{' '}
                            ★
                          </div>
                        )}
                      </td>
                      <td className="py-3.5 px-5 text-right">
                        <button
                          type="button"
                          onClick={() => setSelectedRequestId(req.id)}
                          className="px-3 py-1.5 rounded-xl border border-slate-300 text-slate-700 hover:bg-slate-100 text-xs font-semibold inline-flex items-center justify-center text-center gap-1.5 min-h-[38px]"
                        >
                          <Eye className="w-3.5 h-3.5 shrink-0" />
                          <span>Inspect</span>
                        </button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {activeTab === 'actions' && (
        <div className="space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <h1 className="font-display text-2xl sm:text-3xl font-bold text-[#0B1B36]">
                Administrative Action Log
              </h1>
              <p className="text-xs sm:text-sm text-slate-500 font-normal mt-1">
                Chronological audit trail of verification, rejection, suspension, and reactivation actions with one-click Undo.
              </p>
            </div>

            <button
              type="button"
              disabled={!topUndoableAction}
              onClick={handleUndo}
              className="w-full sm:w-auto px-4 py-2.5 rounded-xl bg-[#0B1B36] hover:bg-[#13294b] disabled:bg-slate-200 disabled:text-slate-400 text-white text-xs font-semibold inline-flex items-center justify-center text-center gap-2 min-h-[44px]"
            >
              <RotateCcw className="w-4 h-4 shrink-0" />
              <span>
                {topUndoableAction
                  ? `Undo Last (${topUndoableAction.targetName})`
                  : 'Nothing to Undo'}
              </span>
            </button>
          </div>

          {renderFeedbackBanner()}

          <div className="bg-white rounded-2xl border border-slate-200 divide-y divide-slate-100">
            {dbState.adminActions.length === 0 ? (
              <div className="p-8 text-center text-xs text-slate-500">
                No administrative actions recorded yet.
              </div>
            ) : (
              dbState.adminActions.map((act) => {
                const isTopStack = topUndoableAction?.id === act.id;
                return (
                  <div
                    key={act.id}
                    className={`p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
                      act.undone ? 'bg-slate-50/70 opacity-70' : ''
                    }`}
                  >
                    <div>
                      <p className="text-xs font-mono text-slate-500">
                        {act.id} · {act.actionType.replace('_', ' ')}
                        {act.previousState ? ` (prev: ${act.previousState})` : ''}
                        {isTopStack && (
                          <span className="font-sans font-semibold text-emerald-700">
                            {' · Top of Undo Stack'}
                          </span>
                        )}
                        {act.undone && (
                          <span className="font-sans font-semibold text-rose-700">
                            {' · Undone'}
                          </span>
                        )}
                      </p>
                      <p
                        className={`text-sm font-semibold text-slate-900 mt-1 ${
                          act.undone ? 'line-through' : ''
                        }`}
                      >
                        {act.targetName} — {act.summary}
                      </p>
                    </div>
                    <span className="text-xs text-slate-500 tabular-nums shrink-0">
                      {new Date(act.createdAt).toLocaleString([], {
                        dateStyle: 'medium',
                        timeStyle: 'short',
                      })}
                    </span>
                  </div>
                );
              })
            )}
          </div>
        </div>
      )}

      {inspectingTechnician && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/50 backdrop-blur-xs p-0 sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-label={`Inspect Technician ${inspectingTechnician.fullName}`}
        >
          <div className="w-full max-w-xl bg-white rounded-t-3xl sm:rounded-3xl shadow-2xl max-h-[92vh] flex flex-col overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between gap-4 shrink-0">
              <div className="flex items-center gap-3.5 min-w-0">
                <UserAvatar
                  name={inspectingTechnician.fullName}
                  imageUrl={inspectingTechnician.profilePicture}
                  size="lg"
                />
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-emerald-700 capitalize">
                    {inspectingTechnician.verificationStatus} · {inspectingTechnician.area}
                  </p>
                  <h2 className="font-display text-lg font-semibold text-[#0B1B36] truncate">
                    {inspectingTechnician.fullName}
                  </h2>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setInspectingTechnicianId(null)}
                aria-label="Close technician inspection"
                className="w-10 h-10 rounded-xl flex items-center justify-center text-slate-500 hover:bg-slate-100 shrink-0"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-6 space-y-5">
              <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold text-[#0B1B36] inline-flex items-center gap-1.5">
                    <IdCard className="w-4 h-4 text-emerald-700" />
                    CNIC Security Record
                  </span>
                  {inspectingTechnician.verificationSubmittedAt && (
                    <span className="text-[11px] text-slate-500 tabular-nums">
                      Submitted{' '}
                      {new Date(inspectingTechnician.verificationSubmittedAt).toLocaleString([], {
                        dateStyle: 'short',
                        timeStyle: 'short',
                      })}
                    </span>
                  )}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                  <div>
                    <p className="text-slate-500">13-Digit CNIC Number</p>
                    <p className="font-mono text-sm font-bold text-slate-900 mt-0.5">
                      {inspectingTechnician.cnicNumber || 'Not Provided'}
                    </p>
                  </div>
                  <div>
                    <p className="text-slate-500">Contact & Phone</p>
                    <p className="font-semibold text-slate-900 mt-0.5">
                      {inspectingTechnician.phone} · {inspectingTechnician.email}
                    </p>
                  </div>
                </div>

                {inspectingTechnician.cnicImage ? (
                  <div className="space-y-1.5 pt-1">
                    <p className="text-[11px] font-semibold text-slate-600">Uploaded CNIC Card Photo</p>
                    <img
                      src={inspectingTechnician.cnicImage}
                      alt={`${inspectingTechnician.fullName} CNIC card`}
                      className="w-full max-h-56 object-contain rounded-xl border border-slate-200 bg-white p-1"
                    />
                  </div>
                ) : (
                  <p className="text-xs text-slate-500 italic">
                    No CNIC card photo uploaded by technician.
                  </p>
                )}
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 p-4 rounded-2xl bg-slate-50 border border-slate-200/80 text-center text-xs">
                <div>
                  <p className="text-slate-500">Visit Rate</p>
                  <p className="font-display text-base font-bold text-slate-900 tabular-nums mt-0.5">
                    {formatPKR(inspectingTechnician.hourlyRate)}
                  </p>
                </div>
                <div>
                  <p className="text-slate-500">Experience</p>
                  <p className="font-display text-base font-bold text-slate-900 tabular-nums mt-0.5">
                    {inspectingTechnician.experienceYears} yrs
                  </p>
                </div>
                <div>
                  <p className="text-slate-500">Reliability</p>
                  <p className="font-display text-base font-bold text-emerald-700 tabular-nums mt-0.5">
                    {inspectingTechnician.reliabilityScore}%
                  </p>
                </div>
                <div>
                  <p className="text-slate-500">Rating</p>
                  <p className="font-display text-base font-bold text-slate-900 tabular-nums mt-0.5">
                    {inspectingTechnician.reviewCount > 0
                      ? `${inspectingTechnician.rating.toFixed(1)} ★ (${inspectingTechnician.reviewCount})`
                      : 'New'}
                  </p>
                </div>
              </div>

              <div className="space-y-2 text-xs">
                <h3 className="font-display text-xs sm:text-sm font-semibold text-slate-800">
                  Trade Categories & Skills
                </h3>
                <p className="text-slate-600 font-normal">
                  {inspectingTechnician.skills.join(' · ')}
                </p>
                <p className="text-slate-600 font-normal leading-relaxed pt-1">
                  {inspectingTechnician.bio}
                </p>
              </div>

              <div className="pt-3 border-t border-slate-100 space-y-2">
                <div className="flex items-center justify-between">
                  <h3 className="font-display text-sm font-semibold text-[#0B1B36]">
                    Customer Reviews ({inspectingTechReviews.length})
                  </h3>
                  {inspectingTechnician.reviewCount > 0 && (
                    <StarRatingDisplay rating={inspectingTechnician.rating} />
                  )}
                </div>
                {inspectingTechReviews.length === 0 ? (
                  <p className="text-xs text-slate-500 font-normal py-2">
                    No customer reviews recorded for this technician yet.
                  </p>
                ) : (
                  <div className="divide-y divide-slate-100">
                    {inspectingTechReviews.slice(0, 5).map((review) => (
                      <ReviewListItem key={review.id} review={review} />
                    ))}
                  </div>
                )}
              </div>
            </div>

            <div className="px-6 py-4 border-t border-slate-200 flex flex-col-reverse sm:flex-row items-stretch sm:items-center justify-between gap-2.5 shrink-0">
              <button
                type="button"
                onClick={() => setInspectingTechnicianId(null)}
                className="w-full sm:w-auto px-5 py-2.5 rounded-xl border border-slate-300 text-slate-700 hover:bg-slate-50 text-xs font-semibold min-h-[44px] inline-flex items-center justify-center text-center"
              >
                Close
              </button>

              <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 w-full sm:w-auto">
                {inspectingTechnician.verificationStatus === 'pending' && (
                  <>
                    <button
                      type="button"
                      onClick={() => {
                        setReasonTarget({
                          techId: inspectingTechnician.id,
                          techName: inspectingTechnician.fullName,
                          actionType: 'reject_technician',
                        });
                        setActionReason('');
                        setInspectingTechnicianId(null);
                        setActiveTab('technicians');
                      }}
                      className="w-full sm:w-auto px-4 py-2.5 rounded-xl border border-rose-300 text-rose-700 hover:bg-rose-50 text-xs font-semibold inline-flex items-center justify-center text-center gap-1.5 min-h-[44px]"
                    >
                      <XCircle className="w-4 h-4 shrink-0" />
                      <span>Reject</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        handleTechAction(inspectingTechnician.id, 'verify_technician');
                        setInspectingTechnicianId(null);
                      }}
                      className="w-full sm:w-auto px-4 py-2.5 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-semibold inline-flex items-center justify-center text-center gap-1.5 min-h-[44px]"
                    >
                      <CheckCircle2 className="w-4 h-4 shrink-0" />
                      <span>Verify Technician</span>
                    </button>
                  </>
                )}

                {inspectingTechnician.verificationStatus === 'verified' && (
                  <button
                    type="button"
                    onClick={() => {
                      setReasonTarget({
                        techId: inspectingTechnician.id,
                        techName: inspectingTechnician.fullName,
                        actionType: 'suspend_technician',
                      });
                      setActionReason('');
                      setInspectingTechnicianId(null);
                      setActiveTab('technicians');
                    }}
                    className="w-full sm:w-auto px-4 py-2.5 rounded-xl border border-amber-300 text-amber-800 hover:bg-amber-50 text-xs font-semibold inline-flex items-center justify-center text-center gap-1.5 min-h-[44px]"
                  >
                    <Ban className="w-4 h-4 shrink-0" />
                    <span>Suspend Technician</span>
                  </button>
                )}

                {(inspectingTechnician.verificationStatus === 'suspended' ||
                  inspectingTechnician.verificationStatus === 'rejected') && (
                  <button
                    type="button"
                    onClick={() => {
                      handleTechAction(inspectingTechnician.id, 'reactivate_technician');
                      setInspectingTechnicianId(null);
                    }}
                    className="w-full sm:w-auto px-4 py-2.5 rounded-xl bg-[#0B1B36] hover:bg-[#13294b] text-white text-xs font-semibold inline-flex items-center justify-center text-center gap-1.5 min-h-[44px]"
                  >
                    <RotateCcw className="w-4 h-4 shrink-0" />
                    <span>Reactivate</span>
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      <AdminRequestModal
        request={selectedRequest}
        onClose={() => setSelectedRequestId(null)}
      />
    </AppShell>
  );
};
