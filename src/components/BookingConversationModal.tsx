import React, { FormEvent, useCallback, useEffect, useRef, useState } from 'react';
import { AlertCircle, Loader2, MessageSquare, RefreshCw, Send, X } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { ServiceRequest } from '../types/fixnow';
import {
  AppwriteConversationMessage,
  getOrCreateBookingConversation,
  listConversationMessages,
  markConversationRead,
  sendConversationMessage,
} from '../services/appwriteMessaging';

const PAGE_SIZE = 50;

interface BookingConversationModalProps {
  booking: ServiceRequest;
  viewerRole: 'customer' | 'technician';
  expectedConversationId?: string;
  contactPhone?: string;
  onClose: () => void;
}

function formatMessageTime(value: string): string {
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? ''
    : new Intl.DateTimeFormat(undefined, {
        dateStyle: 'medium',
        timeStyle: 'short',
      }).format(date);
}

function mergeMessages(
  current: AppwriteConversationMessage[],
  incoming: AppwriteConversationMessage[]
): AppwriteConversationMessage[] {
  const byId = new Map(current.map((message) => [message.id, message]));
  for (const message of incoming) byId.set(message.id, message);
  return Array.from(byId.values()).sort(
    (left, right) => left.createdAt.localeCompare(right.createdAt) || left.id.localeCompare(right.id)
  );
}

