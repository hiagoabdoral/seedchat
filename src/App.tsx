import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Bell, X } from 'lucide-react';
import { AccessScreen } from './components/AccessScreen';
import { ChatScreen } from './components/ChatScreen';
import { ConversationsScreen } from './components/ConversationsScreen';
import { deriveKeys, keyToBase64, wipeKey } from './crypto/seedCrypto';
import {
  DEFAULT_RELAYS,
  type ChatMessage,
  type RelayStatus,
} from './network/nostrTransport';
import { SeedChatRoomManager } from './network/roomManager';
import {
  getNotificationPermission,
  notifyIncomingMessage,
  requestNotificationPermission,
  subscribeNotificationOpen,
  syncBackgroundWatcher,
  type NotificationPermissionState,
} from './notifications/notificationService';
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
} from './storage/roomStore';

type AppView = 'conversations' | 'new-room' | 'chat';

interface EphemeralRoomMeta {
  roomTag: string;
  roomName: string;
  nickname: string;
  phraseCount: number;
}

interface IncomingToast {
  roomTag: string;
  roomName: string;
  senderName: string;
  text: string;
}

export default function App() {
  const initialRooms = useMemo(() => loadSavedRooms(), []);

  const [savedRooms, setSavedRooms] = useState<SavedRoom[]>(initialRooms);
  const [view, setView] = useState<AppView>(
    initialRooms.length > 0 ? 'conversations' : 'new-room',
  );
  const [accessKey, setAccessKey] = useState(0);
  const [activeRoomTag, setActiveRoomTag] = useState<string | null>(null);
  const [ephemeralRoom, setEphemeralRoom] = useState<EphemeralRoomMeta | null>(null);

  const [isDeriving, setIsDeriving] = useState(false);
  const [derivationProgress, setDerivationProgress] = useState(0);
  const [accessError, setAccessError] = useState<string | null>(null);

  const [messagesByRoom, setMessagesByRoom] = useState<Record<string, ChatMessage[]>>(() => {
    const map: Record<string, ChatMessage[]> = {};
    for (const room of initialRooms) {
      map[room.roomTag] = loadRoomMessages(room.roomTag);
    }
    return map;
  });
  const [relaysByRoom, setRelaysByRoom] = useState<Record<string, RelayStatus[]>>({});

  const [notificationsEnabled, setNotificationsEnabled] = useState<boolean>(() =>
    loadNotificationPreference(),
  );
  const [notificationPermission, setNotificationPermission] =
    useState<NotificationPermissionState>('default');
  const [toast, setToast] = useState<IncomingToast | null>(null);

  const managerRef = useRef<SeedChatRoomManager | null>(null);
  const savedRoomsRef = useRef<SavedRoom[]>(savedRooms);
  const viewRef = useRef<AppView>(view);
  const activeRoomTagRef = useRef<string | null>(activeRoomTag);
  const ephemeralRoomRef = useRef<EphemeralRoomMeta | null>(ephemeralRoom);
  const notificationsEnabledRef = useRef<boolean>(notificationsEnabled);
  const isAppVisibleRef = useRef<boolean>(
    typeof document !== 'undefined'
      ? document.visibilityState === 'visible' && document.hasFocus()
      : true,
  );
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  savedRoomsRef.current = savedRooms;
  viewRef.current = view;
  activeRoomTagRef.current = activeRoomTag;
  ephemeralRoomRef.current = ephemeralRoom;
  notificationsEnabledRef.current = notificationsEnabled;

  const markRoomRead = useCallback((roomTag: string) => {
    const now = Date.now();
    const isSaved = savedRoomsRef.current.some((room) => room.roomTag === roomTag);
    if (!isSaved) return;
    const next = updateSavedRoom(roomTag, { unreadCount: 0, lastReadAt: now });
    setSavedRooms(next);
  }, []);

  const openRoom = useCallback(
    (roomTag: string) => {
      setToast(null);
      setActiveRoomTag(roomTag);
      setView('chat');
      markRoomRead(roomTag);
    },
    [markRoomRead],
  );

  // Inicializa gerenciador multi-sala com pool compartilhado
  useEffect(() => {
    const manager = new SeedChatRoomManager({
      onRoomMessagesChange: (roomTag, messages) => {
        setMessagesByRoom((prev) => ({ ...prev, [roomTag]: messages }));

        const isSaved = savedRoomsRef.current.some((room) => room.roomTag === roomTag);
        if (isSaved) {
          saveRoomMessages(roomTag, messages);
          const last = messages[messages.length - 1];
          if (last) {
            const updated = updateSavedRoom(roomTag, {
              lastMessageText: last.text,
              lastMessageSender: last.senderName,
              lastMessageAt: last.timestamp,
            });
            setSavedRooms(updated);
          }
        }
      },
      onIncomingMessage: (roomTag, message) => {
        const room = savedRoomsRef.current.find((item) => item.roomTag === roomTag);
        const roomName =
          room?.roomName ??
          (ephemeralRoomRef.current?.roomTag === roomTag
            ? ephemeralRoomRef.current.roomName
            : 'SeedChat');

        const isRoomCurrentlyViewed =
          viewRef.current === 'chat' &&
          activeRoomTagRef.current === roomTag &&
          isAppVisibleRef.current;

        if (room) {
          if (isRoomCurrentlyViewed) {
            setSavedRooms(updateSavedRoom(roomTag, { unreadCount: 0, lastReadAt: Date.now() }));
          } else {
            setSavedRooms(
              updateSavedRoom(roomTag, {
                unreadCount: room.unreadCount + 1,
                lastMessageText: message.text,
                lastMessageSender: message.senderName,
                lastMessageAt: message.timestamp,
              }),
            );
          }
        }

        if (!isRoomCurrentlyViewed) {
          if (isAppVisibleRef.current) {
            setToast({
              roomTag,
              roomName,
              senderName: message.senderName,
              text: message.text,
            });
            if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
            toastTimerRef.current = setTimeout(() => setToast(null), 5000);
          }

          void notifyIncomingMessage({
            roomTag,
            roomName,
            senderName: message.senderName,
            text: message.text,
            isAppVisible: isAppVisibleRef.current,
            isRoomActive: viewRef.current === 'chat' && activeRoomTagRef.current === roomTag,
            notificationsEnabled: notificationsEnabledRef.current,
            onSelectRoom: (targetTag) => {
              openRoom(targetTag);
            },
          });
        }
      },
      onRoomRelaysChange: (roomTag, statuses) => {
        setRelaysByRoom((prev) => ({ ...prev, [roomTag]: statuses }));
      },
    });

    managerRef.current = manager;
    manager.syncSavedRooms(savedRoomsRef.current, loadRoomMessages, ephemeralRoomRef.current?.roomTag);

    return () => {
      if (toastTimerRef.current) {
        clearTimeout(toastTimerRef.current);
        toastTimerRef.current = null;
      }
      manager.disconnectAll();
      managerRef.current = null;
    };
  }, [openRoom]);

  // Mantém salas salvas sincronizadas com o gerenciador de conexões
  useEffect(() => {
    managerRef.current?.syncSavedRooms(
      savedRooms,
      loadRoomMessages,
      ephemeralRoom?.roomTag ?? null,
    );
  }, [savedRooms, ephemeralRoom]);

  // Monitora visibilidade e foco do app para saber quando notificar ou marcar lida
  useEffect(() => {
    function updateVisibility(): void {
      const visible = document.visibilityState === 'visible' && document.hasFocus();
      isAppVisibleRef.current = visible;
      if (visible && viewRef.current === 'chat' && activeRoomTagRef.current) {
        markRoomRead(activeRoomTagRef.current);
      }
    }

    document.addEventListener('visibilitychange', updateVisibility);
    window.addEventListener('focus', updateVisibility);
    window.addEventListener('blur', updateVisibility);

    return () => {
      document.removeEventListener('visibilitychange', updateVisibility);
      window.removeEventListener('focus', updateVisibility);
      window.removeEventListener('blur', updateVisibility);
    };
  }, [markRoomRead]);

  // Verifica permissão de notificação e trata clique em notificações
  useEffect(() => {
    void getNotificationPermission().then(setNotificationPermission);
    return subscribeNotificationOpen((roomTag) => {
      const exists =
        savedRoomsRef.current.some((room) => room.roomTag === roomTag) ||
        ephemeralRoomRef.current?.roomTag === roomTag;
      if (exists) {
        openRoom(roomTag);
      }
    });
  }, [openRoom]);

  // Sincroniza watcher em segundo plano (Foreground Service Android + badge/título Web)
  useEffect(() => {
    const totalUnread = savedRooms.reduce((sum, room) => sum + room.unreadCount, 0);
    const snapshot = managerRef.current?.getNativeSyncSnapshot() ?? {
      ownPubkeys: [],
      knownEventIds: [],
    };
    void syncBackgroundWatcher({
      rooms: savedRooms.map((room) => ({
        roomTag: room.roomTag,
        roomName: room.roomName,
        relays: room.relays,
      })),
      ownPubkeys: snapshot.ownPubkeys,
      knownEventIds: snapshot.knownEventIds,
      activeRoomTag: view === 'chat' ? activeRoomTag : null,
      totalUnread,
      notificationsEnabled,
    });
  }, [savedRooms, messagesByRoom, activeRoomTag, view, notificationsEnabled]);

  const handleRequestNotifications = useCallback(async () => {
    const result = await requestNotificationPermission();
    setNotificationPermission(result);
    if (result === 'granted') {
      setNotificationsEnabled(true);
      saveNotificationPreference(true);
    }
  }, []);

  const handleToggleNotifications = useCallback(() => {
    setNotificationsEnabled((prev) => {
      const next = !prev;
      saveNotificationPreference(next);
      return next;
    });
  }, []);

  const handleEnterRoom = useCallback(
    async (params: {
      roomName: string;
      nickname: string;
      phrases: string[];
      saveLocally: boolean;
    }) => {
      setAccessError(null);
      setIsDeriving(true);
      setDerivationProgress(0);

      let derivedKey: Uint8Array | null = null;
      try {
        const derived = await deriveKeys(params.phrases, (progress) => {
          setDerivationProgress(progress);
        });
        derivedKey = derived.encryptionKey;

        const now = Date.now();
        const existingSaved = savedRoomsRef.current.find(
          (item) => item.roomTag === derived.roomTag,
        );
        const relays =
          existingSaved && existingSaved.relays.length > 0
            ? existingSaved.relays
            : [...DEFAULT_RELAYS];
        const cachedMessages = params.saveLocally ? loadRoomMessages(derived.roomTag) : [];

        if (params.saveLocally) {
          const roomRecord: SavedRoom = {
            roomTag: derived.roomTag,
            roomName: params.roomName,
            nickname: params.nickname,
            encryptionKeyBase64: keyToBase64(derivedKey),
            phraseCount: params.phrases.length,
            relays,
            unreadCount: 0,
            lastMessageText: existingSaved?.lastMessageText,
            lastMessageSender: existingSaved?.lastMessageSender,
            lastMessageAt: existingSaved?.lastMessageAt ?? now,
            lastReadAt: now,
            createdAt: existingSaved?.createdAt ?? now,
          };

          const updatedRooms = upsertSavedRoom(roomRecord);
          setSavedRooms(updatedRooms);
          setEphemeralRoom(null);

          if (cachedMessages.length > 0) {
            setMessagesByRoom((prev) => ({ ...prev, [derived.roomTag]: cachedMessages }));
          }

          managerRef.current?.ensureRoomConnected({
            roomTag: derived.roomTag,
            encryptionKey: derivedKey,
            relays,
            initialMessages: cachedMessages,
            lastReadAt: now,
          });

          if (notificationPermission === 'default') {
            void requestNotificationPermission().then((res) => {
              setNotificationPermission(res);
            });
          }
        } else {
          setEphemeralRoom({
            roomTag: derived.roomTag,
            roomName: params.roomName,
            nickname: params.nickname,
            phraseCount: params.phrases.length,
          });

          managerRef.current?.ensureRoomConnected({
            roomTag: derived.roomTag,
            encryptionKey: derivedKey,
            relays: [...DEFAULT_RELAYS],
            initialMessages: [],
            lastReadAt: now,
          });
        }

        setActiveRoomTag(derived.roomTag);
        setView('chat');
      } catch (error) {
        setAccessError(
          error instanceof Error
            ? error.message
            : 'Não foi possível derivar as chaves de criptografia.',
        );
      } finally {
        params.phrases.fill('');
        wipeKey(derivedKey);
        setIsDeriving(false);
        setDerivationProgress(0);
      }
    },
    [notificationPermission],
  );

  const handleSendMessage = useCallback(async (text: string) => {
    const tag = activeRoomTagRef.current;
    if (!tag) throw new Error('Nenhuma conversa aberta.');

    const saved = savedRoomsRef.current.find((room) => room.roomTag === tag);
    const sender = saved?.nickname ?? ephemeralRoomRef.current?.nickname ?? 'Eu';
    await managerRef.current?.sendMessage(tag, text, sender);
  }, []);

  const handleAddRelay = useCallback((url: string) => {
    const tag = activeRoomTagRef.current;
    if (!tag || !managerRef.current) return;
    const nextRelays = managerRef.current.addRelay(tag, url);
    if (savedRoomsRef.current.some((room) => room.roomTag === tag)) {
      setSavedRooms(updateSavedRoom(tag, { relays: nextRelays }));
    }
  }, []);

  const handleRemoveRelay = useCallback((url: string) => {
    const tag = activeRoomTagRef.current;
    if (!tag || !managerRef.current) return;
    const nextRelays = managerRef.current.removeRelay(tag, url);
    if (savedRoomsRef.current.some((room) => room.roomTag === tag)) {
      setSavedRooms(updateSavedRoom(tag, { relays: nextRelays }));
    }
  }, []);

  const handleRestoreDefaultRelays = useCallback(() => {
    const tag = activeRoomTagRef.current;
    if (!tag || !managerRef.current) return;
    const nextRelays = managerRef.current.restoreDefaultRelays(tag);
    if (savedRoomsRef.current.some((room) => room.roomTag === tag)) {
      setSavedRooms(updateSavedRoom(tag, { relays: nextRelays }));
    }
  }, []);

  const handleBackToConversations = useCallback(() => {
    setActiveRoomTag(null);
    setView('conversations');
  }, []);

  const handleDeleteRoom = useCallback((roomTag: string) => {
    managerRef.current?.disconnectRoom(roomTag);
    const next = deleteSavedRoom(roomTag);
    setSavedRooms(next);
    setMessagesByRoom((prev) => {
      const copy = { ...prev };
      delete copy[roomTag];
      return copy;
    });
    setRelaysByRoom((prev) => {
      const copy = { ...prev };
      delete copy[roomTag];
      return copy;
    });

    if (activeRoomTagRef.current === roomTag) {
      setActiveRoomTag(null);
      setView(next.length > 0 ? 'conversations' : 'new-room');
    }
  }, []);

  const handleLogoutEphemeral = useCallback(() => {
    const tag = ephemeralRoomRef.current?.roomTag ?? activeRoomTagRef.current;
    if (tag) {
      managerRef.current?.disconnectRoom(tag);
      setMessagesByRoom((prev) => {
        const copy = { ...prev };
        delete copy[tag];
        return copy;
      });
      setRelaysByRoom((prev) => {
        const copy = { ...prev };
        delete copy[tag];
        return copy;
      });
    }
    setEphemeralRoom(null);
    setActiveRoomTag(null);
    setAccessError(null);
    setAccessKey((prev) => prev + 1);
    setView(savedRoomsRef.current.length > 0 ? 'conversations' : 'new-room');
  }, []);

  const handleClearAll = useCallback(() => {
    clearAllSavedData();
    for (const room of savedRoomsRef.current) {
      managerRef.current?.disconnectRoom(room.roomTag);
    }
    setSavedRooms([]);
    setMessagesByRoom({});
    setRelaysByRoom({});
    setActiveRoomTag(null);
    setEphemeralRoom(null);
    setAccessKey((prev) => prev + 1);
    setView('new-room');
  }, []);

  const activeSavedRoom = activeRoomTag
    ? savedRooms.find((room) => room.roomTag === activeRoomTag) ?? null
    : null;
  const activeMeta = activeSavedRoom
    ? {
        roomTag: activeSavedRoom.roomTag,
        roomName: activeSavedRoom.roomName,
        nickname: activeSavedRoom.nickname,
        phraseCount: activeSavedRoom.phraseCount,
        isSaved: true,
      }
    : ephemeralRoom && ephemeralRoom.roomTag === activeRoomTag
      ? { ...ephemeralRoom, isSaved: false }
      : null;

  return (
    <>
      {toast && (
        <div
          className="safe-top fixed top-3 right-3 left-3 z-50 mx-auto max-w-md animate-modal-in sm:left-auto"
          role="status"
        >
          <div className="flex items-start gap-2.5 rounded-2xl border border-accent/30 bg-surface p-3.5 shadow-2xl shadow-black/60">
            <Bell className="mt-0.5 h-4 w-4 shrink-0 text-accent" />
            <button
              type="button"
              onClick={() => openRoom(toast.roomTag)}
              className="min-w-0 flex-1 text-left"
            >
              <p className="truncate text-xs font-semibold text-text-primary">{toast.roomName}</p>
              <p className="truncate text-xs text-text-secondary">
                {toast.senderName}: {toast.text}
              </p>
            </button>
            <button
              type="button"
              onClick={() => setToast(null)}
              aria-label="Fechar alerta"
              className="rounded-lg p-1 text-text-muted hover:bg-surface-elevated hover:text-text-primary"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      )}

      {view === 'chat' && activeMeta ? (
        <ChatScreen
          roomName={activeMeta.roomName}
          nickname={activeMeta.nickname}
          isSaved={activeMeta.isSaved}
          messages={messagesByRoom[activeMeta.roomTag] ?? []}
          relays={relaysByRoom[activeMeta.roomTag] ?? []}
          onSendMessage={handleSendMessage}
          onAddRelay={handleAddRelay}
          onRemoveRelay={handleRemoveRelay}
          onRestoreDefaultRelays={handleRestoreDefaultRelays}
          onBackToConversations={handleBackToConversations}
          onDeleteRoom={() => handleDeleteRoom(activeMeta.roomTag)}
          onLogoutEphemeral={handleLogoutEphemeral}
        />
      ) : view === 'conversations' ? (
        <ConversationsScreen
          rooms={savedRooms}
          notificationsEnabled={notificationsEnabled}
          notificationPermission={notificationPermission}
          onOpenRoom={openRoom}
          onNewConversation={() => {
            setAccessError(null);
            setAccessKey((prev) => prev + 1);
            setView('new-room');
          }}
          onDeleteRoom={handleDeleteRoom}
          onClearAll={handleClearAll}
          onToggleNotifications={handleToggleNotifications}
          onRequestNotificationPermission={() => void handleRequestNotifications()}
        />
      ) : (
        <AccessScreen
          key={accessKey}
          initialNickname="Eu"
          hasSavedRooms={savedRooms.length > 0}
          isDeriving={isDeriving}
          derivationProgress={derivationProgress}
          error={accessError}
          onBack={savedRooms.length > 0 ? () => setView('conversations') : undefined}
          onEnterRoom={handleEnterRoom}
        />
      )}
    </>
  );
}
