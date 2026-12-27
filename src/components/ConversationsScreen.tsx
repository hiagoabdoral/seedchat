import { useState } from 'react';
import {
  Bell,
  BellOff,
  Lock,
  MessageSquarePlus,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import type { NotificationPermissionState } from '../notifications/notificationService';
import type { SavedRoom } from '../storage/roomStore';

interface ConversationsScreenProps {
  rooms: SavedRoom[];
  notificationsEnabled: boolean;
  notificationPermission: NotificationPermissionState;
  onOpenRoom: (roomTag: string) => void;
  onNewConversation: () => void;
  onDeleteRoom: (roomTag: string) => void;
  onClearAll: () => void;
  onToggleNotifications: () => void;
  onRequestNotificationPermission: () => void;
}

const timeFormatter = new Intl.DateTimeFormat('pt-BR', {
  hour: '2-digit',
  minute: '2-digit',
});

const dateFormatter = new Intl.DateTimeFormat('pt-BR', {
  day: '2-digit',
  month: '2-digit',
});

function formatRoomTimestamp(timestamp: number): string {
  if (!timestamp) return '';
  const now = new Date();
  const date = new Date(timestamp);
  const sameDay =
    now.getFullYear() === date.getFullYear() &&
    now.getMonth() === date.getMonth() &&
    now.getDate() === date.getDate();
  return sameDay ? timeFormatter.format(date) : dateFormatter.format(date);
}

export function ConversationsScreen({
  rooms,
  notificationsEnabled,
  notificationPermission,
  onOpenRoom,
  onNewConversation,
  onDeleteRoom,
  onClearAll,
  onToggleNotifications,
  onRequestNotificationPermission,
}: ConversationsScreenProps) {
  const [confirmDeleteTag, setConfirmDeleteTag] = useState<string | null>(null);
  const [confirmClearAll, setConfirmClearAll] = useState(false);

  const alertsActive = notificationsEnabled && notificationPermission === 'granted';

  return (
    <main className="safe-top safe-bottom min-h-dvh bg-canvas px-4 py-6 sm:px-6 sm:py-10">
      <div className="mx-auto flex w-full max-w-3xl flex-col gap-5">
        <header className="flex items-center justify-between gap-3">
          <div className="flex min-w-0 items-center gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-surface-elevated ring-1 ring-border-subtle">
              <img src="./icon.svg" alt="SeedChat" className="h-8 w-8 rounded-lg" />
            </div>
            <div className="min-w-0">
              <h1 className="truncate text-xl font-semibold tracking-tight text-text-primary sm:text-2xl">
                SeedChat
              </h1>
              <p className="truncate text-xs text-text-secondary">
                Conversas salvas neste dispositivo
              </p>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-2">
            <button
              id="header-notifications-btn"
              type="button"
              onClick={
                notificationPermission === 'default'
                  ? onRequestNotificationPermission
                  : onToggleNotifications
              }
              title={alertsActive ? 'Notificações ativas' : 'Ativar ou alternar notificações'}
              aria-label={alertsActive ? 'Desativar notificações' : 'Ativar notificações'}
              className={`inline-flex h-10 w-10 items-center justify-center rounded-xl border transition-colors ${
                alertsActive
                  ? 'border-accent/30 bg-accent-subtle text-accent hover:bg-accent/20'
                  : 'border-border-subtle bg-surface-elevated text-text-secondary hover:border-border-strong hover:text-text-primary'
              }`}
            >
              {alertsActive ? <Bell className="h-4 w-4" /> : <BellOff className="h-4 w-4" />}
            </button>

            <button
              id="new-conversation-btn"
              type="button"
              onClick={onNewConversation}
              className="inline-flex h-10 items-center gap-1.5 rounded-xl bg-accent px-3.5 text-xs font-semibold text-canvas transition-colors hover:bg-accent-hover sm:text-sm"
            >
              <MessageSquarePlus className="h-4 w-4" />
              <span>+ Nova</span>
            </button>
          </div>
        </header>

        {notificationPermission === 'default' && (
          <section className="flex flex-col gap-3 rounded-2xl border border-border-subtle bg-surface p-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-start gap-2.5">
              <Bell className="mt-0.5 h-4 w-4 shrink-0 text-accent" />
              <div className="space-y-0.5">
                <p className="text-sm font-medium text-text-primary">
                  Receba alertas quando chegarem mensagens
                </p>
                <p className="text-xs leading-relaxed text-text-secondary">
                  Ative as notificações para ser avisado assim que alguém enviar mensagem.
                </p>
              </div>
            </div>
            <button
              id="enable-notifications-btn"
              type="button"
              onClick={onRequestNotificationPermission}
              className="shrink-0 rounded-xl bg-accent-subtle px-3.5 py-2 text-xs font-semibold text-accent transition-colors hover:bg-accent/20"
            >
              Ativar notificações
            </button>
          </section>
        )}

        {notificationPermission === 'denied' && (
          <div className="flex items-center gap-2 rounded-xl border border-border-subtle bg-surface px-4 py-3 text-xs text-text-secondary">
            <BellOff className="h-4 w-4 shrink-0 text-warning" />
            <span>
              Notificações bloqueadas nas permissões do aparelho/navegador. Você pode reativar
              nas configurações.
            </span>
          </div>
        )}

        <section
          className="overflow-hidden rounded-2xl border border-border-subtle bg-surface"
          aria-label="Lista de conversas salvas"
        >
          {rooms.length === 0 ? (
            <div className="flex flex-col items-center gap-3 px-6 py-12 text-center">
              <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-surface-elevated ring-1 ring-border-subtle">
                <Lock className="h-5 w-5 text-accent" />
              </div>
              <p className="text-sm font-medium text-text-primary">Nenhuma conversa salva ainda</p>
              <p className="max-w-sm text-xs leading-relaxed text-text-secondary">
                Toque em "+ Nova" para combinar 12 palavras secretas e iniciar uma conversa
                criptografada.
              </p>
            </div>
          ) : (
            <ul className="divide-y divide-border-subtle">
              {rooms.map((room) => {
                const isConfirming = confirmDeleteTag === room.roomTag;
                const preview = room.lastMessageText
                  ? room.lastMessageSender
                    ? `${room.lastMessageSender}: ${room.lastMessageText}`
                    : room.lastMessageText
                  : 'Sem mensagens ainda';
                const timestamp = formatRoomTimestamp(room.lastMessageAt || room.createdAt);

                return (
                  <li key={room.roomTag} className="group flex items-center gap-2 px-4 py-3.5 sm:px-5">
                    <button
                      type="button"
                      data-room-tag={room.roomTag}
                      onClick={() => onOpenRoom(room.roomTag)}
                      className="flex min-w-0 flex-1 items-center gap-3 text-left transition-opacity hover:opacity-95"
                    >
                      <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-surface-elevated text-sm font-semibold text-accent ring-1 ring-border-subtle">
                        {room.roomName.trim().slice(0, 1).toUpperCase() || 'S'}
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between gap-2">
                          <span className="truncate text-sm font-semibold text-text-primary sm:text-base">
                            {room.roomName}
                          </span>
                          {timestamp && (
                            <span className="shrink-0 font-mono text-[11px] text-text-muted">
                              {timestamp}
                            </span>
                          )}
                        </div>
                        <div className="mt-1 flex items-center justify-between gap-2">
                          <p className="truncate text-xs text-text-secondary sm:text-sm">
                            {preview}
                          </p>
                          {room.unreadCount > 0 && (
                            <span
                              className="inline-flex min-w-[20px] shrink-0 items-center justify-center rounded-full bg-accent px-1.5 py-0.5 font-mono text-[11px] font-bold text-canvas"
                              data-unread-badge={room.roomTag}
                            >
                              {room.unreadCount}
                            </span>
                          )}
                        </div>
                      </div>
                    </button>

                    {isConfirming ? (
                      <div className="flex shrink-0 items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => {
                            onDeleteRoom(room.roomTag);
                            setConfirmDeleteTag(null);
                          }}
                          className="rounded-lg bg-danger-subtle px-2.5 py-1.5 text-[11px] font-semibold text-danger transition-colors hover:bg-danger/20"
                        >
                          Confirmar
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteTag(null)}
                          className="rounded-lg px-2 py-1.5 text-[11px] text-text-secondary hover:bg-surface-elevated hover:text-text-primary"
                        >
                          Cancelar
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteTag(room.roomTag)}
                        title={`Apagar conversa ${room.roomName}`}
                        aria-label={`Apagar conversa ${room.roomName}`}
                        className="shrink-0 rounded-lg p-2 text-text-muted transition-colors hover:bg-danger-subtle hover:text-danger"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </section>

        <footer className="flex flex-col items-center justify-between gap-3 pt-2 text-xs text-text-muted sm:flex-row">
          <div className="flex items-center gap-2">
            <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-accent" />
            <span>Apenas chaves derivadas e histórico local ficam neste aparelho.</span>
          </div>

          {rooms.length > 0 && (
            confirmClearAll ? (
              <div className="flex items-center gap-2">
                <span className="text-text-secondary">Apagar tudo?</span>
                <button
                  type="button"
                  onClick={() => {
                    onClearAll();
                    setConfirmClearAll(false);
                  }}
                  className="rounded-lg bg-danger-subtle px-2.5 py-1 text-xs font-semibold text-danger hover:bg-danger/20"
                >
                  Confirmar
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmClearAll(false)}
                  className="rounded-lg px-2 py-1 text-xs text-text-secondary hover:bg-surface-elevated"
                >
                  Cancelar
                </button>
              </div>
            ) : (
              <button
                id="clear-all-rooms-btn"
                type="button"
                onClick={() => setConfirmClearAll(true)}
                className="text-text-secondary underline-offset-2 transition-colors hover:text-danger hover:underline"
              >
                Limpar todos os dados salvos
              </button>
            )
          )}
        </footer>
      </div>
    </main>
  );
}
