import React, { useMemo, useState } from 'react';
import { Bell, CheckCheck, ChevronRight, Trash2 } from 'lucide-react';
import { AppNotification } from '../types/fixnow';
import { NotificationPushCard } from '../components/NotificationPushCard';
import {
  formatNotificationDateTime,
  getNotificationVisualStyle,
  isBookingRelatedNotification,
} from '../components/notificationVisuals';

interface TechnicianNotificationsScreenProps {
  notifications: AppNotification[];
  unreadCount: number;
  loading: boolean;
  error: string | null;
  onDismissError: () => void;
  onMarkRead: (id: string) => void | Promise<void>;
  onMarkAllRead: () => void | Promise<void>;
  onDelete: (id: string) => void | Promise<void>;
  onOpenNotification: (item: AppNotification) => void;
}

type NotificationFilter = 'all' | 'unread' | 'bookings';

export const TechnicianNotificationsScreen: React.FC<TechnicianNotificationsScreenProps> = ({
  notifications,
  unreadCount,
  loading,
  error,
  onDismissError,
  onMarkRead,
  onMarkAllRead,
  onDelete,
  onOpenNotification,
}) => {
  const [filter, setFilter] = useState<NotificationFilter>('all');

  const bookingCount = useMemo(
    () => notifications.filter(isBookingRelatedNotification).length,
    [notifications]
  );

  const filtered = useMemo(() => {
    if (filter === 'unread') return notifications.filter((n) => !n.read);
    if (filter === 'bookings') return notifications.filter(isBookingRelatedNotification);
    return notifications;
  }, [filter, notifications]);

  return (
    <div className="space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 px-0.5">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="font-display text-lg sm:text-xl font-bold text-[#143321]">
              Technician Alerts
            </h1>
            {unreadCount > 0 && (
              <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-bold bg-[#16803C] text-white tabular-nums">
                {unreadCount} unread
              </span>
            )}
          </div>
          <p className="text-xs sm:text-sm text-slate-500 mt-0.5">
            Real-time job offers, customer counter-offers, confirmed assignments &amp; reminders
          </p>
        </div>

        {unreadCount > 0 && (
          <button
            type="button"
            onClick={() => void onMarkAllRead()}
            className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#ECFDF3] hover:bg-[#d8efe4] text-[#16803C] text-xs font-semibold transition-colors whitespace-nowrap shrink-0 min-h-[40px]"
          >
            <CheckCheck className="w-4 h-4 shrink-0" />
            <span>Mark all read</span>
          </button>
        )}
      </div>

      <NotificationPushCard />

      {loading && (
        <p role="status" className="rounded-xl bg-slate-50 border border-slate-200 px-3.5 py-3 text-xs text-slate-600">
          Loading notifications…
        </p>
      )}

      {error && (
        <div
          role="alert"
          className="rounded-xl bg-rose-50 border border-rose-200 px-3.5 py-3 text-xs text-rose-800 flex flex-wrap items-center justify-between gap-3"
        >
          <span>{error}</span>
          <button type="button" onClick={onDismissError} className="font-semibold underline">
            Dismiss
          </button>
        </div>
      )}

      {/* Filter Tabs: All / Unread / Bookings */}
      <div
        role="tablist"
        aria-label="Filter technician notifications"
        className="grid grid-cols-3 gap-1.5 fixnow-glass-card p-1.5 rounded-2xl"
      >
        {(
          [
            { id: 'all', label: `All (${notifications.length})` },
            { id: 'unread', label: `Unread (${unreadCount})` },
            { id: 'bookings', label: `Bookings (${bookingCount})` },
          ] as Array<{ id: NotificationFilter; label: string }>
        ).map((tab) => {
          const active = filter === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setFilter(tab.id)}
              className={`py-2 px-3 rounded-xl text-xs font-semibold transition-colors min-h-[38px] ${
                active
                  ? 'bg-[#16803C] text-white'
                  : 'text-slate-600 hover:bg-[#ECFDF3]/70 hover:text-[#143321]'
              }`}
            >
              {tab.label}
            </button>
          );
        })}
      </div>

      {!loading && !error && filtered.length === 0 ? (
        <div className="fixnow-glass-card rounded-2xl p-10 text-center">
          <div className="w-12 h-12 rounded-2xl bg-[#ECFDF3] text-[#16803C] flex items-center justify-center mx-auto">
            <Bell className="w-6 h-6" />
          </div>
          <p className="text-sm font-bold text-[#143321] mt-3">
            {filter === 'unread' ? 'No unread alerts' : 'No notifications yet'}
          </p>
          <p className="text-xs text-slate-500 mt-1 max-w-md mx-auto leading-relaxed">
            Nearby job requests, quotation acceptances, customer counter-offers, cancellations, and upcoming appointment reminders will appear here immediately.
          </p>
        </div>
      ) : filtered.length > 0 ? (
        <div className="space-y-2.5">
          {filtered.map((item) => {
            const visual = getNotificationVisualStyle(item);
            const Icon = visual.icon;
            return (
              <div
                key={item.id}
                className={`rounded-2xl transition-all ${
                  item.read
                    ? 'fixnow-glass-card hover:border-[#16803C]/45'
                    : 'fixnow-mint-glass border-[#22B14C]/45 hover:border-[#16803C]'
                }`}
              >
                <div className="flex items-start gap-3 p-4">
                  <button
                    type="button"
                    onClick={() => onOpenNotification(item)}
                    className="flex-1 flex items-start gap-3 text-left min-w-0"
                  >
                    <div
                      className={`w-10 h-10 rounded-xl ${visual.iconBgClass} ${visual.iconTextClass} flex items-center justify-center shrink-0 mt-0.5`}
                    >
                      <Icon className="w-5 h-5" />
                    </div>

                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        {!item.read && (
                          <span
                            className="w-2 h-2 rounded-full bg-[#16803C] shrink-0"
                            aria-label="Unread alert"
                          />
                        )}
                        <p
                          className={`text-sm leading-snug ${
                            item.read ? 'font-semibold text-slate-800' : 'font-bold text-[#143321]'
                          }`}
                        >
                          {item.title}
                        </p>
                        <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-white text-[#16803C] border border-[#DCEFE6]">
                          {visual.categoryLabel}
                        </span>
                      </div>

                      <p className="text-xs sm:text-[13px] text-slate-600 mt-1 leading-relaxed">
                        {item.message}
                      </p>

                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 mt-2">
                        <span className="text-[11px] text-slate-400 tabular-nums">
                          {formatNotificationDateTime(item.createdAt)}
                        </span>
                        {item.requestId && (
                          <span className="text-[11px] font-semibold text-[#16803C]">
                            Ref: #{item.requestId}
                          </span>
                        )}
                        <span className="inline-flex items-center gap-0.5 text-[11px] font-semibold text-[#16803C]">
                          <span>Open</span>
                          <ChevronRight className="w-3 h-3" />
                        </span>
                      </div>
                    </div>
                  </button>

                  <div className="flex flex-col items-end gap-1.5 shrink-0">
                    {!item.read && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          void onMarkRead(item.id);
                        }}
                        className="text-[11px] font-semibold text-[#16803C] hover:underline px-1.5 py-0.5"
                      >
                        Mark read
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        void onDelete(item.id);
                      }}
                      aria-label={`Delete notification ${item.title}`}
                      className="w-8 h-8 rounded-lg flex items-center justify-center text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition-colors"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      ) : null}
    </div>
  );
};
