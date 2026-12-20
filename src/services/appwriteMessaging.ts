import { callOperationsFunction } from './appwriteRepository';

export interface AppwriteConversation {
  id: string;
  type: 'booking' | 'technician_support';
  requestId?: string;
  customerId?: string;
  technicianId: string;
  supportStatus?: string;
  lastMessageAt?: string;
  createdAt: string;
  updatedAt: string;
  lastReadAt?: string;
  unreadCount: number;
}

export interface AppwriteConversationMessage {
  id: string;
  conversationId: string;
  senderId: string;
  senderRole: 'customer' | 'technician' | 'admin';
  body: string;
  attachmentIds: string[];
  createdAt: string;
  unreadForCaller: boolean;
}

export interface ConversationPage<T> {
  items: T[];
  total: number;
  hasMore: boolean;
}

interface FunctionResponse<T> {
  ok?: boolean;
  error?: string;
  conversation?: T;
  conversations?: T[];
  messages?: T[];
  message?: T;
  total?: number;
  hasMore?: boolean;
}

function requireOk<T>(response: FunctionResponse<T>, fallback: string): FunctionResponse<T> {
  if (!response.ok) {
    throw new Error(response.error || fallback);
  }
  return response;
}

export async function getOrCreateBookingConversation(
  requestId: string
): Promise<AppwriteConversation> {
  const response = requireOk(
    await callOperationsFunction<FunctionResponse<AppwriteConversation>>(
      'get_or_create_booking_conversation',
      { requestId }
    ),
    'Could not open this booking conversation.'
  );
  if (!response.conversation) throw new Error('Booking conversation response was incomplete.');
  return response.conversation;
}

export async function listConversations(params: {
  limit?: number;
  offset?: number;
} = {}): Promise<ConversationPage<AppwriteConversation>> {
  const response = requireOk(
    await callOperationsFunction<FunctionResponse<AppwriteConversation>>(
      'list_conversations',
      params
    ),
    'Could not load conversations.'
  );
  return {
    items: response.conversations || [],
    total: response.total || 0,
    hasMore: Boolean(response.hasMore),
  };
}

export async function listConversationMessages(params: {
  conversationId: string;
  limit?: number;
  offset?: number;
}): Promise<ConversationPage<AppwriteConversationMessage>> {
  const response = requireOk(
    await callOperationsFunction<FunctionResponse<AppwriteConversationMessage>>(
      'list_conversation_messages',
      params
    ),
    'Could not load conversation messages.'
  );
  return {
    items: response.messages || [],
    total: response.total || 0,
    hasMore: Boolean(response.hasMore),
  };
}

export async function sendConversationMessage(
  conversationId: string,
  body: string
): Promise<AppwriteConversationMessage> {
  const response = requireOk(
    await callOperationsFunction<FunctionResponse<AppwriteConversationMessage>>(
      'send_conversation_message',
      { conversationId, body }
    ),
    'Could not send this message.'
  );
  if (!response.message) throw new Error('Sent message response was incomplete.');
  return response.message;
}

export async function markConversationRead(conversationId: string): Promise<void> {
  requireOk(
    await callOperationsFunction<FunctionResponse<never>>('mark_conversation_read', {
      conversationId,
    }),
    'Could not update conversation read status.'
  );
}
