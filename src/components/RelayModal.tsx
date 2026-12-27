import { useEffect, useState, type FormEvent } from 'react';
import {
  AlertCircle,
  Plus,
  Radio,
  RotateCcw,
  Trash2,
  X,
} from 'lucide-react';
import { DEFAULT_RELAYS, type RelayStatus } from '../network/nostrTransport';

interface RelayModalProps {
  isOpen: boolean;
  relays: RelayStatus[];
  onClose: () => void;
  onAddRelay: (url: string) => void;
  onRemoveRelay: (url: string) => void;
  onRestoreDefaults: () => void;
}

function statusLabel(status: RelayStatus['status']): string {
  switch (status) {
    case 'connected':
      return 'Conectado';
    case 'connecting':
      return 'Conectando...';
    case 'disconnected':
      return 'Desconectado';
  }
}

function statusDotClass(status: RelayStatus['status']): string {
  switch (status) {
    case 'connected':
      return 'bg-accent';
    case 'connecting':
      return 'bg-warning animate-pulse';
    case 'disconnected':
      return 'bg-danger';
  }
}

export function RelayModal({
  isOpen,
  relays,
  onClose,
  onAddRelay,
  onRemoveRelay,
  onRestoreDefaults,
}: RelayModalProps) {
  const [newRelayUrl, setNewRelayUrl] = useState('');
  const [formError, setFormError] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;

    function handleKeyDown(event: KeyboardEvent): void {
      if (event.key === 'Escape') {
        onClose();
      }
    }

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const onlineCount = relays.filter((item) => item.status === 'connected').length;

  function handleSubmit(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault();
    setFormError(null);
    try {
      onAddRelay(newRelayUrl);
      setNewRelayUrl('');
    } catch (error) {
      setFormError(error instanceof Error ? error.message : 'Não foi possível adicionar o relay.');
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="relay-modal-title"
      onClick={onClose}
    >
      <div
        className="animate-modal-in flex max-h-[85dvh] w-full max-w-lg flex-col rounded-2xl border border-border-subtle bg-surface shadow-2xl shadow-black/60"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-border-subtle px-5 py-4">
          <div className="flex items-center gap-2.5">
            <Radio className="h-4 w-4 text-accent" />
            <div>
              <h2 id="relay-modal-title" className="text-sm font-semibold text-text-primary sm:text-base">
                Relays Nostr
              </h2>
              <p className="text-xs text-text-secondary">
                {onlineCount} de {relays.length} conectados em tempo real
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar gerenciador de relays"
            className="rounded-lg p-1.5 text-text-secondary transition-colors hover:bg-surface-elevated hover:text-text-primary"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 space-y-2 overflow-y-auto px-5 py-4">
          {relays.length === 0 ? (
            <div className="rounded-xl bg-surface-elevated px-4 py-6 text-center text-xs text-text-secondary">
              Nenhum relay configurado. Adicione um endereço WebSocket ou restaure os relays padrão.
            </div>
          ) : (
            relays.map((relay) => (
              <div
                key={relay.url}
                className="flex items-start justify-between gap-3 rounded-xl border border-border-subtle bg-surface-elevated px-3.5 py-3"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <span className={`h-2 w-2 shrink-0 rounded-full ${statusDotClass(relay.status)}`} />
                    <span className="truncate font-mono text-xs text-text-primary sm:text-[13px]">
                      {relay.url}
                    </span>
                  </div>
                  <div className="mt-1 flex flex-wrap items-center gap-x-2 text-[11px] text-text-secondary">
                    <span>{statusLabel(relay.status)}</span>
                    {relay.status === 'disconnected' && relay.lastError && (
                      <span className="truncate text-text-muted">· {relay.lastError}</span>
                    )}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => onRemoveRelay(relay.url)}
                  aria-label={`Remover relay ${relay.url}`}
                  title="Remover relay"
                  className="shrink-0 rounded-lg p-1.5 text-text-muted transition-colors hover:bg-danger-subtle hover:text-danger"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
            ))
          )}
        </div>

        <div className="border-t border-border-subtle px-5 py-4">
          <form onSubmit={handleSubmit} className="flex gap-2">
            <input
              id="new-relay-input"
              type="text"
              value={newRelayUrl}
              onChange={(e) => {
                setNewRelayUrl(e.target.value);
                setFormError(null);
              }}
              placeholder="wss://relay.exemplo.com"
              autoComplete="off"
              spellCheck={false}
              className="min-w-0 flex-1 rounded-xl border border-border-subtle bg-surface-elevated px-3 py-2 font-mono text-xs text-text-primary placeholder:text-text-muted focus:border-accent focus:ring-2 focus:ring-accent/25 focus:outline-none sm:text-sm"
            />
            <button
              id="add-relay-btn"
              type="submit"
              className="inline-flex shrink-0 items-center gap-1.5 rounded-xl bg-accent px-3.5 py-2 text-xs font-semibold text-canvas transition-colors hover:bg-accent-hover sm:text-sm"
            >
              <Plus className="h-4 w-4" />
              Adicionar
            </button>
          </form>

          {formError && (
            <p className="mt-2 flex items-center gap-1.5 text-xs text-danger" role="alert">
              <AlertCircle className="h-3.5 w-3.5 shrink-0" />
              <span>{formError}</span>
            </p>
          )}

          <div className="mt-3 flex items-center justify-between gap-2 text-[11px] text-text-muted">
            <span>Relays só enxergam payloads cifrados.</span>
            <button
              type="button"
              onClick={onRestoreDefaults}
              className="inline-flex shrink-0 items-center gap-1 text-text-secondary transition-colors hover:text-text-primary"
              title={`Restaurar ${DEFAULT_RELAYS.length} relays padrão`}
            >
              <RotateCcw className="h-3 w-3" />
              Restaurar padrão
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
