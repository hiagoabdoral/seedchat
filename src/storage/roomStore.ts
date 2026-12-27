import type { ChatMessage } from '../network/nostrTransport';

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
  key(index: number): string | null;
  readonly length: number;
}

export interface SavedRoom {
  roomTag: string;
  roomName: string;
  nickname: string;
  encryptionKeyBase64: string;
  phraseCount: number;
  relays: string[];
  unreadCount: number;
  lastMessageText?: string;
  lastMessageSender?: string;
  lastMessageAt: number;
  lastReadAt: number;
  createdAt: number;
}

const SAVED_ROOMS_KEY = 'seedchat_v1_saved_rooms';
const MESSAGES_PREFIX = 'seedchat_v1_messages_';
const NOTIFICATIONS_PREF_KEY = 'seedchat_v1_notifications_enabled';
const MAX_STORED_MESSAGES = 500;

function resolveStorage(storage?: StorageLike): StorageLike | null {
  if (storage) return storage;
  try {
    if (typeof globalThis !== 'undefined' && globalThis.localStorage) {
      return globalThis.localStorage;
    }
  } catch {
    return null;
  }
  return null;
}

function messagesKey(roomTag: string): string {
  return `${MESSAGES_PREFIX}${roomTag}`;
}

function sortRooms(rooms: SavedRoom[]): SavedRoom[] {
  return [...rooms].sort((a, b) => {
    const aTime = a.lastMessageAt || a.createdAt;
    const bTime = b.lastMessageAt || b.createdAt;
    return bTime - aTime;
  });
}

function persistRooms(rooms: SavedRoom[], storage: StorageLike): SavedRoom[] {
  const sorted = sortRooms(rooms);
  try {
    storage.setItem(SAVED_ROOMS_KEY, JSON.stringify(sorted));
  } catch {
    // Ignora cota excedida ou storage restrito
  }
  return sorted;
}

function isValidSavedRoom(value: unknown): value is SavedRoom {
  if (typeof value !== 'object' || value === null) return false;
  const item = value as Record<string, unknown>;
  return (
    typeof item.roomTag === 'string' &&
    item.roomTag.length > 0 &&
    typeof item.roomName === 'string' &&
    typeof item.nickname === 'string' &&
    typeof item.encryptionKeyBase64 === 'string' &&
    item.encryptionKeyBase64.length > 0 &&
    typeof item.phraseCount === 'number' &&
    Array.isArray(item.relays) &&
    typeof item.unreadCount === 'number' &&
    typeof item.lastMessageAt === 'number' &&
    typeof item.lastReadAt === 'number' &&
    typeof item.createdAt === 'number'
  );
}

export function loadSavedRooms(storage?: StorageLike): SavedRoom[] {
  const store = resolveStorage(storage);
  if (!store) return [];

  try {
    const raw = store.getItem(SAVED_ROOMS_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return sortRooms(parsed.filter(isValidSavedRoom));
  } catch {
    return [];
  }
}

export function upsertSavedRoom(room: SavedRoom, storage?: StorageLike): SavedRoom[] {
  const store = resolveStorage(storage);
  if (!store) return [room];

  const existing = loadSavedRooms(store);
  const idx = existing.findIndex((item) => item.roomTag === room.roomTag);
  const next =
    idx >= 0
      ? [
          ...existing.slice(0, idx),
          {
            ...existing[idx],
            ...room,
            createdAt: existing[idx].createdAt,
            lastMessageText: room.lastMessageText ?? existing[idx].lastMessageText,
            lastMessageSender: room.lastMessageSender ?? existing[idx].lastMessageSender,
            lastMessageAt: Math.max(existing[idx].lastMessageAt, room.lastMessageAt),
          },
          ...existing.slice(idx + 1),
        ]
      : [...existing, room];

  return persistRooms(next, store);
}

export function updateSavedRoom(
  roomTag: string,
  patch: Partial<SavedRoom>,
  storage?: StorageLike,
): SavedRoom[] {
  const store = resolveStorage(storage);
  if (!store) return [];

  const existing = loadSavedRooms(store);
  const idx = existing.findIndex((item) => item.roomTag === roomTag);
  if (idx < 0) return existing;

  const updated: SavedRoom = {
    ...existing[idx],
    ...patch,
    roomTag: existing[idx].roomTag,
  };
  const next = [...existing.slice(0, idx), updated, ...existing.slice(idx + 1)];
  return persistRooms(next, store);
}

export function deleteSavedRoom(roomTag: string, storage?: StorageLike): SavedRoom[] {
  const store = resolveStorage(storage);
  if (!store) return [];

  const next = loadSavedRooms(store).filter((item) => item.roomTag !== roomTag);
  try {
    store.removeItem(messagesKey(roomTag));
  } catch {
    // Ignora falha de remoção
  }
  return persistRooms(next, store);
}

export function clearAllSavedData(storage?: StorageLike): void {
  const store = resolveStorage(storage);
  if (!store) return;

  try {
    const keysToDelete: string[] = [];
    for (let i = 0; i < store.length; i += 1) {
      const k = store.key(i);
      if (k && (k === SAVED_ROOMS_KEY || k.startsWith(MESSAGES_PREFIX))) {
        keysToDelete.push(k);
      }
    }
    for (const k of keysToDelete) {
      store.removeItem(k);
    }
  } catch {
    // Ignora erro de limpeza
  }
}

export function loadRoomMessages(roomTag: string, storage?: StorageLike): ChatMessage[] {
  const store = resolveStorage(storage);
  if (!store) return [];

  try {
    const raw = store.getItem(messagesKey(roomTag));
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];

    return parsed
      .filter((item): item is ChatMessage => {
        if (typeof item !== 'object' || item === null) return false;
        const msg = item as Record<string, unknown>;
        return (
          typeof msg.id === 'string' &&
          typeof msg.eventId === 'string' &&
          typeof msg.senderName === 'string' &&
          typeof msg.text === 'string' &&
          typeof msg.timestamp === 'number' &&
          typeof msg.isOwn === 'boolean'
        );
      })
      .map((msg) => {
        if (msg.deliveryStatus === 'sending') {
          if ((msg.acceptedRelays ?? 0) > 0) {
            return { ...msg, deliveryStatus: 'sent' as const };
          }
          const copy: ChatMessage = { ...msg };
          delete copy.deliveryStatus;
          return copy;
        }
        return msg;
      });
  } catch {
    return [];
  }
}

export function saveRoomMessages(
  roomTag: string,
  messages: ChatMessage[],
  storage?: StorageLike,
): void {
  const store = resolveStorage(storage);
  if (!store) return;

  const trimmed =
    messages.length > MAX_STORED_MESSAGES
      ? messages.slice(messages.length - MAX_STORED_MESSAGES)
      : messages;

  try {
    store.setItem(messagesKey(roomTag), JSON.stringify(trimmed));
  } catch {
    // Ignora se atingir limite de armazenamento local
  }
}

export function loadNotificationPreference(storage?: StorageLike): boolean {
  const store = resolveStorage(storage);
  if (!store) return true;

  try {
    const value = store.getItem(NOTIFICATIONS_PREF_KEY);
    return value === null ? true : value === 'true';
  } catch {
    return true;
  }
}

export function saveNotificationPreference(
  enabled: boolean,
  storage?: StorageLike,
): void {
  const store = resolveStorage(storage);
  if (!store) return;

  try {
    store.setItem(NOTIFICATIONS_PREF_KEY, enabled ? 'true' : 'false');
  } catch {
    // Ignora falha de gravação
  }
}
