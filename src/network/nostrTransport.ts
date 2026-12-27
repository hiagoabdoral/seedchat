import { SimplePool, type SubCloser } from 'nostr-tools/pool';
import {
  finalizeEvent,
  generateSecretKey,
  getPublicKey,
  type Event,
} from 'nostr-tools/pure';
import { normalizeURL } from 'nostr-tools/utils';
import { decryptMessage, encryptMessage, wipeKey } from '../crypto/seedCrypto';

export const DEFAULT_RELAYS: readonly string[] = [
  'wss://relay.damus.io',
  'wss://nos.lol',
  'wss://relay.primal.net',
  'wss://offchain.pub',
];

const HISTORY_LIMIT = 100;
const CONNECT_TIMEOUT_MS = 7000;
const PUBLISH_TIMEOUT_MS = 8000;
const STATUS_POLL_INTERVAL_MS = 2000;

export type RelayConnectionState = 'connecting' | 'connected' | 'disconnected';

export interface RelayStatus {
  url: string;
  status: RelayConnectionState;
  lastError?: string;
}

export type MessageDeliveryStatus = 'sending' | 'sent' | 'failed';

export interface EncryptedPayloadData {
  id: string;
  senderName: string;
  text: string;
  timestamp: number;
}

export interface ChatMessage extends EncryptedPayloadData {
  eventId: string;
  senderPubkey: string;
  isOwn: boolean;
  deliveryStatus?: MessageDeliveryStatus;
  acceptedRelays?: number;
  totalRelays?: number;
}

export interface PublishResult {
  messageId: string;
  eventId: string;
  acceptedRelays: string[];
  rejectedRelays: { url: string; reason: string }[];
  totalRelays: number;
}

export interface SeedChatTransportOptions {
  encryptionKey: Uint8Array;
  roomTag: string;
  relays?: readonly string[];
  sharedPool?: SimplePool;
  initialMessages?: ChatMessage[];
  lastReadAt?: number;
  onMessagesChange: (messages: ChatMessage[]) => void;
  onNewIncomingMessage?: (message: ChatMessage) => void;
  onRelayStatusChange: (statuses: RelayStatus[]) => void;
}

/**
 * Valida e normaliza uma URL de relay Nostr (wss:// ou ws://) usando o mesmo
 * formato canônico adotado pelo SimplePool.
 */
export function normalizeRelayUrl(input: string): string {
  const trimmed = input.trim();
  if (!trimmed) {
    throw new Error('Informe a URL do relay (ex.: wss://nos.lol).');
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error('URL inválida. Use o formato wss://exemplo.com.');
  }

  if (parsed.protocol !== 'wss:' && parsed.protocol !== 'ws:') {
    throw new Error('O relay deve usar protocolo wss:// ou ws://.');
  }

  if (!parsed.hostname) {
    throw new Error('A URL do relay precisa conter um endereço válido.');
  }

  try {
    return normalizeURL(parsed.toString());
  } catch {
    throw new Error('Não foi possível normalizar a URL do relay.');
  }
}

function isValidPayloadData(data: unknown): data is EncryptedPayloadData {
  if (typeof data !== 'object' || data === null) {
    return false;
  }
  const candidate = data as Record<string, unknown>;
  return (
    typeof candidate.id === 'string' &&
    candidate.id.length > 0 &&
    typeof candidate.senderName === 'string' &&
    typeof candidate.text === 'string' &&
    typeof candidate.timestamp === 'number' &&
    Number.isFinite(candidate.timestamp)
  );
}

function formatErrorReason(reason: unknown): string {
  if (reason instanceof Error && reason.message) {
    return reason.message;
  }
  if (typeof reason === 'string' && reason.length > 0) {
    return reason;
  }
  return 'Falha na conexão ou envio';
}

function sortMessages(messages: ChatMessage[]): ChatMessage[] {
  return [...messages].sort((a, b) => {
    if (a.timestamp !== b.timestamp) {
      return a.timestamp - b.timestamp;
    }
    return a.eventId.localeCompare(b.eventId);
  });
}

function dedupeRelayUrls(relays: readonly string[]): string[] {
  const unique = new Set<string>();
  for (const relay of relays) {
    unique.add(normalizeRelayUrl(relay));
  }
  return [...unique];
}

export class SeedChatTransport {
  private readonly encryptionKey: Uint8Array;
  private readonly roomTag: string;
  private readonly secretKey: Uint8Array;
  readonly publicKey: string;

