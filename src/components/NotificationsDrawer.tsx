import React from 'react';
import { Bell, CheckCheck, X } from 'lucide-react';
import { AppNotification } from '../types/fixnow';

interface NotificationsDrawerProps {
  open: boolean;
  notifications: AppNotification[];
  onClose: () => void;
  onMarkRead: (id: string) => void;
  onMarkAllRead: () => void;
}

export const NotificationsDrawer: React.FC<NotificationsDrawerProps> = ({
  open,
  notifications,
  onClose,
  onMarkRead,
  onMarkAllRead,
}) => {
  if (!open) return null;

  const formatTime = (iso: string) => {
    const date = new Date(iso);
    return date.toLocaleDateString('en-US', { month: 'short', day: 'numeric' }) +
      ' · ' +
      date.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' });
  };

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-slate-950/40 backdrop-blur-xs" role="dialog" aria-modal="true" aria-label="Notifications">
      <div className="w-full max-w-md bg-white h-full shadow-2xl border-l border-slate-200 flex flex-col">
        <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-4">
          <div className="flex items-center gap-2.5">
            <Bell className="w-5 h-5 text-[#0B1B36]" />
            <h2 className="font-display text-base sm:text-lg font-semibold text-slate-900">Notifications</h2>
          </div>
          <div className="flex items-center gap-2">
            {notifications.some((n) => !n.read) && (
              <button
                type="button"
                onClick={onMarkAllRead}
                className="inline-flex items-center justify-center text-center gap-1.5 px-3 py-2 text-xs font-semibold text-emerald-700 hover:bg-emerald-50 rounded-xl transition-colors whitespace-nowrap shrink-0 min-h-[40px]"
              >
                <CheckCheck className="w-4 h-4 shrink-0" />
                <span>Mark all read</span>
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Close notifications"
              className="w-10 h-10 rounded-xl flex items-center justify-center text-slate-500 hover:bg-slate-100 hover:text-slate-900 transition-colors"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto divide-y divide-slate-100">
          {notifications.length === 0 ? (
            <div className="p-10 text-center">
              <p className="text-sm font-medium text-slate-700">No notifications yet</p>
              <p className="text-xs sm:text-sm text-slate-500 font-normal mt-1">
                Updates about technician matching, estimates, and verification will appear here.
              </p>
            </div>
          ) : (
            notifications.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => onMarkRead(item.id)}
                className={`w-full text-left px-5 py-4 transition-colors hover:bg-slate-50 ${
                  item.read ? 'bg-white' : 'bg-emerald-50/50'
                }`}
              >
                <div className="flex items-start justify-between gap-3">
                  <p className={`text-sm ${item.read ? 'font-medium text-slate-800' : 'font-semibold text-slate-950'}`}>
                    {item.title}
                  </p>
                  <span className="text-[11px] font-medium text-slate-500 whitespace-nowrap shrink-0">
                    {item.read ? 'Read' : 'Unread'}
                  </span>
                </div>
                <p className="text-xs sm:text-[13px] text-slate-600 font-normal mt-1 leading-relaxed">{item.message}</p>
                <p className="text-[11px] text-slate-400 mt-2 tabular-nums">{formatTime(item.createdAt)}</p>
              </button>
            ))
          )}
        </div>
      </div>
    </div>
  );
};
