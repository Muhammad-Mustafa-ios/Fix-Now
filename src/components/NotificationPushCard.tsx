import React, { useState } from 'react';
import { BellOff, BellRing, CheckCircle2, Smartphone, Globe } from 'lucide-react';
import { useAuth } from '../context/AuthContext';

export const NotificationPushCard: React.FC = () => {
  const {
    pushEnv,
    pushTokenRecord,
    pushPermissionBusy,
    enablePushNotifications,
    disablePushNotifications,
  } = useAuth();
  const [feedback, setFeedback] = useState<string | null>(null);

  const isEnabled =
    Boolean(pushTokenRecord?.enabled) &&
    (pushEnv.isNativeAndroid || pushEnv.permission === 'granted');

  const handleToggle = async () => {
    setFeedback(null);
    if (isEnabled) {
      await disablePushNotifications();
      setFeedback('Device push registration disabled for this account.');
      return;
    }
    const res = await enablePushNotifications();
    if (!res.ok && res.error) {
      setFeedback(res.error);
    } else if (res.ok) {
      setFeedback(
        pushEnv.isNativeAndroid
          ? 'Android FCM token registered in Firebase.'
          : 'Browser alert notifications enabled for this session.'
      );
    }
  };

  return (
    <div className="fixnow-glass-card rounded-2xl px-4 py-3.5">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div className="flex items-start gap-3 min-w-0">
          <div className="w-10 h-10 rounded-xl bg-[#ECFDF3] text-[#16803C] flex items-center justify-center shrink-0">
            {pushEnv.isNativeAndroid ? (
              <Smartphone className="w-5 h-5" />
            ) : (
              <Globe className="w-5 h-5" />
            )}
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <p className="text-sm font-bold text-[#143321]">
                {pushEnv.isNativeAndroid
                  ? 'Android FCM Push Notifications'
                  : 'Browser Alerts & Web Push Prep'}
              </p>
              {isEnabled && (
                <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#16803C] bg-[#ECFDF3] px-2 py-0.5 rounded-full">
                  <CheckCircle2 className="w-3 h-3" />
                  Active
                </span>
              )}
            </div>
            <p className="text-xs text-slate-500 mt-1 leading-relaxed">{pushEnv.explanation}</p>
            {pushTokenRecord && isEnabled && (
              <p className="text-[11px] text-[#16803C] font-medium mt-1 truncate">
                Registered: {pushTokenRecord.deviceLabel} · {pushTokenRecord.platform === 'android_fcm' ? 'Android FCM Token' : 'Web Alert Channel'}
              </p>
            )}
          </div>
        </div>

        <button
          type="button"
          disabled={pushPermissionBusy}
          onClick={() => void handleToggle()}
          className={`inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold whitespace-nowrap shrink-0 min-h-[40px] transition-colors ${
            isEnabled
              ? 'border border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
              : 'bg-[#16803C] hover:bg-[#11662F] text-white'
          } disabled:opacity-60`}
        >
          {isEnabled ? (
            <>
              <BellOff className="w-3.5 h-3.5 shrink-0" />
              <span>{pushPermissionBusy ? 'Updating...' : 'Disable Alerts'}</span>
            </>
          ) : (
            <>
              <BellRing className="w-3.5 h-3.5 shrink-0" />
              <span>
                {pushPermissionBusy
                  ? 'Enabling...'
                  : pushEnv.isNativeAndroid
                    ? 'Register Android FCM'
                    : 'Enable Browser Alerts'}
              </span>
            </>
          )}
        </button>
      </div>
      {feedback && (
        <p className="text-xs text-[#16803C] font-medium mt-2.5 pt-2 border-t border-slate-100">
          {feedback}
        </p>
      )}
    </div>
  );
};
