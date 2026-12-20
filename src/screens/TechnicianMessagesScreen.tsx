import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { AlertCircle, Loader2, MessageSquare, RefreshCw } from 'lucide-react';
import { AppwriteConversation, listConversations } from '../services/appwriteMessaging';
import { ServiceRequest } from '../types/fixnow';

interface TechnicianMessagesScreenProps {
  technicianId: string;
  assignedJobs: ServiceRequest[];
  refreshVersion: number;
  onUnreadCountChange: (count: number) => void;
  onOpenConversation: (booking: ServiceRequest, conversationId?: string) => void;
}

function formatLastMessageTime(value?: string): string {
  if (!value) return 'No messages yet';
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? 'Conversation available'
    : `Last message ${new Intl.DateTimeFormat(undefined, {
        dateStyle: 'medium',
        timeStyle: 'short',
      }).format(date)}`;
}

export const TechnicianMessagesScreen: React.FC<TechnicianMessagesScreenProps> = ({
  technicianId,
  assignedJobs,
  refreshVersion,
  onUnreadCountChange,
  onOpenConversation,
}) => {
  const [conversations, setConversations] = useState<AppwriteConversation[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [retryToken, setRetryToken] = useState(0);
  const [nextOffset, setNextOffset] = useState(0);
  const [hasMore, setHasMore] = useState(false);

  const assignedRequestIds = useMemo(
    () => new Set(assignedJobs.map((job) => job.id)),
    [assignedJobs]
  );
  const conversationsByRequest = useMemo(
    () => {
      const byRequest = new Map<string, AppwriteConversation>();
      for (const conversation of conversations) {
        if (
          conversation.type === 'booking' &&
          conversation.technicianId === technicianId &&
          conversation.requestId &&
          assignedRequestIds.has(conversation.requestId)
        ) {
          byRequest.set(conversation.requestId, conversation);
        }
      }
      return byRequest;
    },
    [assignedRequestIds, conversations, technicianId]
  );

  const loadConversations = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const page = await listConversations({ limit: 50, offset: 0 });
      setConversations(page.items);
      setNextOffset(page.items.length);
      setHasMore(page.hasMore);
    } catch (loadError) {
      setError(
        loadError instanceof Error ? loadError.message : 'Could not load booking conversations.'
      );
    } finally {
      setLoading(false);
    }
  }, []);

  const loadMoreConversations = async () => {
    if (loadingMore || !hasMore) return;
    setLoadingMore(true);
    setError(null);
    try {
      const page = await listConversations({ limit: 50, offset: nextOffset });
      setConversations((current) => {
        const byId = new Map(current.map((conversation) => [conversation.id, conversation]));
        for (const conversation of page.items) byId.set(conversation.id, conversation);
        return Array.from(byId.values());
      });
      setNextOffset((current) => current + page.items.length);
      setHasMore(page.hasMore);
    } catch (loadError) {
      setError(
        loadError instanceof Error ? loadError.message : 'Could not load more conversations.'
      );
    } finally {
      setLoadingMore(false);
    }
  };

  useEffect(() => {
    void loadConversations();
  }, [loadConversations, refreshVersion, retryToken]);

  const unreadTotal = conversations.reduce((sum, conversation) => {
    if (
      conversation.type === 'booking' &&
      conversation.technicianId === technicianId &&
      conversation.requestId &&
      assignedRequestIds.has(conversation.requestId)
    ) {
      return sum + conversation.unreadCount;
    }
    return sum;
  }, 0);

  useEffect(() => {
    onUnreadCountChange(unreadTotal);
  }, [onUnreadCountChange, unreadTotal]);

  return (
    <section className="space-y-5">
      <header className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
        <div>
          <p className="text-xs font-bold uppercase tracking-widest text-[#16803C]">
            Booking conversations
          </p>
          <h1 className="font-display text-2xl sm:text-3xl font-bold text-[#143321] mt-1">
            Messages
          </h1>
          <p className="text-sm text-slate-500 mt-1">
            Private conversations for your currently assigned bookings.
          </p>
        </div>
        <div className="flex items-center gap-2">
          {unreadTotal > 0 && (
            <span className="rounded-full bg-emerald-100 px-3 py-1.5 text-xs font-bold text-[#0D3B20]">
              {unreadTotal} unread
            </span>
          )}
          <button
            type="button"
            disabled={loading}
            onClick={() => void loadConversations()}
            className="min-h-[40px] px-3 rounded-xl border border-emerald-200 bg-white text-xs font-semibold text-[#16803C] hover:bg-emerald-50 disabled:opacity-60 inline-flex items-center gap-2"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
        </div>
      </header>

      {error && (
        <div
          className="rounded-xl bg-rose-50 border border-rose-200 p-3.5 text-sm text-rose-800 flex flex-wrap items-center justify-between gap-3"
          role="alert"
        >
          <span className="inline-flex items-start gap-2">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            {error}
          </span>
          <button
            type="button"
            disabled={loading}
            onClick={() => setRetryToken((value) => value + 1)}
            className="font-semibold underline disabled:opacity-60"
          >
            Retry
          </button>
        </div>
      )}

      {loading && conversations.length === 0 && (
        <div className="rounded-2xl border border-emerald-100 bg-white p-10 text-center text-slate-500">
          <Loader2 className="w-6 h-6 animate-spin text-[#16803C] mx-auto mb-2" />
          <p className="text-sm font-semibold">Loading conversations…</p>
        </div>
      )}

      {!loading && assignedJobs.length === 0 && (
        <div className="rounded-2xl border border-emerald-100 bg-white p-8 text-center">
          <MessageSquare className="w-7 h-7 text-[#16803C] mx-auto mb-3" />
          <p className="font-semibold text-[#143321]">No assigned bookings</p>
          <p className="text-sm text-slate-500 mt-1">
            Booking conversations will appear here when you have an assigned job.
          </p>
        </div>
      )}

      {assignedJobs.length > 0 && (
        <div className="grid gap-3">
          {assignedJobs.map((booking) => {
            const conversation = conversationsByRequest.get(booking.id);
            return (
              <button
                key={booking.id}
                type="button"
                onClick={() => onOpenConversation(booking, conversation?.id)}
                className="w-full text-left rounded-2xl border border-emerald-100 bg-white p-4 sm:p-5 shadow-xs hover:border-emerald-300 hover:shadow-sm transition-all focus:outline-none focus:ring-2 focus:ring-[#16803C]"
              >
                <div className="flex items-start gap-3">
                  <span className="w-11 h-11 shrink-0 rounded-2xl bg-emerald-50 text-[#16803C] flex items-center justify-center">
                    <MessageSquare className="w-5 h-5" />
                  </span>
                  <div className="flex-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="font-display font-bold text-[#143321] truncate">
                        {booking.problemName}
                      </h2>
                      <span className="text-[10px] uppercase tracking-wide rounded-full bg-slate-100 px-2 py-1 font-bold text-slate-600">
                        {booking.status.replace(/_/g, ' ')}
                      </span>
                      {conversation && conversation.unreadCount > 0 && (
                        <span className="min-w-6 h-6 px-1.5 rounded-full bg-[#16803C] text-white text-[11px] font-bold flex items-center justify-center">
                          {conversation.unreadCount}
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-slate-600 mt-1">
                      Customer: {booking.customerName}
                    </p>
                    <p className="text-[11px] font-mono text-slate-400 mt-1 truncate">
                      Booking {booking.id}
                    </p>
                    <p className="text-xs text-slate-500 mt-2">
                      {formatLastMessageTime(conversation?.lastMessageAt)}
                    </p>
                  </div>
                  <span className="shrink-0 self-center text-xs font-bold text-[#16803C]">
                    {conversation ? 'Open' : 'Start chat'}
                  </span>
                </div>
              </button>
            );
          })}
        </div>
      )}

      {hasMore && (
        <div className="text-center">
          <button
            type="button"
            disabled={loadingMore}
            onClick={() => void loadMoreConversations()}
            className="min-h-[42px] px-4 rounded-xl border border-emerald-200 bg-white text-xs font-semibold text-[#16803C] hover:bg-emerald-50 disabled:opacity-60 inline-flex items-center gap-2"
          >
            {loadingMore && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
            {loadingMore ? 'Loading…' : 'Load more conversations'}
          </button>
        </div>
      )}
    </section>
  );
};
