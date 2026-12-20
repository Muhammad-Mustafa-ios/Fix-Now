import React, { useMemo, useState } from 'react';
import {
  ArrowLeft,
  AlertCircle,
  Bell,
  CalendarCheck,
  CheckCheck,
  ChevronRight,
  Home,
  Loader2,
  Trash2,
  User as UserIcon,
} from 'lucide-react';
import { AppNotification } from '../types/fixnow';
import { NotificationPushCard } from '../components/NotificationPushCard';
import {
  formatNotificationDateTime,
  getNotificationVisualStyle,
  isBookingRelatedNotification,
} from '../components/notificationVisuals';

interface CustomerNotificationsScreenProps {
  notifications: AppNotification[];
  unreadCount: number;
  loading: boolean;
  error: string | null;
  onDismissError: () => void;
  onMarkRead: (id: string) => void | Promise<void>;
  onMarkAllRead: () => void | Promise<void>;
  onDelete: (id: string) => void | Promise<void>;
  onOpenNotification: (item: AppNotification) => void;
  onNavigateTab: (tab: 'home' | 'requests' | 'notifications' | 'profile') => void;
  embedded?: boolean;
}

type NotificationFilter = 'all' | 'unread' | 'bookings';

export const CustomerNotificationsScreen: React.FC<CustomerNotificationsScreenProps> = ({
  notifications,
  unreadCount,
  loading,
  error,
  onDismissError,
  onMarkRead,
  onMarkAllRead,
  onDelete,
  onOpenNotification,
  onNavigateTab,
  embedded = false,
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
    <div className={embedded ? 'text-[#143321]' : 'min-h-screen bg-transparent text-[#143321] pb-24'}>
      {embedded ? (
        <div className="max-w-3xl mx-auto flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 mb-4 px-0.5">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => onNavigateTab('home')}
              aria-label="Back to Home"
              className="w-10 h-10 rounded-xl border border-white/70 bg-white/75 hover:bg-[#DCFCE7] flex items-center justify-center text-[#143321] transition-colors shrink-0"
            >
              <ArrowLeft className="w-5 h-5" />
            </button>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h1 className="font-display text-2xl sm:text-3xl font-bold text-[#143321] truncate">
                  Notifications
                </h1>
                {unreadCount > 0 && (
                  <span className="inline-flex items-center justify-center px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-[#16803C] text-white tabular-nums">
                    {unreadCount} new
                  </span>
                )}
              </div>
              <p className="text-xs sm:text-sm text-slate-600 mt-0.5">
                Real-time booking, quotation, counter-offer &amp; technician arrival alerts.
              </p>
            </div>
          </div>

          {unreadCount > 0 && (
            <button
              type="button"
              onClick={() => void onMarkAllRead()}
              className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#ECFDF3] hover:bg-[#d8efe4] text-[#16803C] text-xs font-semibold transition-colors whitespace-nowrap shrink-0 min-h-[40px] self-start sm:self-auto"
            >
              <CheckCheck className="w-4 h-4 shrink-0" />
              <span>Mark all read</span>
            </button>
          )}
        </div>
      ) : (
        <header className="sticky top-0 z-20 fixnow-glass-bar border-b px-4 py-3.5">
          <div className="max-w-3xl mx-auto flex items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <button
                type="button"
                onClick={() => onNavigateTab('home')}
                aria-label="Back to Home"
                className="w-10 h-10 rounded-xl border border-white/70 bg-white/75 hover:bg-[#DCFCE7] flex items-center justify-center text-[#143321] transition-colors shrink-0"
              >
                <ArrowLeft className="w-5 h-5" />
              </button>
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <h1 className="font-display text-lg font-bold text-[#143321] truncate">
                    Notifications
                  </h1>
                  {unreadCount > 0 && (
                    <span className="inline-flex items-center justify-center px-2 py-0.5 rounded-full text-[11px] font-bold bg-[#16803C] text-white tabular-nums">
                      {unreadCount} new
                    </span>
                  )}
                </div>
                <p className="text-xs text-slate-500 truncate">
                  Real-time booking, quotation &amp; technician arrival alerts
                </p>
              </div>
            </div>

            {unreadCount > 0 && (
              <button
                type="button"
                onClick={() => void onMarkAllRead()}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-[#ECFDF3] hover:bg-[#d8efe4] text-[#16803C] text-xs font-semibold transition-colors whitespace-nowrap shrink-0 min-h-[40px]"
              >
                <CheckCheck className="w-4 h-4 shrink-0" />
                <span>Mark all read</span>
              </button>
            )}
          </div>
        </header>
      )}

      <div className={embedded ? 'max-w-3xl mx-auto space-y-4' : 'max-w-3xl mx-auto px-4 pt-4 space-y-4'}>
        {error && (
          <div
            role="alert"
            className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-sm text-rose-800 flex items-start gap-2"
          >
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span className="flex-1">{error}</span>
            <button type="button" onClick={onDismissError} className="text-xs font-semibold underline">
              Dismiss
            </button>
          </div>
        )}
        <NotificationPushCard />

        {/* Filter Tabs: All / Unread / Bookings */}
        <div
          role="tablist"
          aria-label="Filter notifications"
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
                    ? 'bg-[#16803C] text-white shadow-xs'
                    : 'text-slate-600 hover:bg-[#ECFDF3]/70 hover:text-[#143321]'
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>

        {/* Notifications Feed */}
        {loading && notifications.length === 0 ? (
          <div role="status" className="fixnow-glass-card rounded-3xl p-10 text-center text-sm text-slate-600">
            <Loader2 className="w-5 h-5 animate-spin mx-auto mb-2 text-[#16803C]" />
            Loading notifications…
          </div>
        ) : error && notifications.length === 0 ? (
          <div className="fixnow-glass-card rounded-3xl p-10 text-center text-sm text-slate-600">
            Notifications could not be loaded.
          </div>
        ) : filtered.length === 0 ? (
          <div className="fixnow-glass-card rounded-3xl p-10 text-center">
            <div className="w-12 h-12 rounded-2xl bg-[#ECFDF3] text-[#16803C] flex items-center justify-center mx-auto">
              <Bell className="w-6 h-6" />
            </div>
            <p className="text-sm font-bold text-[#143321] mt-3">
              {filter === 'unread'
                ? 'All caught up!'
                : filter === 'bookings'
                  ? 'No booking alerts yet'
                  : 'No notifications yet'}
            </p>
            <p className="text-xs text-slate-500 mt-1 max-w-sm mx-auto leading-relaxed">
              {filter === 'unread'
                ? 'Every notification has been marked as read.'
                : 'Live alerts for booking submissions, quotations, counter-offers, live technician travel, and completion will appear here automatically.'}
            </p>
          </div>
        ) : (
          <div className="space-y-2.5">
            {filtered.map((item) => {
              const visual = getNotificationVisualStyle(item);
              const Icon = visual.icon;
              return (
                <div
                  key={item.id}
                  className={`group rounded-2xl transition-all ${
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
                              aria-label="Unread notification"
                            />
                          )}
                          <p
                            className={`text-sm leading-snug ${
                              item.read
                                ? 'font-semibold text-[#143321]'
                                : 'font-bold text-[#0F2A21]'
                            }`}
                          >
                            {item.title}
                          </p>
                          <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-white/90 text-[#16803C] border border-[#DCEFE6]">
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
                          {item.requestId && (
                            <span className="inline-flex items-center gap-0.5 text-[11px] font-semibold text-[#16803C]">
                              <span>View booking</span>
                              <ChevronRight className="w-3 h-3" />
                            </span>
                          )}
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
        )}
      </div>

      {/* Preserved Customer Bottom Navigation (only in standalone mode) */}
      {!embedded && (
        <nav
          aria-label="Customer bottom navigation"
          className="fixed bottom-0 left-0 right-0 z-30 min-h-[64px] fixnow-glass-bar border-t grid grid-cols-4 items-center px-2 pt-1 pb-[max(0.35rem,env(safe-area-inset-bottom))]"
        >
          {(
            [
              { id: 'home', label: 'Home', icon: Home },
              { id: 'requests', label: 'Bookings', icon: CalendarCheck },
              { id: 'notifications', label: 'Notifications', icon: Bell },
              { id: 'profile', label: 'Profile', icon: UserIcon },
            ] as const
          ).map((navItem) => {
            const Icon = navItem.icon;
            const active = navItem.id === 'notifications';
            return (
              <button
                key={navItem.id}
                type="button"
                onClick={() => onNavigateTab(navItem.id)}
                className={`relative flex flex-col items-center justify-center min-h-[48px] rounded-xl transition-colors ${
                  active ? 'text-[#16803C]' : 'text-slate-500 hover:text-[#143321]'
                }`}
              >
                <div className="relative">
                  <Icon className={`w-5 h-5 ${active ? 'stroke-[2.4]' : 'stroke-[1.9]'}`} />
                  {navItem.id === 'notifications' && unreadCount > 0 && (
                    <span className="absolute -top-1.5 -right-2 min-w-[16px] h-[16px] px-1 rounded-full bg-[#16803C] text-white text-[10px] font-bold flex items-center justify-center tabular-nums">
                      {unreadCount}
                    </span>
                  )}
                </div>
                <span className="text-[11px] font-medium mt-1">{navItem.label}</span>
              </button>
            );
          })}
        </nav>
      )}
    </div>
  );
};
