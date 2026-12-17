import React, { useState } from 'react';
import { CheckCircle2, Eye, EyeOff, KeyRound, Loader2 } from 'lucide-react';
import { useAuth } from '../context/AuthContext';

interface PasswordUpdateCardProps {
  isRecoveryModal?: boolean;
  onDismiss?: () => void;
}

export const PasswordUpdateCard: React.FC<PasswordUpdateCardProps> = ({
  isRecoveryModal = false,
  onDismiss,
}) => {
  const { updatePassword } = useAuth();
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    if (!isRecoveryModal && !currentPassword) {
      setFeedback({ ok: false, text: 'Please enter your current password to confirm the change.' });
      return;
    }
    if (newPassword.length < 8) {
      setFeedback({ ok: false, text: 'New password must be at least 8 characters.' });
      return;
    }
    if (newPassword !== confirmPassword) {
      setFeedback({ ok: false, text: 'Passwords do not match.' });
      return;
    }

    setBusy(true);
    try {
      const res = await updatePassword(
        newPassword,
        isRecoveryModal ? undefined : currentPassword
      );
      if (res.error) {
        setFeedback({ ok: false, text: res.error });
      } else {
        setFeedback({ ok: true, text: 'Your account password has been updated securely.' });
        setCurrentPassword('');
        setNewPassword('');
        setConfirmPassword('');
        if (onDismiss) {
          window.setTimeout(() => onDismiss(), 900);
        }
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <form onSubmit={(e) => void handleSubmit(e)} className="space-y-3">
      <div className="flex items-center gap-2">
        <span className="w-8 h-8 rounded-xl bg-[#ECFDF3] text-[#16803C] flex items-center justify-center shrink-0">
          <KeyRound className="w-4 h-4" />
        </span>
        <div>
          <h3 className="font-display text-sm font-bold text-[#0D3B20]">
            {isRecoveryModal ? 'Set a New Password' : 'Account Password'}
          </h3>
          <p className="text-[11px] text-slate-500">
            {isRecoveryModal
              ? 'Enter a new password (minimum 8 characters) to complete your account recovery.'
              : 'Update your login password anytime. Minimum 8 characters.'}
          </p>
        </div>
      </div>

      {feedback && (
        <div
          role="alert"
          className={`p-3 rounded-xl border text-xs flex items-center gap-2 ${
            feedback.ok
              ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
              : 'bg-rose-50 border-rose-200 text-rose-800'
          }`}
        >
          {feedback.ok && <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />}
          <span>{feedback.text}</span>
        </div>
      )}

      {!isRecoveryModal && (
        <input
          type={showPassword ? 'text' : 'password'}
          value={currentPassword}
          onChange={(e) => setCurrentPassword(e.target.value)}
          placeholder="Current password"
          required
          className="w-full h-11 px-3.5 rounded-xl bg-white/80 border border-[#16803C]/25 text-xs sm:text-sm focus:outline-none focus:ring-2 focus:ring-emerald-600"
        />
      )}

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div className="relative">
          <input
            type={showPassword ? 'text' : 'password'}
            value={newPassword}
            onChange={(e) => setNewPassword(e.target.value)}
            placeholder="New password (min 8 chars)"
            required
            className="w-full h-11 pl-3.5 pr-10 rounded-xl bg-white/80 border border-[#16803C]/25 text-xs sm:text-sm focus:outline-none focus:ring-2 focus:ring-emerald-600"
          />
          <button
            type="button"
            onClick={() => setShowPassword((p) => !p)}
            aria-label={showPassword ? 'Hide password' : 'Show password'}
            className="absolute right-1.5 top-1/2 -translate-y-1/2 w-8 h-8 flex items-center justify-center text-slate-500 hover:text-slate-800"
          >
            {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
          </button>
        </div>

        <input
          type={showPassword ? 'text' : 'password'}
          value={confirmPassword}
          onChange={(e) => setConfirmPassword(e.target.value)}
          placeholder="Confirm new password"
          required
          className="w-full h-11 px-3.5 rounded-xl bg-white/80 border border-[#16803C]/25 text-xs sm:text-sm focus:outline-none focus:ring-2 focus:ring-emerald-600"
        />
      </div>

      <div className="flex flex-wrap items-center justify-end gap-2">
        {isRecoveryModal && onDismiss && (
          <button
            type="button"
            onClick={onDismiss}
            className="min-h-[40px] px-4 py-2 rounded-xl border border-slate-200 text-xs font-semibold text-slate-600 hover:bg-slate-50"
          >
            Cancel
          </button>
        )}
        <button
          type="submit"
          disabled={busy}
          className="min-h-[40px] px-4 py-2 rounded-xl bg-[#16803C] hover:bg-[#11662F] disabled:opacity-60 text-white text-xs font-semibold inline-flex items-center gap-2"
        >
          {busy && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
          <span>{busy ? 'Updating...' : 'Update Password'}</span>
        </button>
      </div>
    </form>
  );
};
