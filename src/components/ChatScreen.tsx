import {
  useEffect,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent,
} from 'react';
import {
  AlertCircle,
  ArrowLeft,
  CheckCheck,
  Clock,
  Lock,
  LogOut,
  Radio,
  Send,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import type { ChatMessage, RelayStatus } from '../network/nostrTransport';
import { RelayModal } from './RelayModal';

interface ChatScreenProps {
  roomName: string;
  nickname: string;
  isSaved: boolean;
  messages: ChatMessage[];
  relays: RelayStatus[];
  onSendMessage: (text: string) => Promise<void>;
  onAddRelay: (url: string) => void;
  onRemoveRelay: (url: string) => void;
  onRestoreDefaultRelays: () => void;
  onBackToConversations: () => void;
  onDeleteRoom: () => void;
  onLogoutEphemeral: () => void;
}

const timeFormatter = new Intl.DateTimeFormat('pt-BR', {
  hour: '2-digit',
  minute: '2-digit',
});

function formatTimestamp(timestamp: number): string {
  try {
    return timeFormatter.format(new Date(timestamp));
  } catch {
    return '--:--';
  }
}

export function ChatScreen({
  roomName,
  nickname,
  isSaved,
  messages,
  relays,
  onSendMessage,
  onAddRelay,
  onRemoveRelay,
  onRestoreDefaultRelays,
  onBackToConversations,
  onDeleteRoom,
  onLogoutEphemeral,
}: ChatScreenProps) {
  const [draft, setDraft] = useState('');
  const [isSending, setIsSending] = useState(false);
  const [sendError, setSendError] = useState<string | null>(null);
  const [isRelayModalOpen, setIsRelayModalOpen] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  const onlineRelays = relays.filter((item) => item.status === 'connected').length;
  const totalRelays = relays.length;

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [messages.length]);

  useEffect(() => {
    const textarea = textareaRef.current;
    if (!textarea) return;
    textarea.style.height = 'auto';
    textarea.style.height = `${Math.min(textarea.scrollHeight, 128)}px`;
  }, [draft]);

  async function submitMessage(): Promise<void> {
    const trimmed = draft.trim();
    if (!trimmed || isSending) return;

    setIsSending(true);
    setSendError(null);
    setDraft('');

    try {
      await onSendMessage(trimmed);
    } catch (error) {
      setDraft(trimmed);
      setSendError(error instanceof Error ? error.message : 'Falha ao enviar a mensagem.');
    } finally {
      setIsSending(false);
      textareaRef.current?.focus();
    }
  }

  function handleFormSubmit(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault();
    void submitMessage();
  }

  function handleTextareaKeyDown(event: KeyboardEvent<HTMLTextAreaElement>): void {
    if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault();
      void submitMessage();
    }
  }

  return (
    <div className="flex h-dvh flex-col bg-canvas">
      <header className="safe-top shrink-0 border-b border-border-subtle bg-surface/95 backdrop-blur-md">
        <div className="mx-auto flex w-full max-w-4xl items-center justify-between gap-2 px-3 py-3 sm:gap-3 sm:px-5">
          <div className="flex min-w-0 items-center gap-2">
            {isSaved && (
              <button
                id="back-to-conversations-btn"
                type="button"
                onClick={onBackToConversations}
                title="Voltar para conversas"
                aria-label="Voltar para conversas"
                className="inline-flex h-9 shrink-0 items-center gap-1 rounded-xl border border-border-subtle bg-surface-elevated px-2.5 text-xs font-medium text-text-secondary transition-colors hover:border-border-strong hover:text-text-primary"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">Conversas</span>
              </button>
            )}

            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
                <h1 className="truncate text-sm font-semibold text-text-primary sm:text-base">
                  {roomName}
                </h1>
                <span className="inline-flex items-center gap-1 rounded-full bg-accent-subtle px-2 py-0.5 font-mono text-[10px] font-medium text-accent sm:text-[11px]">
                  <Lock className="h-3 w-3 shrink-0" />
                  <span>E2EE Ativo (XChaCha20)</span>
                </span>
              </div>
              <p className="truncate text-[11px] text-text-muted">
                Como <span className="text-text-secondary">{nickname}</span>
                {isSaved ? ' · Salva localmente' : ' · Temporária (RAM)'}
              </p>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
            <button
              id="relay-status-btn"
              type="button"
              onClick={() => setIsRelayModalOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-border-subtle bg-surface-elevated px-2.5 py-2 font-mono text-[11px] font-medium text-text-primary transition-colors hover:border-border-strong hover:bg-surface-hover sm:px-3 sm:text-xs"
              title="Gerenciar relays Nostr"
            >
              <span
                className={`h-2 w-2 rounded-full ${
                  onlineRelays > 0 ? 'bg-accent' : totalRelays > 0 ? 'bg-warning' : 'bg-danger'
                }`}
              />
              <Radio className="hidden h-3.5 w-3.5 text-text-secondary sm:inline" />
              <span>
                {onlineRelays}/{totalRelays} relays
              </span>
            </button>

            {isSaved ? (
              confirmDelete ? (
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => {
                      setConfirmDelete(false);
                      onDeleteRoom();
                    }}
                    className="rounded-xl bg-danger-subtle px-2.5 py-2 text-[11px] font-semibold text-danger hover:bg-danger/20"
                  >
                    Confirmar
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmDelete(false)}
                    className="rounded-xl px-2 py-2 text-[11px] text-text-secondary hover:bg-surface-elevated"
                  >
                    Não
                  </button>
                </div>
              ) : (
                <button
                  id="delete-room-btn"
                  type="button"
                  onClick={() => setConfirmDelete(true)}
                  title="Apagar conversa deste dispositivo"
                  aria-label="Apagar conversa deste dispositivo"
                  className="inline-flex items-center gap-1.5 rounded-xl border border-border-subtle bg-surface-elevated px-2.5 py-2 text-xs font-medium text-text-secondary transition-colors hover:border-danger/40 hover:bg-danger-subtle hover:text-danger"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  <span className="hidden sm:inline">Apagar</span>
                </button>
              )
            ) : (
              <button
                id="logout-clear-btn"
                type="button"
                onClick={onLogoutEphemeral}
                className="inline-flex items-center gap-1.5 rounded-xl border border-border-subtle bg-surface-elevated px-2.5 py-2 text-xs font-medium text-text-secondary transition-colors hover:border-danger/40 hover:bg-danger-subtle hover:text-danger sm:px-3"
              >
                <LogOut className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">Sair e Limpar Memória</span>
                <span className="sm:hidden">Sair</span>
              </button>
            )}
          </div>
        </div>
      </header>

      <main className="flex-1 overflow-y-auto px-3 py-5 sm:px-5">
        <div className="mx-auto flex w-full max-w-4xl flex-col gap-3">
          {messages.length === 0 ? (
            <div className="mx-auto my-auto flex max-w-md flex-col items-center gap-3 py-16 text-center">
              <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-surface-elevated ring-1 ring-border-subtle">
                <ShieldCheck className="h-6 w-6 text-accent" />
              </div>
              <div className="space-y-1">
                <h2 className="text-base font-medium text-text-primary">
                  Sala criptografada pronta
                </h2>
                <p className="text-xs leading-relaxed text-text-secondary sm:text-sm">
                  Envie a primeira mensagem. Apenas quem possui exatamente as mesmas 12
                  palavras/frases consegue encontrar esta sala e descriptografar a conversa.
                </p>
              </div>
            </div>
          ) : (
            messages.map((msg) => (
              <article
                key={msg.id}
                className={`animate-message-in flex ${msg.isOwn ? 'justify-end' : 'justify-start'}`}
              >
                <div
                  className={`max-w-[85%] rounded-2xl px-3.5 py-2.5 sm:max-w-[72%] sm:px-4 sm:py-3 ${
                    msg.isOwn
                      ? 'rounded-br-md border border-bubble-own-border bg-bubble-own text-text-primary'
                      : 'rounded-bl-md border border-border-subtle bg-surface-elevated text-text-primary'
                  }`}
                >
                  <div className="mb-1 flex items-center justify-between gap-3">
                    <span
                      className={`text-[11px] font-semibold ${
                        msg.isOwn ? 'text-accent-hover' : 'text-text-secondary'
                      }`}
                    >
                      {msg.senderName}
                    </span>
                    <time
                      dateTime={new Date(msg.timestamp).toISOString()}
                      className="font-mono text-[10px] text-text-muted"
                    >
                      {formatTimestamp(msg.timestamp)}
                    </time>
                  </div>

                  <p className="whitespace-pre-wrap break-words text-sm leading-relaxed text-text-primary">
                    {msg.text}
                  </p>

                  {msg.isOwn && msg.deliveryStatus && (
                    <div className="mt-1.5 flex items-center justify-end gap-1 font-mono text-[10px]">
                      {msg.deliveryStatus === 'sending' && (
                        <>
                          <Clock className="h-3 w-3 text-text-muted" />
                          <span className="text-text-muted">Enviando...</span>
                        </>
                      )}
                      {msg.deliveryStatus === 'sent' && (
                        <>
                          <CheckCheck className="h-3 w-3 text-accent" />
                          <span className="text-text-secondary">
                            Aceita por {msg.acceptedRelays ?? 0}/{msg.totalRelays ?? totalRelays}{' '}
                            relays
                          </span>
                        </>
                      )}
                      {msg.deliveryStatus === 'failed' && (
                        <>
                          <AlertCircle className="h-3 w-3 text-danger" />
                          <span className="text-danger">Não aceita pelos relays</span>
                        </>
                      )}
                    </div>
                  )}
                </div>
              </article>
            ))
          )}
          <div ref={messagesEndRef} />
        </div>
      </main>

      <footer className="safe-bottom shrink-0 border-t border-border-subtle bg-surface px-3 py-3 sm:px-5">
        <div className="mx-auto w-full max-w-4xl">
          {sendError && (
            <p className="mb-2 flex items-center gap-1.5 text-xs text-danger" role="alert">
              <AlertCircle className="h-3.5 w-3.5 shrink-0" />
              <span>{sendError}</span>
            </p>
          )}
          <form onSubmit={handleFormSubmit} className="flex items-end gap-2">
            <textarea
              ref={textareaRef}
              id="message-input"
              value={draft}
              onChange={(e) => {
                setDraft(e.target.value);
                if (sendError) setSendError(null);
              }}
              onKeyDown={handleTextareaKeyDown}
              rows={1}
              placeholder="Escreva uma mensagem criptografada..."
              autoComplete="off"
              className="max-h-32 min-h-[44px] flex-1 resize-none rounded-xl border border-border-subtle bg-surface-elevated px-3.5 py-2.5 text-sm leading-relaxed text-text-primary placeholder:text-text-muted focus:border-accent focus:ring-2 focus:ring-accent/25 focus:outline-none"
            />
            <button
              id="send-message-btn"
              type="submit"
              disabled={!draft.trim() || isSending}
              aria-label="Enviar mensagem"
              className="inline-flex h-[44px] w-[44px] shrink-0 items-center justify-center rounded-xl bg-accent text-canvas transition-colors hover:bg-accent-hover disabled:cursor-not-allowed disabled:opacity-45"
            >
              <Send className="h-4 w-4" />
            </button>
          </form>
          <p className="mt-1.5 text-[10px] text-text-muted">
            Enter para enviar · Shift+Enter para nova linha
          </p>
        </div>
      </footer>

      <RelayModal
        isOpen={isRelayModalOpen}
        relays={relays}
        onClose={() => setIsRelayModalOpen(false)}
        onAddRelay={onAddRelay}
        onRemoveRelay={onRemoveRelay}
        onRestoreDefaults={onRestoreDefaultRelays}
      />
    </div>
  );
}
