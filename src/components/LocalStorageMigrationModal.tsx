import React, { useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  CloudUpload,
  Database,
  RefreshCw,
  ShieldCheck,
  Trash2,
  X,
} from 'lucide-react';
import {
  clearVerifiedLegacyLocalStorage,
  LocalStorageMigrationInspection,
  LocalStorageMigrationResult,
  migrateLegacyLocalStorageToAppwrite,
} from '../services/localStorageMigration';
import { AppUser } from '../types/fixnow';

interface LocalStorageMigrationModalProps {
  open: boolean;
  currentUser: AppUser;
  inspection: LocalStorageMigrationInspection;
  onClose: () => void;
  onMigrated: () => Promise<void>;
}

export const LocalStorageMigrationModal: React.FC<LocalStorageMigrationModalProps> = ({
  open,
  currentUser,
  inspection,
  onClose,
  onMigrated,
}) => {
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<LocalStorageMigrationResult | null>(null);
  const [backupCleared, setBackupCleared] = useState(false);

  if (!open) return null;

  const hasEligible =
    inspection.eligibleCounts.addresses +
      inspection.eligibleCounts.requests +
      inspection.eligibleCounts.notifications +
      inspection.eligibleCounts.favorites +
      (inspection.eligibleCounts.hasProfileUpdates ? 1 : 0) >
    0;

  const handleRunMigration = async () => {
    setBusy(true);
    try {
      const res = await migrateLegacyLocalStorageToAppwrite(currentUser);
      setResult(res);
      if (res.ok) {
        await onMigrated();
      }
    } finally {
      setBusy(false);
    }
  };

  const handleClearBackup = () => {
    clearVerifiedLegacyLocalStorage();
    setBackupCleared(true);
    void onMigrated();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/45 backdrop-blur-xs p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Migrate Local Browser Data to Cloud"
    >
      <div className="w-full max-w-lg bg-white rounded-3xl border border-slate-200 shadow-2xl p-6 space-y-4 text-[#143321]">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-2xl bg-[#ECFDF3] text-[#16803C] flex items-center justify-center shrink-0">
              <Database className="w-5 h-5" />
            </div>
            <div>
              <h2 className="font-display text-lg font-bold text-[#0D3B20]">
                Cloud Data Migration
              </h2>
              <p className="text-xs text-slate-500">
                Matched strictly to {currentUser.email}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close migration dialog"
            className="w-9 h-9 rounded-xl text-slate-500 hover:bg-slate-100 flex items-center justify-center"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <p className="text-xs text-slate-600 leading-relaxed">
          FixNow detected saved records in this browser&apos;s local storage from before cloud sync. Only records owned by{' '}
          <span className="font-semibold text-[#143321]">{currentUser.email}</span> can be transferred, and your original local backup stays untouched unless you choose to clear it after verification.
        </p>

        {inspection.matchedLegacyUser && (
          <div className="rounded-2xl bg-[#ECFDF3]/70 border border-[#16803C]/20 p-4 space-y-2 text-xs">
            <p className="font-bold text-[#0D3B20] inline-flex items-center gap-1.5">
              <ShieldCheck className="w-4 h-4 text-[#16803C]" />
              <span>Eligible Records Ready to Sync</span>
            </p>
            <div className="grid grid-cols-2 gap-2 pt-1 tabular-nums">
              <div className="rounded-xl bg-white/80 px-3 py-2">
                <p className="text-[11px] text-slate-500">Service Requests</p>
                <p className="font-bold text-sm">{inspection.eligibleCounts.requests}</p>
              </div>
              <div className="rounded-xl bg-white/80 px-3 py-2">
                <p className="text-[11px] text-slate-500">Saved Addresses</p>
                <p className="font-bold text-sm">{inspection.eligibleCounts.addresses}</p>
              </div>
              <div className="rounded-xl bg-white/80 px-3 py-2">
                <p className="text-[11px] text-slate-500">Notifications</p>
                <p className="font-bold text-sm">{inspection.eligibleCounts.notifications}</p>
              </div>
              <div className="rounded-xl bg-white/80 px-3 py-2">
                <p className="text-[11px] text-slate-500">Favorite Services</p>
                <p className="font-bold text-sm">{inspection.eligibleCounts.favorites}</p>
              </div>
            </div>
          </div>
        )}

        {(inspection.otherAccountEmails.length > 0 || inspection.unownedRequestCount > 0) && (
          <div className="rounded-2xl bg-amber-50 border border-amber-200 p-3.5 text-xs text-amber-900 space-y-1.5">
            <p className="font-bold inline-flex items-center gap-1.5">
              <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
              <span>Other Browser Records Excluded for Security</span>
            </p>
            {inspection.otherAccountEmails.length > 0 && (
              <p className="leading-relaxed">
                Records belonging to other emails ({inspection.otherAccountEmails.join(', ')}) will not be transferred to this account. Sign in with those email addresses separately to migrate them.
              </p>
            )}
            {inspection.unownedRequestCount > 0 && (
              <p className="leading-relaxed">
                {inspection.unownedRequestCount} legacy record(s) without verified ownership were left safely in local storage.
              </p>
            )}
          </div>
        )}

        {result && !result.ok && (
          <div className="rounded-2xl bg-rose-50 border border-rose-200 p-3.5 text-xs text-rose-800 space-y-1">
            <p className="font-bold">Migration Could Not Complete</p>
            <p>{result.error}</p>
          </div>
        )}

        {result?.ok && result.verified && (
          <div className="rounded-2xl bg-emerald-50 border border-emerald-200 p-4 text-xs text-emerald-950 space-y-2">
            <p className="font-bold inline-flex items-center gap-1.5">
              <CheckCircle2 className="w-4 h-4 text-emerald-600" />
              <span>Verified Cloud Migration Complete</span>
            </p>
            <p>
              Migrated {result.migratedCounts.requests} request(s), {result.migratedCounts.addresses} address(es), {result.migratedCounts.notifications} notification(s), and {result.migratedCounts.favorites} favorite(s) to Appwrite.
            </p>
            {!backupCleared ? (
              <button
                type="button"
                onClick={handleClearBackup}
                className="mt-1 inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-emerald-300 bg-white hover:bg-emerald-100 text-emerald-900 font-semibold"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Clear Local Browser Backup</span>
              </button>
            ) : (
              <p className="font-semibold text-emerald-800">
                Legacy local storage backup has been cleared.
              </p>
            )}
          </div>
        )}

        <div className="flex flex-wrap items-center justify-end gap-2 pt-2">
          <button
            type="button"
            onClick={onClose}
            className="min-h-[42px] px-4 py-2 rounded-xl border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            {result?.ok ? 'Done' : 'Remind Me Later'}
          </button>

          {hasEligible && (!result || !result.ok) && (
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleRunMigration()}
              className="min-h-[42px] px-4 py-2 rounded-xl bg-[#16803C] hover:bg-[#11662F] disabled:opacity-60 text-white text-xs font-bold inline-flex items-center gap-2"
            >
              {busy ? (
                <>
                  <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                  <span>Migrating...</span>
                </>
              ) : result && !result.ok ? (
                <>
                  <RefreshCw className="w-3.5 h-3.5" />
                  <span>Retry Migration</span>
                </>
              ) : (
                <>
                  <CloudUpload className="w-3.5 h-3.5" />
                  <span>Migrate My Data to Cloud</span>
                </>
              )}
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
