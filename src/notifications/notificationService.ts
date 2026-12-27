import { Capacitor, registerPlugin, type PluginListenerHandle } from '@capacitor/core';

export type NotificationPermissionState = 'granted' | 'denied' | 'default' | 'unsupported';

interface SeedChatNativePlugin {
  checkNotificationPermission(): Promise<{ status: 'granted' | 'denied' | 'default' }>;
  requestNotificationPermission(): Promise<{ status: 'granted' | 'denied' | 'default' }>;
  syncWatchedRooms(options: {
    rooms: Array<{ roomTag: string; roomName: string }>;
    relays: string[];
    ownPubkeys: string[];
    knownEventIds: string[];
    activeRoomTag: string | null;
  }): Promise<void>;
  showMessageNotification(options: {
    roomTag: string;
    title: string;
    body: string;
  }): Promise<void>;
  consumePendingRoomTag(): Promise<{ roomTag: string | null }>;
  addListener(
    eventName: 'notificationTapped',
    listenerFunc: (event: { roomTag: string }) => void,
  ): Promise<PluginListenerHandle>;
}

const SeedChatNative = registerPlugin<SeedChatNativePlugin>('SeedChatNative');

export function isNativeAndroid(): boolean {
  return Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android';
}

export async function getNotificationPermission(): Promise<NotificationPermissionState> {
  if (isNativeAndroid()) {
    try {
      const res = await SeedChatNative.checkNotificationPermission();
      return res.status;
    } catch {
      return 'default';
    }
  }

  if (typeof window === 'undefined' || !('Notification' in window)) {
    return 'unsupported';
  }
  return Notification.permission;
}

export async function requestNotificationPermission(): Promise<NotificationPermissionState> {
  if (isNativeAndroid()) {
    try {
      const res = await SeedChatNative.requestNotificationPermission();
      return res.status;
    } catch {
      return 'denied';
    }
  }

  if (typeof window === 'undefined' || !('Notification' in window)) {
    return 'unsupported';
  }
  try {
    return await Notification.requestPermission();
  } catch {
    return Notification.permission;
  }
}

export function playNotificationSound(): void {
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;

    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(660, ctx.currentTime);
    osc.frequency.exponentialRampToValueAtTime(880, ctx.currentTime + 0.08);
    gain.gain.setValueAtTime(0.06, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.22);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.24);
    osc.onended = () => {
      void ctx.close().catch(() => {});
    };
  } catch {
    // Autoplay bloqueado ou AudioContext indisponível
  }
}

export interface NotifyIncomingOptions {
  roomTag: string;
  roomName: string;
  senderName: string;
  text: string;
  isAppVisible: boolean;
  isRoomActive: boolean;
  notificationsEnabled: boolean;
  onSelectRoom?: (roomTag: string) => void;
}

export async function notifyIncomingMessage(options: NotifyIncomingOptions): Promise<void> {
  if (!options.notificationsEnabled) return;
  if (options.isAppVisible && options.isRoomActive) return;

  const previewText =
    options.text.length > 120 ? `${options.text.slice(0, 117)}...` : options.text;
  const body = `${options.senderName}: ${previewText}`;

  if (options.isAppVisible && !options.isRoomActive) {
    playNotificationSound();
  }

  if (isNativeAndroid()) {
    try {
      await SeedChatNative.showMessageNotification({
        roomTag: options.roomTag,
        title: options.roomName,
        body,
      });
    } catch {
      // Ignora falha nativa transitória
    }
    return;
  }

  if (typeof window === 'undefined' || !('Notification' in window)) return;
  if (Notification.permission !== 'granted') return;

  const tag = `seedchat-${options.roomTag}`;
  try {
    if ('serviceWorker' in navigator && navigator.serviceWorker.controller) {
      const reg = await navigator.serviceWorker.getRegistration();
      if (reg?.showNotification) {
        await reg.showNotification(options.roomName, {
          body,
          icon: './icon.svg',
          badge: './icon.svg',
          tag,
          data: { roomTag: options.roomTag },
        });
        return;
      }
    }
  } catch {
    // Fallback para Notification direta
  }

  try {
    const notification = new Notification(options.roomName, {
      body,
      icon: './icon.svg',
      tag,
    });
    notification.onclick = () => {
      try {
        window.focus();
      } catch {
        // Ignora bloqueio de foco
      }
      options.onSelectRoom?.(options.roomTag);
      notification.close();
    };
  } catch {
    // Ignora caso o navegador impeça Notification construtor
  }
}

export interface BackgroundSyncOptions {
  rooms: Array<{ roomTag: string; roomName: string; relays: string[] }>;
  ownPubkeys: string[];
  knownEventIds: string[];
  activeRoomTag: string | null;
  totalUnread: number;
  notificationsEnabled: boolean;
}

export async function syncBackgroundWatcher(options: BackgroundSyncOptions): Promise<void> {
  if (typeof document !== 'undefined') {
    document.title =
      options.totalUnread > 0 ? `(${options.totalUnread}) SeedChat` : 'SeedChat';
  }

  const navWithBadge = navigator as Navigator & {
    setAppBadge?: (count?: number) => Promise<void>;
    clearAppBadge?: () => Promise<void>;
  };
  try {
    if (options.totalUnread > 0) {
      void navWithBadge.setAppBadge?.(options.totalUnread);
    } else {
      void navWithBadge.clearAppBadge?.();
    }
  } catch {
    // Badge API opcional
  }

  if (!isNativeAndroid()) return;

  const uniqueRelays = new Set<string>();
  for (const room of options.rooms) {
    for (const relay of room.relays) {
      uniqueRelays.add(relay);
    }
  }

  try {
    await SeedChatNative.syncWatchedRooms({
      rooms: options.notificationsEnabled
        ? options.rooms.map((r) => ({ roomTag: r.roomTag, roomName: r.roomName }))
        : [],
      relays: [...uniqueRelays],
      ownPubkeys: options.ownPubkeys,
      knownEventIds: options.knownEventIds,
      activeRoomTag: options.activeRoomTag,
    });
  } catch {
    // Ignora se plugin ainda não estiver inicializado
  }
}

export function subscribeNotificationOpen(
  onOpenRoom: (roomTag: string) => void,
): () => void {
  const cleanups: Array<() => void> = [];

  if (isNativeAndroid()) {
    let active = true;
    void SeedChatNative.consumePendingRoomTag()
      .then((res) => {
        if (active && res.roomTag) {
          onOpenRoom(res.roomTag);
        }
      })
      .catch(() => {});

    void SeedChatNative.addListener('notificationTapped', (event) => {
      if (active && event.roomTag) {
        onOpenRoom(event.roomTag);
      }
    })
      .then((handle) => {
        if (active) {
          cleanups.push(() => {
            void handle.remove();
          });
        } else {
          void handle.remove();
        }
      })
      .catch(() => {});

    cleanups.push(() => {
      active = false;
    });
  }

  if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
    const handler = (event: MessageEvent) => {
      const data = event.data as { type?: string; roomTag?: string } | undefined;
      if (data?.type === 'OPEN_ROOM' && typeof data.roomTag === 'string') {
        onOpenRoom(data.roomTag);
      }
    };
    navigator.serviceWorker.addEventListener('message', handler);
    cleanups.push(() => {
      navigator.serviceWorker.removeEventListener('message', handler);
    });
  }

  return () => {
    for (const cleanup of cleanups) {
      cleanup();
    }
  };
}