  private readonly onMessagesChange: (messages: ChatMessage[]) => void;
  private readonly onNewIncomingMessage?: (message: ChatMessage) => void;
  private readonly onRelayStatusChange: (statuses: RelayStatus[]) => void;

  private readonly ownsPool: boolean;
  private readonly lastReadAt: number;
  private pool: SimplePool;
  private relays: string[];
  private statusMap: Map<string, RelayStatus>;
  private seenEventIds: Set<string>;
  private messages: ChatMessage[];
  private subCloser: SubCloser | null = null;
  private statusInterval: ReturnType<typeof setInterval> | null = null;
  private disconnected = false;
  private connectedOnce = false;
  private hasEosed = false;

  constructor(options: SeedChatTransportOptions) {
    this.encryptionKey = new Uint8Array(options.encryptionKey);
    this.roomTag = options.roomTag;
    this.onMessagesChange = options.onMessagesChange;
    this.onNewIncomingMessage = options.onNewIncomingMessage;
    this.onRelayStatusChange = options.onRelayStatusChange;
    this.lastReadAt = options.lastReadAt ?? 0;

    // Par de chaves Nostr efêmero mantido exclusivamente na memória RAM
    this.secretKey = generateSecretKey();
    this.publicKey = getPublicKey(this.secretKey);

    this.relays = dedupeRelayUrls(options.relays ?? DEFAULT_RELAYS);
    this.statusMap = new Map<string, RelayStatus>();
    this.seenEventIds = new Set<string>();
    this.messages = options.initialMessages ? sortMessages(options.initialMessages) : [];

    for (const msg of this.messages) {
      this.seenEventIds.add(msg.eventId);
    }

    for (const url of this.relays) {
      this.statusMap.set(url, { url, status: 'disconnected' });
    }

    if (options.sharedPool) {
      this.pool = options.sharedPool;
      this.ownsPool = false;
    } else {
      this.pool = new SimplePool({
        enablePing: true,
        enableReconnect: true,
      });
      this.ownsPool = true;

      this.pool.onRelayConnectionSuccess = (rawUrl: string) => {
        if (this.disconnected) return;
        const url = this.safeNormalize(rawUrl);
        if (!url || !this.statusMap.has(url)) return;
        this.updateRelayStatus(url, 'connected');
      };

      this.pool.onRelayConnectionFailure = (rawUrl: string) => {
        if (this.disconnected) return;
        const url = this.safeNormalize(rawUrl);
        if (!url || !this.statusMap.has(url)) return;
        this.updateRelayStatus(url, 'disconnected', 'Conexão recusada ou indisponível');
      };
    }
  }

  private safeNormalize(rawUrl: string): string | null {
    try {
      return normalizeRelayUrl(rawUrl);
    } catch {
      return null;
    }
  }

  private emitRelayStatuses(): void {
    this.onRelayStatusChange(this.getRelayStatuses());
  }

  private updateRelayStatus(
    url: string,
    status: RelayConnectionState,
    lastError?: string,
  ): void {
    const current = this.statusMap.get(url);
    const next: RelayStatus = lastError ? { url, status, lastError } : { url, status };
    if (
      current &&
      current.status === next.status &&
      current.lastError === next.lastError
    ) {
      return;
    }
    this.statusMap.set(url, next);
    this.emitRelayStatuses();
  }

  private probeRelay(url: string): void {
    if (this.disconnected) return;
    this.updateRelayStatus(url, 'connecting');
    void this.pool
      .ensureRelay(url, { connectionTimeout: CONNECT_TIMEOUT_MS })
      .then(() => {
        if (this.disconnected || !this.statusMap.has(url)) return;
        this.updateRelayStatus(url, 'connected');
      })
      .catch((error: unknown) => {
        if (this.disconnected || !this.statusMap.has(url)) return;
        this.updateRelayStatus(url, 'disconnected', formatErrorReason(error));
      });
  }

  private syncConnectionStatuses(): void {
    if (this.disconnected) return;
    const poolStatus = this.pool.listConnectionStatus();
    let changed = false;

    for (const url of this.relays) {
      const isConnected = poolStatus.get(url);
      if (isConnected === undefined) continue;

      const current = this.statusMap.get(url);
      if (!current) continue;

      if (isConnected && current.status !== 'connected') {
        this.statusMap.set(url, { url, status: 'connected' });
        changed = true;
      } else if (!isConnected && current.status === 'connected') {
        this.statusMap.set(url, {
          url,
          status: 'disconnected',
          lastError: 'Conexão perdida',
        });
        changed = true;
      }
    }

    if (changed) {
      this.emitRelayStatuses();
    }
  }