export const BookingConversationModal: React.FC<BookingConversationModalProps> = ({
  booking,
  viewerRole,
  expectedConversationId,
  contactPhone,
  onClose,
}) => {
  const { currentUser } = useAuth();
  const [conversationId, setConversationId] = useState<string | null>(null);
  const [messages, setMessages] = useState<AppwriteConversationMessage[]>([]);
  const [oldestOffset, setOldestOffset] = useState(0);
  const [hasOlder, setHasOlder] = useState(false);
  const [initialUnreadCount, setInitialUnreadCount] = useState(0);
  const [draft, setDraft] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [sending, setSending] = useState(false);
  const [retryToken, setRetryToken] = useState(0);
  const [firstUnreadMessageId, setFirstUnreadMessageId] = useState<string | null>(null);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const operationBusyRef = useRef(false);
  const knownTotalRef = useRef(0);
  const scrollToBottomRef = useRef(false);

  const isAuthorizedViewer =
    viewerRole === 'customer'
      ? currentUser?.role === 'customer' && currentUser.id === booking.customerId
      : currentUser?.role === 'technician' &&
        currentUser.id === booking.assignedTechnicianId;
  const otherParticipantName =
    viewerRole === 'customer'
      ? booking.assignedTechnicianName || 'Assigned Technician'
      : booking.customerName;

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    setMessages([]);
    setConversationId(null);
    setInitialUnreadCount(0);
    setFirstUnreadMessageId(null);
    setOldestOffset(0);
    setHasOlder(false);
    knownTotalRef.current = 0;

    void (async () => {
      try {
        if (!isAuthorizedViewer) {
          throw new Error('Only the booking owner or currently assigned technician can open this chat.');
        }
        const conversation = await getOrCreateBookingConversation(booking.id);
        if (
          expectedConversationId &&
          conversation.id !== expectedConversationId
        ) {
          throw new Error('This booking conversation is no longer available to your account.');
        }
        if (!active) return;
        setConversationId(conversation.id);
        setInitialUnreadCount(conversation.unreadCount);

        const firstPage = await listConversationMessages({
          conversationId: conversation.id,
          limit: PAGE_SIZE,
          offset: 0,
        });
        const startOffset = Math.min(
          Math.max(firstPage.total - PAGE_SIZE, 0),
          5000
        );
        const latestPage =
          startOffset > 0
            ? await listConversationMessages({
                conversationId: conversation.id,
                limit: PAGE_SIZE,
                offset: startOffset,
              })
            : firstPage;
        if (!active) return;
        setMessages(latestPage.items);
        setOldestOffset(startOffset);
        setHasOlder(startOffset > 0);
        setFirstUnreadMessageId(
          latestPage.items.find((message) => message.unreadForCaller)?.id || null
        );
        knownTotalRef.current = firstPage.total;
        scrollToBottomRef.current = true;
        try {
          await markConversationRead(conversation.id);
        } catch (readError) {
          if (active) {
            setError(
              readError instanceof Error
                ? readError.message
                : 'Messages loaded, but read status could not be updated.'
            );
          }
        }
      } catch (loadError) {
        if (active) {
          setError(
            loadError instanceof Error ? loadError.message : 'Could not load this conversation.'
          );
        }
      } finally {
        if (active) setLoading(false);
      }
    })();

    return () => {
      active = false;
    };
  }, [
    booking.id,
    currentUser?.id,
    currentUser?.role,
    expectedConversationId,
    isAuthorizedViewer,
    retryToken,
  ]);

  const refreshLatest = useCallback(
    async (silent = false) => {
      if (!conversationId || operationBusyRef.current) return;
      operationBusyRef.current = true;
      if (!silent) setRefreshing(true);
      try {
        const firstPage = await listConversationMessages({
          conversationId,
          limit: PAGE_SIZE,
          offset: 0,
        });
        const latestOffset = Math.min(
          Math.max(firstPage.total - PAGE_SIZE, 0),
          5000
        );
        const latestPage =
          latestOffset > 0
            ? await listConversationMessages({
                conversationId,
                limit: PAGE_SIZE,
                offset: latestOffset,
              })
            : firstPage;
        setMessages((current) => mergeMessages(current, latestPage.items));
        if (firstPage.total > knownTotalRef.current) {
          const firstUnread = latestPage.items.find((message) => message.unreadForCaller);
          if (firstUnread) setFirstUnreadMessageId(firstUnread.id);
          knownTotalRef.current = firstPage.total;
          scrollToBottomRef.current = true;
          await markConversationRead(conversationId);
        }
        setError(null);
      } catch (refreshError) {
        setError(
          refreshError instanceof Error
            ? refreshError.message
            : 'Could not refresh this conversation.'
        );
      } finally {
        operationBusyRef.current = false;
        if (!silent) setRefreshing(false);
      }
    },
    [conversationId]
  );

  useEffect(() => {
    if (!conversationId || loading) return;
    const timer = window.setInterval(() => {
      void refreshLatest(true);
    }, 10000);
    return () => window.clearInterval(timer);
  }, [conversationId, loading, refreshLatest]);

  useEffect(() => {
    if (scrollToBottomRef.current && scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
      scrollToBottomRef.current = false;
    }
  }, [messages]);

  const handleLoadOlder = async () => {
    if (!conversationId || !hasOlder || loadingOlder) return;
    const nextOffset = Math.max(0, oldestOffset - PAGE_SIZE);
    setLoadingOlder(true);
    setError(null);
    try {
      const page = await listConversationMessages({
        conversationId,
        limit: PAGE_SIZE,
        offset: nextOffset,
      });
      setMessages((current) => mergeMessages(page.items, current));
      setOldestOffset(nextOffset);
      setHasOlder(nextOffset > 0);
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : 'Could not load earlier messages.');
    } finally {
      setLoadingOlder(false);
    }
  };

  const handleSend = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const body = draft.trim();
    if (!conversationId || !body || sending) return;
    setSending(true);
    setError(null);
    try {
      const message = await sendConversationMessage(conversationId, body);
      setMessages((current) => mergeMessages(current, [message]));
      knownTotalRef.current += 1;
      setDraft('');
      scrollToBottomRef.current = true;
      try {
        await markConversationRead(conversationId);
      } catch (readError) {
        setError(
          readError instanceof Error
            ? readError.message
            : 'Message sent, but read status could not be updated.'
        );
      }
    } catch (sendError) {
      setError(sendError instanceof Error ? sendError.message : 'Could not send this message.');
    } finally {
      setSending(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[60] flex items-end sm:items-center justify-center bg-slate-950/55 backdrop-blur-xs p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="booking-chat-title"
    >
      <section className="w-full max-w-2xl h-[92vh] sm:h-[min(760px,88vh)] bg-[#F7FCF9] rounded-t-3xl sm:rounded-3xl shadow-2xl flex flex-col overflow-hidden border border-white">
        <header className="shrink-0 flex items-center justify-between gap-3 p-4 sm:px-6 sm:py-5 border-b border-emerald-100 bg-white">
          <div className="min-w-0">
            <p className="text-[11px] font-mono text-slate-500 truncate">
              Booking {booking.id} · {booking.problemName}
            </p>
            <h2
              id="booking-chat-title"
              className="font-display text-lg sm:text-xl font-bold text-[#0D3B20] truncate"
            >
              Message {otherParticipantName}
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Booking conversation · visible only to its customer and assigned technician
            </p>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            {contactPhone && viewerRole === 'customer' && (
              <a
                href={`tel:${contactPhone}`}
                className="hidden sm:inline-flex min-h-[40px] items-center rounded-xl border border-emerald-200 px-3 text-xs font-semibold text-[#16803C] hover:bg-emerald-50"
              >
                Call
              </a>
            )}
            <button
              type="button"
              disabled={!conversationId || refreshing}
              onClick={() => void refreshLatest()}
              aria-label="Refresh messages"
              className="w-10 h-10 rounded-xl flex items-center justify-center text-[#16803C] hover:bg-emerald-50 disabled:opacity-50"
            >
              <RefreshCw className={`w-4 h-4 ${refreshing ? 'animate-spin' : ''}`} />
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close conversation"
              className="w-10 h-10 rounded-xl flex items-center justify-center text-slate-500 hover:bg-slate-100"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </header>

        {contactPhone && viewerRole === 'customer' && (
          <a
            href={`tel:${contactPhone}`}
            className="sm:hidden mx-4 mt-3 min-h-[40px] rounded-xl bg-emerald-50 border border-emerald-100 text-[#16803C] text-xs font-semibold flex items-center justify-center"
          >
            Call technician
          </a>
        )}

        {initialUnreadCount > 0 && (
          <div className="mx-4 mt-3 rounded-xl bg-emerald-50 border border-emerald-100 px-3 py-2 text-xs font-semibold text-[#0D3B20]">
            {initialUnreadCount} unread message{initialUnreadCount === 1 ? '' : 's'}
          </div>
        )}

        {error && (
          <div
            className="mx-4 mt-3 rounded-xl bg-rose-50 border border-rose-200 p-3 text-xs text-rose-800 flex items-start justify-between gap-3"
            role="alert"
          >
            <span className="inline-flex items-start gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              {error}
            </span>
            <button
              type="button"
              onClick={() => setRetryToken((value) => value + 1)}
              className="shrink-0 font-semibold underline"
            >
              Retry
            </button>
          </div>
        )}

        <div
          ref={scrollRef}
          className="flex-1 min-h-0 overflow-y-auto px-4 py-4 sm:px-6 space-y-3"
          aria-live="polite"
        >
          {hasOlder && (
            <div className="text-center">
              <button
                type="button"
                disabled={loadingOlder}
                onClick={() => void handleLoadOlder()}
                className="px-3 py-2 rounded-lg text-xs font-semibold text-[#16803C] hover:bg-emerald-50 disabled:opacity-60"
              >
                {loadingOlder ? 'Loading earlier messages…' : 'Load earlier messages'}
              </button>
            </div>
          )}

          {loading && (
            <div className="h-full min-h-40 flex flex-col items-center justify-center text-center text-slate-500">
              <Loader2 className="w-6 h-6 animate-spin text-[#16803C] mb-2" />
              <p className="text-sm font-semibold">Loading conversation…</p>
            </div>
          )}

          {!loading && messages.length === 0 && (
            <div className="h-full min-h-40 flex flex-col items-center justify-center text-center text-slate-500">
              <span className="w-12 h-12 rounded-2xl bg-white border border-emerald-100 flex items-center justify-center text-[#16803C] mb-3">
                <MessageSquare className="w-5 h-5" />
              </span>
              <p className="text-sm font-semibold text-[#143321]">No messages yet</p>
              <p className="text-xs mt-1">Send a message about this booking to start the conversation.</p>
            </div>
          )}

          {!loading &&
            messages.map((message) => {
              const isMine = message.senderId === currentUser?.id;
              return (
                <React.Fragment key={message.id}>
                  {firstUnreadMessageId === message.id && (
                    <div className="flex items-center gap-3 py-1 text-[10px] font-bold uppercase tracking-wide text-[#16803C]">
                      <span className="h-px flex-1 bg-emerald-200" />
                      <span>Unread messages</span>
                      <span className="h-px flex-1 bg-emerald-200" />
                    </div>
                  )}
                  <div className={`flex ${isMine ? 'justify-end' : 'justify-start'}`}>
                    <article
                      className={`max-w-[88%] sm:max-w-[75%] rounded-2xl px-3.5 py-2.5 shadow-xs ${
                        isMine
                          ? 'bg-[#16803C] text-white rounded-br-md'
                          : 'bg-white border border-emerald-100 text-[#143321] rounded-bl-md'
                      }`}
                    >
                      <p className={`text-[10px] font-semibold mb-1 ${isMine ? 'text-emerald-100' : 'text-slate-500'}`}>
                        {isMine ? 'You' : otherParticipantName}
                      </p>
                      <p className="text-sm whitespace-pre-wrap break-words">{message.body}</p>
                      <time
                        dateTime={message.createdAt}
                        className={`block text-[10px] mt-1.5 text-right ${
                          isMine ? 'text-emerald-100' : 'text-slate-400'
                        }`}
                      >
                        {formatMessageTime(message.createdAt)}
                      </time>
                    </article>
                  </div>
                </React.Fragment>
              );
            })}
        </div>

        <form
          onSubmit={(event) => void handleSend(event)}
          className="shrink-0 border-t border-emerald-100 bg-white p-3 sm:p-4 sm:px-6"
        >
          <div className="flex items-end gap-2">
            <label htmlFor="booking-chat-message" className="sr-only">
              Message
            </label>
            <textarea
              id="booking-chat-message"
              rows={2}
              maxLength={2000}
              value={draft}
              onChange={(event) => setDraft(event.target.value)}
              placeholder="Write a message about this booking…"
              disabled={loading || !conversationId || sending}
              className="min-h-[48px] max-h-32 flex-1 resize-y rounded-xl border border-emerald-200 bg-[#F7FCF9] px-3.5 py-3 text-sm text-[#143321] placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#16803C] disabled:opacity-60"
            />
            <button
              type="submit"
              disabled={loading || !conversationId || sending || !draft.trim()}
              className="min-h-[48px] px-4 rounded-xl bg-[#16803C] hover:bg-[#11662F] disabled:opacity-50 text-white text-xs font-bold inline-flex items-center justify-center gap-2 shadow-xs"
            >
              {sending ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
              <span className="hidden sm:inline">{sending ? 'Sending…' : 'Send'}</span>
            </button>
          </div>
          <p className="text-[10px] text-slate-400 text-right mt-1.5">
            {draft.length}/2000 · Text only
          </p>
        </form>
      </section>
    </div>
  );
};
