import React, { useState } from 'react';
import { Bell, LogOut, LucideIcon } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { AppNotification } from '../types/fixnow';
import { BrandMark, FIXNOW_TAGLINE } from './BrandMark';
import { NotificationsDrawer } from './NotificationsDrawer';
import { UserAvatar } from './UserAvatar';

export interface NavDestination {
  id: string;
  label: string;
  icon: LucideIcon;
  mobileLabel?: string;
  badgeCount?: number;
}

interface AppShellProps {
  roleLabel: string;
  navItems: NavDestination[];
  activeNavId: string;
  onSelectNav: (id: string) => void;
  primaryActionLabel?: string;
  onPrimaryAction?: () => void;
  onOpenNotificationsPage?: () => void;
  onSelectNotification?: (item: AppNotification) => void;
  children: React.ReactNode;
}

export const AppShell: React.FC<AppShellProps> = ({
  roleLabel,
  navItems,
  activeNavId,
  onSelectNav,
  primaryActionLabel,
  onPrimaryAction,
  onOpenNotificationsPage,
  onSelectNotification,
  children,
}) => {
  const {
    currentUser,
    userNotifications,
    unreadCount,
    logout,
    workspaceLoading,
    workspaceError,
    notificationLoading,
    notificationError,
    clearNotificationError,
    refreshState,
    markNotificationRead,
    markAllNotificationsRead,
    deleteNotification,
  } = useAuth();
  const [notifOpen, setNotifOpen] = useState(false);

  const mobileNavItems = navItems;
  const mobileGridClass =
    mobileNavItems.length >= 6
      ? 'grid-cols-6'
      : mobileNavItems.length >= 5
        ? 'grid-cols-5'
        : 'grid-cols-4';

  return (
    <div className="min-h-screen bg-transparent text-[#143321] flex">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex lg:flex-col lg:w-64 lg:fixed lg:inset-y-0 bg-[#0C4A23]/94 backdrop-blur-md text-white z-30 shadow-lg">
        <div className="h-full flex flex-col justify-between p-5">
          <div className="space-y-6">
            <div className="px-2 pt-1">
              <BrandMark size="md" variant="light" showTagline />
              <p className="text-[11px] font-medium text-emerald-200/80 mt-2">{roleLabel}</p>
            </div>

            <nav aria-label="Primary sidebar navigation" className="space-y-1.5">
              {navItems.map((item) => {
                const Icon = item.icon;
                const active = activeNavId === item.id;
                const badgeCount =
                  item.id === 'notifications' ? unreadCount : item.badgeCount || 0;
                const showBadge = badgeCount > 0;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => onSelectNav(item.id)}
                    className={`w-full flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-xl text-sm font-medium transition-colors min-h-[44px] ${
                      active
                        ? 'bg-[#16803C] text-white shadow-xs'
                        : 'text-emerald-100/85 hover:bg-white/10 hover:text-white'
                    }`}
                  >
                    <span className="flex items-center gap-3 min-w-0">
                      <Icon className="w-4 h-4 shrink-0" />
                      <span className="truncate">{item.label}</span>
                    </span>
                    {showBadge && (
                      <span className="px-1.5 py-0.5 rounded-full bg-white text-[#16803C] text-[10px] font-bold tabular-nums">
                        {badgeCount}
                      </span>
                    )}
                  </button>
                );
              })}
            </nav>
          </div>

          <div className="pt-4 border-t border-white/10 space-y-3">
            <div className="px-3 py-2 flex items-center gap-3">
              <UserAvatar
                name={currentUser?.fullName || 'FixNow'}
                imageUrl={currentUser?.profilePicture}
                size="sm"
                variant="dark"
              />
              <div className="min-w-0">
                <p className="text-sm font-semibold text-white truncate">{currentUser?.fullName}</p>
                <p className="text-xs text-emerald-200/80 truncate">{currentUser?.area}</p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => void logout()}
              className="w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium text-emerald-100/85 hover:bg-white/10 hover:text-white transition-colors min-h-[44px]"
            >
              <LogOut className="w-4 h-4 shrink-0" />
              <span>Sign Out</span>
            </button>
          </div>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex-1 min-w-0 lg:pl-64 flex flex-col min-h-screen overflow-x-hidden">
        {/* Top Bar (Compact 54px on mobile, 64px 3-zone on desktop) */}
        <header className="sticky top-0 z-30 h-14 lg:h-16 fixnow-glass-bar border-b px-4 lg:px-8 flex items-center justify-between gap-8">
          <div className="flex items-center gap-3 min-w-0">
            <div className="lg:hidden">
              <BrandMark size="sm" showTagline taglineClassName="hidden sm:block" />
            </div>
            <span className="hidden lg:inline-block text-sm font-semibold text-[#0D3B20] whitespace-nowrap shrink-0">
              {navItems.find((i) => i.id === activeNavId)?.label || roleLabel}
            </span>
          </div>

          <div className="hidden md:flex items-center gap-4 text-xs text-slate-600 whitespace-nowrap shrink-0">
            <span className="font-semibold text-[#16803C]">{FIXNOW_TAGLINE}</span>
            <span aria-hidden="true">·</span>
            <span>{roleLabel}</span>
            <span aria-hidden="true">·</span>
            <span>{currentUser?.area}</span>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {primaryActionLabel && onPrimaryAction && (
              <button
                type="button"
                onClick={onPrimaryAction}
                className="hidden sm:inline-flex items-center justify-center text-center px-4 py-2 rounded-xl bg-[#16803C] hover:bg-[#11662F] text-white text-xs font-bold shadow-xs transition-colors whitespace-nowrap shrink-0 min-h-[40px]"
              >
                {primaryActionLabel}
              </button>
            )}
            <button
              type="button"
              onClick={() => setNotifOpen(true)}
              aria-label="Open notifications"
              className="relative w-11 h-11 rounded-xl border border-white/70 bg-white/65 hover:bg-[#DCFCE7]/80 flex items-center justify-center text-[#143321] transition-colors"
            >
              <Bell className="w-5 h-5" />
              {unreadCount > 0 && (
                <span className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-full bg-[#16803C] text-white text-[10px] font-bold flex items-center justify-center tabular-nums">
                  {unreadCount}
                </span>
              )}
            </button>
            <button
              type="button"
              onClick={() => void logout()}
              aria-label="Sign out"
              className="lg:hidden w-11 h-11 rounded-xl border border-white/70 bg-white/65 hover:bg-[#DCFCE7]/80 flex items-center justify-center text-[#143321] transition-colors"
            >
              <LogOut className="w-4 h-4" />
            </button>
          </div>
        </header>

        {/* Scrollable Page Body */}
        <main className="flex-1 px-4 py-5 pb-[calc(5.75rem+env(safe-area-inset-bottom))] lg:px-8 lg:py-8 lg:pb-10 max-w-6xl w-full mx-auto">
          {workspaceError && (
            <div
              role="alert"
              className="mb-5 p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-sm text-rose-800 flex flex-wrap items-center justify-between gap-3"
            >
              <span>{workspaceError}</span>
              <button
                type="button"
                disabled={workspaceLoading}
                onClick={() => void refreshState()}
                className="font-semibold underline disabled:opacity-60"
              >
                {workspaceLoading ? 'Retrying…' : 'Retry'}
              </button>
            </div>
          )}
          {notificationError && activeNavId !== 'notifications' && !notifOpen && (
            <div
              role="alert"
              className="mb-5 p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-sm text-rose-800 flex flex-wrap items-center justify-between gap-3"
            >
              <span>{notificationError}</span>
              <button
                type="button"
                onClick={clearNotificationError}
                className="font-semibold underline"
              >
                Dismiss
              </button>
            </div>
          )}
          {children}
        </main>

        {/* Mobile Bottom Tab Bar (Thumb Zone) */}
        <nav
          aria-label="Mobile bottom navigation"
          className={`lg:hidden fixed bottom-0 left-0 right-0 z-40 min-h-[64px] fixnow-glass-bar border-t grid ${mobileGridClass} items-center px-1 pt-1 pb-[max(0.35rem,env(safe-area-inset-bottom))]`}
        >
          {mobileNavItems.map((item) => {
            const Icon = item.icon;
            const active = activeNavId === item.id;
            const badgeCount =
              item.id === 'notifications' ? unreadCount : item.badgeCount || 0;
            const showBadge = badgeCount > 0;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onSelectNav(item.id)}
                aria-label={item.label}
                className={`relative flex flex-col items-center justify-center text-center min-h-[48px] px-1 rounded-xl transition-colors ${
                  active ? 'text-[#16803C]' : 'text-slate-500 hover:text-[#143321]'
                }`}
              >
                <div className="relative">
                  <Icon className={`w-5 h-5 shrink-0 ${active ? 'stroke-[2.4]' : 'stroke-[1.8]'}`} />
                  {showBadge && (
                    <span className="absolute -top-1.5 -right-2 min-w-[16px] h-[16px] px-1 rounded-full bg-[#16803C] text-white text-[10px] font-bold flex items-center justify-center tabular-nums">
                      {badgeCount}
                    </span>
                  )}
                </div>
                <span className="text-[10px] sm:text-xs font-medium mt-1 truncate max-w-[68px]">
                  {item.mobileLabel || item.label}
                </span>
              </button>
            );
          })}
        </nav>
      </div>

      <NotificationsDrawer
        open={notifOpen}
        notifications={userNotifications}
        loading={notificationLoading}
        error={notificationError}
        onDismissError={clearNotificationError}
        onClose={() => setNotifOpen(false)}
        onMarkRead={markNotificationRead}
        onMarkAllRead={markAllNotificationsRead}
        onDelete={deleteNotification}
        onSelectNotification={(item) => {
          void markNotificationRead(item.id);
          if (onSelectNotification) {
            setNotifOpen(false);
            onSelectNotification(item);
          }
        }}
        onOpenFullCenter={onOpenNotificationsPage}
      />
    </div>
  );
};
