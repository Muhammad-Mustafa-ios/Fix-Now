import React, { useMemo, useState } from 'react';
import { AlertCircle, Bell, CheckCheck, ChevronRight, Loader2, Trash2, X } from 'lucide-react';
import { AppNotification } from '../types/fixnow';
import {
  formatNotificationDateTime,
  getNotificationVisualStyle,
  isBookingRelatedNotification,
} from './notificationVisuals';

interface NotificationsDrawerProps {
  open: boolean;
  notifications: AppNotification[];
  loading: boolean;
  error: string | null;
  onDismissError: () => void;
  onClose: () => void;
  onMarkRead: (id: string) => void | Promise<void>;
  onMarkAllRead: () => void | Promise<void>;
  onDelete?: (id: string) => void | Promise<void>;
  onSelectNotification?: (item: AppNotification) => void;
  onOpenFullCenter?: () => void;
}

type DrawerFilter = 'all' | 'unread' | 'bookings';

export const NotificationsDrawer: React.FC<NotificationsDrawerProps> = ({
  open,
  notifications,
  loading,
  error,
  onDismissError,
  onClose,
  onMarkRead,
  onMarkAllRead,
  onDelete,
  onSelectNotification,
  onOpenFullCenter,
}) => {
  const [filter, setFilter] = useState<DrawerFilter>('all');

  const unreadCount = useMemo(
    () => notifications.filter((n) => !n.read).length,
    [notifications]
  );

  const filtered = useMemo(() => {
    if (filter === 'unread') return notifications.filter((n) => !n.read);
    if (filter === 'bookings') return notifications.filter(isBookingRelatedNotification);
    return notifications;
  }, [filter, notifications]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-slate-950/40 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-label="Notifications"
    >
      <div className="w-full max-w-md bg-white h-full shadow-2xl border-l border-slate-200 flex flex-col">
        <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-4">
          <div className="flex items-center gap-2.5">
            <Bell className="w-5 h-5 text-[#16803C]" />
            <h2 className="font-display text-base sm:text-lg font-semibold text-slate-900">
              Notifications
            </h2>
            {unreadCount > 0 && (
              <span className="px-2 py-0.5 rounded-full text-[11px] font-bold bg-[#16803C] text-white tabular-nums">
                {unreadCount}
              </span>
            )}
          </div>
          <div className="flex items-center gap-2">
            {unreadCount > 0 && (
              <button
                type="button"
                onClick={() => void onMarkAllRead()}
                className="inline-flex items-center justify-center text-center gap-1.5 px-3 py-2 text-xs font-semibold text-[#16803C] hover:bg-[#ECFDF3] rounded-xl transition-colors whitespace-nowrap shrink-0 min-h-[40px]"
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

        {/* Filter Pills */}
        <div className="px-4 py-2.5 border-b border-slate-100 bg-slate-50/70 grid grid-cols-3 gap-1.5">
          {(
            [
              { id: 'all', label: `All (${notifications.length})` },
              { id: 'unread', label: `Unread (${unreadCount})` },
              { id: 'bookings', label: 'Bookings' },
            ] as Array<{ id: DrawerFilter; label: string }>
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setFilter(tab.id)}
              className={`py-1.5 px-2.5 rounded-lg text-xs font-semibold transition-colors ${
                filter === tab.id
                  ? 'bg-[#16803C] text-white'
                  : 'text-slate-600 hover:bg-white'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="flex-1 overflow-y-auto divide-y divide-slate-100">
          {error && (
            <div
              role="alert"
              className="m-4 p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-800 flex items-start gap-2"
            >
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span className="flex-1">{error}</span>
              <button
                type="button"
                onClick={onDismissError}
                aria-label="Dismiss notification error"
                className="font-semibold underline"
              >
                Dismiss
              </button>
            </div>
          )}
          {loading && notifications.length === 0 ? (
            <div role="status" className="p-10 text-center text-sm text-slate-600">
              <Loader2 className="w-5 h-5 animate-spin mx-auto mb-2 text-[#16803C]" />
              Loading notifications…
            </div>
          ) : error && notifications.length === 0 ? (
            <div className="p-10 text-center text-sm text-slate-600">
              Notifications could not be loaded.
            </div>
          ) : filtered.length === 0 ? (
            <div className="p-10 text-center">
              <p className="text-sm font-medium text-slate-700">
                {filter === 'unread' ? 'No unread notifications' : 'No notifications yet'}
              </p>
              <p className="text-xs sm:text-sm text-slate-500 font-normal mt-1">
                Real-time updates about bookings, quotations, travel, and approvals appear here automatically.
              </p>
            </div>
          ) : (
            filtered.map((item) => {
              const visual = getNotificationVisualStyle(item);
              const Icon = visual.icon;
              return (
                <div
                  key={item.id}
                  className={`flex items-start gap-3 px-4 py-3.5 transition-colors hover:bg-slate-50 ${
                    item.read ? 'bg-white' : 'bg-[#ECFDF3]/60'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => {
                      if (onSelectNotification) {
                        onSelectNotification(item);
                      } else {
                        void onMarkRead(item.id);
                      }
                    }}
                    className="flex-1 flex items-start gap-3 text-left min-w-0"
                  >
                    <div
                      className={`w-9 h-9 rounded-xl ${visual.iconBgClass} ${visual.iconTextClass} flex items-center justify-center shrink-0 mt-0.5`}
                    >
                      <Icon className="w-4 h-4" />
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-1.5">
                        {!item.read && (
                          <span className="w-2 h-2 rounded-full bg-[#16803C] shrink-0" />
                        )}
                        <p
                          className={`text-sm truncate ${
                            item.read ? 'font-medium text-slate-800' : 'font-semibold text-slate-950'
                          }`}
                        >
                          {item.title}
                        </p>
                      </div>
                      <p className="text-xs text-slate-600 mt-1 leading-relaxed">
                        {item.message}
                      </p>
                      <div className="flex flex-wrap items-center gap-2 mt-1.5">
                        <span className="text-[11px] text-slate-400 tabular-nums">
                          {formatNotificationDateTime(item.createdAt)}
                        </span>
                        {item.requestId && (
                          <span className="text-[11px] font-semibold text-[#16803C]">
                            #{item.requestId}
                          </span>
                        )}
                      </div>
                    </div>
                  </button>

                  {onDelete && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        void onDelete(item.id);
                      }}
                      aria-label={`Delete ${item.title}`}
                      className="w-8 h-8 rounded-lg flex items-center justify-center text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition-colors shrink-0"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  )}
                </div>
              );
            })
          )}
        </div>

        {onOpenFullCenter && (
          <div className="p-3.5 border-t border-slate-200 bg-slate-50">
            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenFullCenter();
              }}
              className="w-full inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl bg-[#16803C] hover:bg-[#11662F] text-white text-xs font-semibold transition-colors min-h-[42px]"
            >
              <span>Open Full Notification Center</span>
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
