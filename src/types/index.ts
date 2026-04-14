export type UserMode = 'active' | 'passive';
export type UserRole = 'dater' | 'guest';
export type InviteStatus = 'pending' | 'accepted' | 'declined';
export type ConversationType = 'match' | 'guest_private' | 'group';

export interface User {
  userId: string;
  phone?: string;
  appleId?: string;
  name: string;
  age: number;
  mode: UserMode;
  role: UserRole;
  vibeTags: string[];
  location?: { lat: number; lon: number };
  createdAt: string;
  updatedAt: string;
}

export interface CoverItem {
  itemId: string;
  userId: string;
  type: 'music' | 'book' | 'art' | 'video' | 'photo' | 'text';
  content: {
    title?: string;
    artist?: string;
    text?: string;
    mediaUrl?: string;
    thumbnailUrl?: string;
  };
  order: number;
  createdAt: string;
}

export interface Photo {
  photoId: string;
  userId: string;
  url: string;
  thumbnailUrl: string;
  order: number;
  createdAt: string;
}

export interface Like {
  fromUserId: string;
  toUserId: string;
  createdAt: string;
}

export interface Match {
  matchId: string;
  userAId: string;
  userBId: string;
  matchedAt: string;
  status: 'active' | 'unmatched';
}

export interface CircleMember {
  circleId: string;
  matchId: string;
  invitedByUserId: string;
  guestUserId: string;
  targetUserId: string;
  status: InviteStatus;
  invitedAt: string;
  respondedAt?: string;
}

export interface Conversation {
  conversationId: string;
  type: ConversationType;
  matchId: string;
  participantIds: string[];
  createdAt: string;
  lastMessageAt?: string;
  lastMessagePreview?: string;
  groupConsentUserA?: boolean;
  groupConsentUserB?: boolean;
}

export interface Message {
  messageId: string;
  conversationId: string;
  senderId: string;
  content: string;
  type: 'text' | 'image' | 'gif' | 'reaction';
  sentAt: string;
  readBy: string[];
}