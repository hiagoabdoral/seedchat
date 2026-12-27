import { SimplePool } from 'nostr-tools/pool';
import { base64ToKey, wipeKey } from '../crypto/seedCrypto';
import type { SavedRoom } from '../storage/roomStore';
import {
  DEFAULT_RELAYS,
  SeedChatTransport,
  type ChatMessage,
  type PublishResult,
  type RelayStatus,
} from './nostrTransport';

export interface ConnectRoomParams {
  roomTag: string;
  encryptionKey: Uint8Array;
  relays?: readonly string[];
  initialMessages?: ChatMessage[];
  lastReadAt?: number;
}

export interface RoomManagerCallbacks {
  onRoomMessagesChange: (roomTag: string, messages: ChatMessage[]) => void;
  onIncomingMessage: (roomTag: string, message: ChatMessage) => void;
  onRoomRelaysChange: (roomTag: string, statuses: RelayStatus[]) => void;
}

export class SeedChatRoomManager {
  private readonly pool: SimplePool;
  private readonly transports: Map<string, SeedChatTransport>;
  private readonly callbacks: RoomManagerCallbacks;
  private destroyed = false;

  constructor(callbacks: RoomManagerCallbacks) {
    this.callbacks = callbacks;
    this.transports = new Map<string, SeedChatTransport>();
    this.pool = new SimplePool({
      enablePing: true,
      enableReconnect: true,
    });
  }

  ensureRoomConnected(params: ConnectRoomParams): SeedChatTransport {
    const existing = this.transports.get(params.roomTag);
    if (existing) {
      return existing;
    }

    const transport = new SeedChatTransport({
      encryptionKey: params.encryptionKey,
      roomTag: params.roomTag,
      relays: params.relays && params.relays.length > 0 ? params.relays : DEFAULT_RELAYS,
      sharedPool: this.pool,
      initialMessages: params.initialMessages ?? [],
      lastReadAt: params.lastReadAt ?? 0,
      onMessagesChange: (messages) => {
        if (!this.destroyed) {
          this.callbacks.onRoomMessagesChange(params.roomTag, messages);
        }
      },
      onNewIncomingMessage: (message) => {
        if (!this.destroyed) {
          this.callbacks.onIncomingMessage(params.roomTag, message);
        }
      },
      onRelayStatusChange: (statuses) => {
        if (!this.destroyed) {
          this.callbacks.onRoomRelaysChange(params.roomTag, statuses);
        }
      },
    });

    this.transports.set(params.roomTag, transport);
    transport.connect();
    return transport;
  }

  disconnectRoom(roomTag: string): void {
    const transport = this.transports.get(roomTag);
    if (!transport) return;
    this.transports.delete(roomTag);
    transport.disconnect();
  }

  syncSavedRooms(
    rooms: SavedRoom[],
    loadMessages: (roomTag: string) => ChatMessage[],
    ephemeralRoomTag?: string | null,
  ): void {
    if (this.destroyed) return;

    const validTags = new Set(rooms.map((room) => room.roomTag));
    if (ephemeralRoomTag) {
      validTags.add(ephemeralRoomTag);
    }

    for (const activeTag of [...this.transports.keys()]) {
      if (!validTags.has(activeTag)) {
        this.disconnectRoom(activeTag);
      }
    }

    for (const room of rooms) {
      if (this.transports.has(room.roomTag)) continue;
      let key: Uint8Array | null = null;
      try {
        key = base64ToKey(room.encryptionKeyBase64);
        this.ensureRoomConnected({
          roomTag: room.roomTag,
          encryptionKey: key,
          relays: room.relays.length > 0 ? room.relays : DEFAULT_RELAYS,
          initialMessages: loadMessages(room.roomTag),
          lastReadAt: room.lastReadAt,
        });
      } catch {
        // Ignora sala com chave local corrompida sem quebrar as demais
      } finally {
        wipeKey(key);
      }
    }
  }

  async sendMessage(
    roomTag: string,
    text: string,
    senderName: string,
  ): Promise<PublishResult> {
    const transport = this.transports.get(roomTag);
    if (!transport) {
      throw new Error('Conversa desconectada.');
    }
    return transport.sendMessage(text, senderName);
  }

  addRelay(roomTag: string, rawUrl: string): string[] {
    const transport = this.transports.get(roomTag);
    if (!transport) {
      throw new Error('Conversa desconectada.');
    }
    transport.addRelay(rawUrl);
    return transport.getRelays();
  }

  removeRelay(roomTag: string, rawUrl: string): string[] {
    const transport = this.transports.get(roomTag);
    if (!transport) return [];
    transport.removeRelay(rawUrl);
    return transport.getRelays();
  }

  restoreDefaultRelays(roomTag: string): string[] {
    const transport = this.transports.get(roomTag);
    if (!transport) return [...DEFAULT_RELAYS];
    for (const url of DEFAULT_RELAYS) {
      try {
        transport.addRelay(url);
      } catch {
        // Relay já presente
      }
    }
    return transport.getRelays();
  }

  getRoomMessages(roomTag: string): ChatMessage[] {
    return this.transports.get(roomTag)?.getMessages() ?? [];
  }

  getRoomRelays(roomTag: string): RelayStatus[] {
    return this.transports.get(roomTag)?.getRelayStatuses() ?? [];
  }

  getNativeSyncSnapshot(): { ownPubkeys: string[]; knownEventIds: string[] } {
    const ownPubkeys: string[] = [];
    const knownEventSet = new Set<string>();

    for (const transport of this.transports.values()) {
      ownPubkeys.push(transport.publicKey);
      for (const id of transport.getKnownEventIds()) {
        knownEventSet.add(id);
      }
    }

    const knownList = [...knownEventSet];
    const cappedKnown =
      knownList.length > 1000 ? knownList.slice(knownList.length - 1000) : knownList;
    return { ownPubkeys, knownEventIds: cappedKnown };
  }

  disconnectAll(): void {
    if (this.destroyed) return;
    this.destroyed = true;

    for (const transport of this.transports.values()) {
      transport.disconnect();
    }
    this.transports.clear();

    try {
      this.pool.destroy();
    } catch {
      // Ignora erro ao encerrar pool compartilhado
    }
  }
}
