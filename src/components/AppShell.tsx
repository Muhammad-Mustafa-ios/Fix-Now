import React, { useState } from 'react';
import { Bell, LogOut, LucideIcon } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { BrandMark } from './BrandMark';
import { NotificationsDrawer } from './NotificationsDrawer';
import { UserAvatar } from './UserAvatar';

export interface NavDestination {
  id: string;
  label: string;
  icon: LucideIcon;
}

interface AppShellProps {
  roleLabel: string;
  navItems: NavDestination[];
  activeNavId: string;
  onSelectNav: (id: string) => void;
  primaryActionLabel?: string;
  onPrimaryAction?: () => void;
  children: React.ReactNode;
}

export const AppShell: React.FC<AppShellProps> = ({
  roleLabel,
  navItems,
  activeNavId,
  onSelectNav,
  primaryActionLabel,
  onPrimaryAction,
  children,
}) => {
  const {
    currentUser,
    userNotifications,
    unreadCount,
    logout,
    markNotificationRead,
    markAllNotificationsRead,
  } = useAuth();
  const [notifOpen, setNotifOpen] = useState(false);

  return (
    <div className="min-h-screen bg-[#F6F8FA] text-slate-900 flex">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex lg:flex-col lg:w-64 lg:fixed lg:inset-y-0 bg-[#0B1B36] text-white z-30">
        <div className="h-full flex flex-col justify-between p-5">
          <div className="space-y-6">
            <div className="px-2 pt-1">
              <BrandMark size="md" variant="light" />
              <p className="text-[11px] font-medium text-emerald-300 mt-2.5">{roleLabel}</p>
            </div>

            <nav aria-label="Primary sidebar navigation" className="space-y-1.5">
              {navItems.map((item) => {
                const Icon = item.icon;
                const active = activeNavId === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => onSelectNav(item.id)}
                    className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-sm font-medium transition-colors min-h-[44px] ${
                      active
                        ? 'bg-emerald-600 text-white'
                        : 'text-slate-300 hover:bg-white/10 hover:text-white'
                    }`}
                  >
                    <Icon className="w-4 h-4 shrink-0" />
                    <span>{item.label}</span>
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
                <p className="text-xs text-slate-400 truncate">{currentUser?.area}</p>
              </div>
            </div>
            <button
              type="button"
              onClick={logout}
              className="w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium text-slate-300 hover:bg-white/10 hover:text-white transition-colors min-h-[44px]"
            >
              <LogOut className="w-4 h-4 shrink-0" />
              <span>Sign Out</span>
            </button>
          </div>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex-1 lg:pl-64 flex flex-col min-h-screen">
        {/* Top Bar (Compact 54px on mobile, 64px 3-zone on desktop) */}
        <header className="sticky top-0 z-30 h-14 lg:h-16 bg-white/95 backdrop-blur-md border-b border-slate-200 px-4 lg:px-8 flex items-center justify-between gap-8">
          <div className="flex items-center gap-3 min-w-0">
            <div className="lg:hidden">
              <BrandMark size="sm" />
            </div>
            <span className="hidden lg:inline-block text-sm font-semibold text-slate-800 whitespace-nowrap shrink-0">
              {navItems.find((i) => i.id === activeNavId)?.label || roleLabel}
            </span>
          </div>

          <div className="hidden md:flex items-center gap-6 text-xs text-slate-500 whitespace-nowrap shrink-0">
            <span>{roleLabel}</span>
            <span aria-hidden="true">·</span>
            <span>{currentUser?.area}</span>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {primaryActionLabel && onPrimaryAction && (
              <button
                type="button"
                onClick={onPrimaryAction}
                className="hidden sm:inline-flex items-center justify-center text-center px-4 py-2 rounded-xl bg-[#0B1B36] hover:bg-[#13294b] text-white text-xs font-semibold transition-colors whitespace-nowrap shrink-0 min-h-[40px]"
              >
                {primaryActionLabel}
              </button>
            )}
            <button
              type="button"
              onClick={() => setNotifOpen(true)}
              aria-label="Open notifications"
              className="relative w-11 h-11 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 flex items-center justify-center text-slate-700 transition-colors"
            >
              <Bell className="w-5 h-5" />
              {unreadCount > 0 && (
                <span className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-full bg-emerald-700 text-white text-[10px] font-bold flex items-center justify-center tabular-nums">
                  {unreadCount}
                </span>
              )}
            </button>
            <button
              type="button"
              onClick={logout}
              aria-label="Sign out"
              className="lg:hidden w-11 h-11 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 flex items-center justify-center text-slate-700 transition-colors"
            >
              <LogOut className="w-4 h-4" />
            </button>
          </div>
        </header>

        {/* Scrollable Page Body */}
        <main className="flex-1 px-4 py-5 pb-24 lg:px-8 lg:py-8 lg:pb-10 max-w-6xl w-full mx-auto">
          {children}
        </main>

        {/* Mobile Bottom Tab Bar (Thumb Zone) */}
        <nav
          aria-label="Mobile bottom navigation"
          className="lg:hidden fixed bottom-0 left-0 right-0 z-40 h-16 bg-white/95 backdrop-blur-md border-t border-slate-200 grid grid-cols-4 items-center px-1"
        >
          {navItems.slice(0, 4).map((item) => {
            const Icon = item.icon;
            const active = activeNavId === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onSelectNav(item.id)}
                className={`flex flex-col items-center justify-center text-center min-h-[48px] px-1 rounded-xl transition-colors ${
                  active ? 'text-emerald-700' : 'text-slate-500 hover:text-slate-800'
                }`}
              >
                <Icon className={`w-5 h-5 shrink-0 ${active ? 'stroke-[2.4]' : 'stroke-[1.8]'}`} />
                <span className="text-[11px] sm:text-xs font-medium mt-1 truncate max-w-[76px]">
                  {item.label}
                </span>
              </button>
            );
          })}
        </nav>
      </div>

      <NotificationsDrawer
        open={notifOpen}
        notifications={userNotifications}
        onClose={() => setNotifOpen(false)}
        onMarkRead={markNotificationRead}
        onMarkAllRead={markAllNotificationsRead}
      />
    </div>
  );
};