  private resubscribe(): void {
    if (this.disconnected) return;

    if (this.subCloser) {
      try {
        this.subCloser.close();
      } catch {
        // Ignora erro ao encerrar assinatura anterior
      }
      this.subCloser = null;
    }

    if (this.relays.length === 0) {
      return;
    }

    this.hasEosed = false;
    this.subCloser = this.pool.subscribeMany(
      this.relays,
      {
        kinds: [1],
        '#t': [this.roomTag],
        limit: HISTORY_LIMIT,
      },
      {
        onevent: (event: Event) => {
          this.handleIncomingEvent(event);
        },
        oneose: () => {
          this.hasEosed = true;
        },
      },
    );
  }

  private handleIncomingEvent(event: Event): void {
    if (this.disconnected) return;
    if (!event || typeof event.id !== 'string' || event.kind !== 1) return;
    if (typeof event.content !== 'string') return;

    if (this.seenEventIds.has(event.id)) {
      return;
    }
    this.seenEventIds.add(event.id);

    let plaintext: string;
    try {
      plaintext = decryptMessage(event.content, this.encryptionKey);
    } catch {
      // Ignora silenciosamente eventos que não descriptografarem com a chave da sala
      return;
    }

    let parsed: unknown;
    try {
      parsed = JSON.parse(plaintext);
    } catch {
      return;
    }

    if (!isValidPayloadData(parsed)) {
      return;
    }

    const existingIndex = this.messages.findIndex((msg) => msg.id === parsed.id);
    if (existingIndex >= 0) {
      const existing = this.messages[existingIndex];
      const merged: ChatMessage = {
        ...existing,
        eventId: event.id,
        senderPubkey: event.pubkey,
        isOwn: existing.isOwn || event.pubkey === this.publicKey,
      };
      this.messages = [
        ...this.messages.slice(0, existingIndex),
        merged,
        ...this.messages.slice(existingIndex + 1),
      ];
      this.onMessagesChange(sortMessages(this.messages));
      return;
    }

    const incoming: ChatMessage = {
      id: parsed.id,
      senderName: parsed.senderName,
      text: parsed.text,
      timestamp: parsed.timestamp,
      eventId: event.id,
      senderPubkey: event.pubkey,
      isOwn: event.pubkey === this.publicKey,
    };

    this.messages = sortMessages([...this.messages, incoming]);
    this.onMessagesChange([...this.messages]);

    if (
      !incoming.isOwn &&
      this.onNewIncomingMessage &&
      (this.hasEosed || incoming.timestamp > this.lastReadAt)
    ) {
      this.onNewIncomingMessage(incoming);
    }
  }

  connect(): void {
    if (this.disconnected || this.connectedOnce) {
      return;
    }
    this.connectedOnce = true;

    const poolStatus = this.pool.listConnectionStatus();
    for (const url of this.relays) {
      this.statusMap.set(url, {
        url,
        status: poolStatus.get(url) ? 'connected' : 'connecting',
      });
    }
    this.emitRelayStatuses();

    for (const url of this.relays) {
      if (!poolStatus.get(url)) {
        this.probeRelay(url);
      }
    }

    this.resubscribe();

    this.statusInterval = setInterval(() => {
      this.syncConnectionStatuses();
    }, STATUS_POLL_INTERVAL_MS);
  }

