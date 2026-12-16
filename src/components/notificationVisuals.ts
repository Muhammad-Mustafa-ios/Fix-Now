import {
  AlertTriangle,
  BadgeCheck,
  Bell,
  CalendarClock,
  CheckCircle2,
  ClipboardCheck,
  DollarSign,
  LucideIcon,
  MapPin,
  MessageSquareMore,
  Navigation,
  Receipt,
  ShieldAlert,
  Sparkles,
  UserPlus,
  Wrench,
  XCircle,
} from 'lucide-react';
import { AppNotification } from '../types/fixnow';

export interface NotificationVisualStyle {
  icon: LucideIcon;
  iconBgClass: string;
  iconTextClass: string;
  categoryLabel: string;
}

export function getNotificationVisualStyle(item: AppNotification): NotificationVisualStyle {
  switch (item.eventType) {
    case 'booking_submitted':
    case 'new_booking_assignment':
    case 'nearby_service_request':
    case 'admin_new_booking':
      return {
        icon: ClipboardCheck,
        iconBgClass: 'bg-[#ECFDF3]',
        iconTextClass: 'text-[#16803C]',
        categoryLabel: 'Booking',
      };
    case 'technician_accepted':
    case 'booking_confirmed':
    case 'customer_accepted_quotation':
      return {
        icon: CheckCircle2,
        iconBgClass: 'bg-emerald-100',
        iconTextClass: 'text-[#16803C]',
        categoryLabel: 'Confirmed',
      };
    case 'quotation_received':
      return {
        icon: Receipt,
        iconBgClass: 'bg-[#ECFDF3]',
        iconTextClass: 'text-[#16803C]',
        categoryLabel: 'Quotation',
      };
    case 'technician_counter_offer':
    case 'customer_counter_offer':
      return {
        icon: MessageSquareMore,
        iconBgClass: 'bg-amber-50',
        iconTextClass: 'text-amber-700',
        categoryLabel: 'Negotiation',
      };
    case 'technician_travelling':
      return {
        icon: Navigation,
        iconBgClass: 'bg-[#ECFDF3]',
        iconTextClass: 'text-[#16803C]',
        categoryLabel: 'On the Way',
      };
    case 'technician_approaching':
      return {
        icon: MapPin,
        iconBgClass: 'bg-emerald-100',
        iconTextClass: 'text-[#16803C]',
        categoryLabel: 'Approaching',
      };
    case 'technician_arrived':
      return {
        icon: MapPin,
        iconBgClass: 'bg-emerald-100',
        iconTextClass: 'text-[#16803C]',
        categoryLabel: 'Arrived',
      };
    case 'service_started':
    case 'booking_status_changed':
      return {
        icon: Wrench,
        iconBgClass: 'bg-[#ECFDF3]',
        iconTextClass: 'text-[#16803C]',
        categoryLabel: 'In Progress',
      };
    case 'service_completed':
    case 'review_received':
      return {
        icon: Sparkles,
        iconBgClass: 'bg-emerald-100',
        iconTextClass: 'text-[#16803C]',
        categoryLabel: 'Completed',
      };
    case 'booking_cancelled':
    case 'customer_cancelled_booking':
    case 'admin_booking_cancelled':
      return {
        icon: XCircle,
        iconBgClass: 'bg-rose-50',
        iconTextClass: 'text-rose-600',
        categoryLabel: 'Cancelled',
      };
    case 'payment_charges_updated':
      return {
        icon: DollarSign,
        iconBgClass: 'bg-[#ECFDF3]',
        iconTextClass: 'text-[#16803C]',
        categoryLabel: 'Charges',
      };
    case 'appointment_reminder':
      return {
        icon: CalendarClock,
        iconBgClass: 'bg-amber-50',
        iconTextClass: 'text-amber-700',
        categoryLabel: 'Reminder',
      };
    case 'verification_status_updated':
    case 'admin_new_technician':
      return {
        icon: item.eventType === 'admin_new_technician' ? UserPlus : BadgeCheck,
        iconBgClass: 'bg-[#ECFDF3]',
        iconTextClass: 'text-[#16803C]',
        categoryLabel: 'Verification',
      };
    case 'admin_reported_problem':
      return {
        icon: AlertTriangle,
        iconBgClass: 'bg-amber-50',
        iconTextClass: 'text-amber-700',
        categoryLabel: 'Problem Report',
      };
    case 'admin_system_event':
      return {
        icon: ShieldAlert,
        iconBgClass: 'bg-slate-100',
        iconTextClass: 'text-slate-700',
        categoryLabel: 'System',
      };
    default:
      return {
        icon: Bell,
        iconBgClass: 'bg-[#ECFDF3]',
        iconTextClass: 'text-[#16803C]',
        categoryLabel: 'Alert',
      };
  }
}

export function formatNotificationDateTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return (
    date.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }) +
    ' · ' +
    date.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })
  );
}

export function isBookingRelatedNotification(item: AppNotification): boolean {
  if (item.requestId) return true;
  return (
    item.category === 'booking' ||
    item.category === 'quotation' ||
    item.category === 'tracking' ||
    item.category === 'payment' ||
    item.category === 'reminder'
  );
}
