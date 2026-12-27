import { describe, expect, it } from 'vitest';
import type { ChatMessage } from '../network/nostrTransport';
import {
  clearAllSavedData,
  deleteSavedRoom,
  loadNotificationPreference,
  loadRoomMessages,
  loadSavedRooms,
  saveNotificationPreference,
  saveRoomMessages,
  updateSavedRoom,
  upsertSavedRoom,
  type SavedRoom,
  type StorageLike,
} from './roomStore';

function createMemoryStorage(): StorageLike {
  const map = new Map<string, string>();
  return {
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, value) => {
      map.set(key, value);
    },
    removeItem: (key) => {
      map.delete(key);
    },
    key: (index) => [...map.keys()][index] ?? null,
    get length() {
      return map.size;
    },
  };
}

function makeRoom(roomTag: string, roomName: string, lastMessageAt: number): SavedRoom {
  return {
    roomTag,
    roomName,
    nickname: 'Alice',
    encryptionKeyBase64: 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=',
    phraseCount: 12,
    relays: ['wss://nos.lol/'],
    unreadCount: 0,
    lastMessageAt,
    lastReadAt: lastMessageAt,
    createdAt: lastMessageAt,
  };
}

function makeMessage(id: string, text: string, timestamp: number): ChatMessage {
  return {
    id,
    eventId: `evt-${id}`,
    senderPubkey: 'pub-1',
    senderName: 'Alice',
    text,
    timestamp,
    isOwn: true,
    deliveryStatus: 'sending',
    acceptedRelays: 2,
    totalRelays: 4,
  };
}

describe('roomStore', () => {
  it('salva, atualiza, ordena por atividade recente e remove conversas', () => {
    const storage = createMemoryStorage();
    upsertSavedRoom(makeRoom('tag-a', 'Maria', 1000), storage);
    upsertSavedRoom(makeRoom('tag-b', 'João', 2000), storage);

    let rooms = loadSavedRooms(storage);
    expect(rooms.map((r) => r.roomTag)).toEqual(['tag-b', 'tag-a']);

    rooms = updateSavedRoom(
      'tag-a',
      { unreadCount: 3, lastMessageAt: 5000, lastMessageText: 'Oi!' },
      storage,
    );
    expect(rooms.map((r) => r.roomTag)).toEqual(['tag-a', 'tag-b']);
    expect(rooms[0].unreadCount).toBe(3);

    saveRoomMessages('tag-a', [makeMessage('1', 'Oi!', 5000)], storage);
    const loadedMsgs = loadRoomMessages('tag-a', storage);
    expect(loadedMsgs).toHaveLength(1);
    expect(loadedMsgs[0].deliveryStatus).toBe('sent');

    deleteSavedRoom('tag-a', storage);
    expect(loadSavedRooms(storage).map((r) => r.roomTag)).toEqual(['tag-b']);
    expect(loadRoomMessages('tag-a', storage)).toEqual([]);
  });

  it('limpa todas as conversas e mensagens com clearAllSavedData', () => {
    const storage = createMemoryStorage();
    upsertSavedRoom(makeRoom('tag-x', 'Grupo', 100), storage);
    saveRoomMessages('tag-x', [makeMessage('1', 'Teste', 100)], storage);

    clearAllSavedData(storage);
    expect(loadSavedRooms(storage)).toEqual([]);
    expect(loadRoomMessages('tag-x', storage)).toEqual([]);
  });

  it('salva e carrega preferência de notificações', () => {
    const storage = createMemoryStorage();
    expect(loadNotificationPreference(storage)).toBe(true);
    saveNotificationPreference(false, storage);
    expect(loadNotificationPreference(storage)).toBe(false);
    saveNotificationPreference(true, storage);
    expect(loadNotificationPreference(storage)).toBe(true);
  });
});