  async sendMessage(text: string, senderName: string): Promise<PublishResult> {
    if (this.disconnected) {
      throw new Error('A sessão foi encerrada.');
    }

    const trimmedText = text.trim();
    if (!trimmedText) {
      throw new Error('A mensagem não pode estar vazia.');
    }

    if (this.relays.length === 0) {
      throw new Error('Adicione pelo menos um relay para enviar mensagens.');
    }

    const targetRelays = [...this.relays];
    const cleanSender = senderName.trim() || 'Anônimo';
    const payload: EncryptedPayloadData = {
      id: crypto.randomUUID(),
      senderName: cleanSender,
      text: trimmedText,
      timestamp: Date.now(),
    };

    const payloadBase64 = encryptMessage(JSON.stringify(payload), this.encryptionKey);
    const event = finalizeEvent(
      {
        kind: 1,
        created_at: Math.floor(payload.timestamp / 1000),
        tags: [['t', this.roomTag]],
        content: payloadBase64,
      },
      this.secretKey,
    );

    // Registra antes de publicar para evitar eco duplicado quando o relay reenvia o evento
    this.seenEventIds.add(event.id);

    const optimisticMessage: ChatMessage = {
      ...payload,
      eventId: event.id,
      senderPubkey: this.publicKey,
      isOwn: true,
      deliveryStatus: 'sending',
      acceptedRelays: 0,
      totalRelays: targetRelays.length,
    };

    this.messages = sortMessages([...this.messages, optimisticMessage]);
    this.onMessagesChange([...this.messages]);

    const publishPromises = this.pool.publish(targetRelays, event, {
      maxWait: PUBLISH_TIMEOUT_MS,
    });
    const settled = await Promise.allSettled(publishPromises);

    const acceptedRelays: string[] = [];
    const rejectedRelays: { url: string; reason: string }[] = [];

    settled.forEach((result, index) => {
      const url = targetRelays[index];
      if (result.status === 'fulfilled') {
        acceptedRelays.push(url);
        if (!this.disconnected && this.statusMap.has(url)) {
          this.updateRelayStatus(url, 'connected');
        }
      } else {
        rejectedRelays.push({ url, reason: formatErrorReason(result.reason) });
      }
    });

    if (!this.disconnected) {
      this.messages = this.messages.map((msg) =>
        msg.id === payload.id
          ? {
              ...msg,
              deliveryStatus: acceptedRelays.length > 0 ? 'sent' : 'failed',
              acceptedRelays: acceptedRelays.length,
              totalRelays: targetRelays.length,
            }
          : msg,
      );
      this.onMessagesChange([...this.messages]);
    }

    return {
      messageId: payload.id,
      eventId: event.id,
      acceptedRelays,
      rejectedRelays,
      totalRelays: targetRelays.length,
    };
  }

  addRelay(rawUrl: string): string {
    if (this.disconnected) {
      throw new Error('A sessão foi encerrada.');
    }

    const url = normalizeRelayUrl(rawUrl);
    if (this.relays.includes(url)) {
      throw new Error('Este relay já está na lista.');
    }

    this.relays = [...this.relays, url];
    this.statusMap.set(url, { url, status: 'connecting' });
    this.emitRelayStatuses();

    if (this.connectedOnce) {
      this.probeRelay(url);
      this.resubscribe();
    }

    return url;
  }

  removeRelay(rawUrl: string): void {
    if (this.disconnected) return;

    const url = this.safeNormalize(rawUrl) ?? rawUrl;
    if (!this.relays.includes(url)) return;

    this.relays = this.relays.filter((relay) => relay !== url);
    this.statusMap.delete(url);
    this.emitRelayStatuses();

    if (this.ownsPool) {
      try {
        this.pool.close([url]);
      } catch {
        // Ignora falha ao fechar relay específico
      }
    }

    if (this.connectedOnce) {
      this.resubscribe();
    }
  }

  getRelays(): string[] {
    return [...this.relays];
  }

  getMessages(): ChatMessage[] {
    return [...this.messages];
  }

  getKnownEventIds(): string[] {
    return [...this.seenEventIds];
  }

  getRelayStatuses(): RelayStatus[] {
    return this.relays.map((url) => this.statusMap.get(url) ?? { url, status: 'disconnected' });
  }

  getOnlineRelayCount(): { online: number; total: number } {
    const statuses = this.getRelayStatuses();
    const online = statuses.filter((item) => item.status === 'connected').length;
    return { online, total: statuses.length };
  }

  disconnect(): void {
    if (this.disconnected) return;
    this.disconnected = true;

    if (this.statusInterval) {
      clearInterval(this.statusInterval);
      this.statusInterval = null;
    }

    if (this.subCloser) {
      try {
        this.subCloser.close();
      } catch {
        // Ignora erro ao fechar assinatura
      }
      this.subCloser = null;
    }

    if (this.ownsPool) {
      try {
        this.pool.destroy();
      } catch {
        // Ignora erro ao encerrar pool
      }
    }

    wipeKey(this.secretKey);
    wipeKey(this.encryptionKey);
    this.messages = [];
    this.seenEventIds.clear();
    this.statusMap.clear();
  }
}
