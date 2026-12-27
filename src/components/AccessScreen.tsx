import { useRef, useState, type ClipboardEvent, type FormEvent } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  ClipboardPaste,
  Eye,
  EyeOff,
  Loader2,
  Lock,
  ShieldCheck,
  Trash2,
  X,
} from 'lucide-react';
import { PHRASE_COUNT } from '../crypto/seedCrypto';

interface AccessScreenProps {
  initialNickname: string;
  hasSavedRooms: boolean;
  isDeriving: boolean;
  derivationProgress: number;
  error: string | null;
  onBack?: () => void;
  onEnterRoom: (params: {
    roomName: string;
    nickname: string;
    phrases: string[];
    saveLocally: boolean;
  }) => Promise<void>;
}

function createEmptyPhrases(): string[] {
  return Array.from({ length: PHRASE_COUNT }, () => '');
}

function parsePastedPhrases(rawText: string): string[] {
  return rawText
    .replace(/\r\n/g, '\n')
    .split('\n')
    .map((line) => line.replace(/^\s*\d{1,2}\s*[.):\-–—]\s*/, '').trim())
    .filter((line) => line.length > 0);
}

export function AccessScreen({
  initialNickname,
  hasSavedRooms,
  isDeriving,
  derivationProgress,
  error,
  onBack,
  onEnterRoom,
}: AccessScreenProps) {
  const [roomName, setRoomName] = useState('');
  const [nickname, setNickname] = useState(initialNickname);
  const [phrases, setPhrases] = useState<string[]>(createEmptyPhrases);
  const [saveLocally, setSaveLocally] = useState(true);
  const [showPhrases, setShowPhrases] = useState(false);
  const [isPasteModalOpen, setIsPasteModalOpen] = useState(false);
  const [pasteText, setPasteText] = useState('');
  const [pasteFeedback, setPasteFeedback] = useState<string | null>(null);
  const [localError, setLocalError] = useState<string | null>(null);

  const pasteTextareaRef = useRef<HTMLTextAreaElement | null>(null);

  const filledCount = phrases.filter((item) => item.trim().length > 0).length;
  const canSubmit = filledCount === PHRASE_COUNT && !isDeriving;
  const displayError = localError ?? error;

  function updatePhrase(index: number, value: string): void {
    setLocalError(null);
    setPhrases((prev) => {
      const next = [...prev];
      next[index] = value;
      return next;
    });
  }

  function applyLines(lines: string[]): boolean {
    if (lines.length === 0) {
      setPasteFeedback('Cole ao menos uma linha com as 12 palavras/frases secretas.');
      return false;
    }

    const next = createEmptyPhrases();
    for (let i = 0; i < Math.min(lines.length, PHRASE_COUNT); i += 1) {
      next[i] = lines[i];
    }
    setPhrases(next);
    setLocalError(null);

    if (lines.length !== PHRASE_COUNT) {
      setPasteFeedback(
        `${Math.min(lines.length, PHRASE_COUNT)} linha(s) preenchida(s). São necessárias exatamente ${PHRASE_COUNT} linhas.`,
      );
      return false;
    }

    setPasteText('');
    setPasteFeedback(null);
    setIsPasteModalOpen(false);
    return true;
  }

  function handlePhraseInputPaste(
    index: number,
    event: ClipboardEvent<HTMLInputElement>,
  ): void {
    const pasted = event.clipboardData.getData('text');
    if (!pasted.includes('\n')) return;

    const lines = parsePastedPhrases(pasted);
    if (lines.length >= 2) {
      event.preventDefault();
      if (index === 0 || lines.length === PHRASE_COUNT) {
        applyLines(lines);
      } else {
        setPhrases((prev) => {
          const next = [...prev];
          for (let i = 0; i < lines.length && index + i < PHRASE_COUNT; i += 1) {
            next[index + i] = lines[i];
          }
          return next;
        });
      }
    }
  }

  function handleOpenPasteModal(): void {
    setPasteFeedback(null);
    setPasteText('');
    setIsPasteModalOpen(true);
    setTimeout(() => pasteTextareaRef.current?.focus(), 40);
  }

  async function handleReadClipboard(): Promise<void> {
    setPasteFeedback(null);
    try {
      if (!navigator.clipboard?.readText) {
        setPasteFeedback('Cole o texto manualmente no campo abaixo.');
        return;
      }
      const text = await navigator.clipboard.readText();
      if (!text.trim()) {
        setPasteFeedback('A área de transferência está vazia.');
        return;
      }
      setPasteText(text);
    } catch {
      setPasteFeedback('Permissão negada. Cole o texto manualmente (Ctrl+V / Cmd+V).');
    }
  }

  function handleApplyPaste(): void {
    const lines = parsePastedPhrases(pasteText);
    applyLines(lines);
  }

  function handleClearFields(): void {
    setPhrases(createEmptyPhrases());
    setLocalError(null);
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    if (isDeriving) return;

    const emptyIndex = phrases.findIndex((item) => item.trim().length === 0);
    if (emptyIndex >= 0) {
      setLocalError(`Preencha a frase ${emptyIndex + 1} para continuar.`);
      return;
    }

    setLocalError(null);
    const snapshot = [...phrases];
    await onEnterRoom({
      roomName: roomName.trim() || 'Conversa criptografada',
      nickname: nickname.trim() || 'Eu',
      phrases: snapshot,
      saveLocally,
    });
  }

  const progressPercent = Math.round(Math.min(1, Math.max(0, derivationProgress)) * 100);

  return (
    <main className="safe-top safe-bottom min-h-dvh bg-canvas px-4 py-6 sm:px-6 sm:py-10">
      <div className="mx-auto flex w-full max-w-4xl flex-col gap-5">
        {hasSavedRooms && onBack && (
          <div>
            <button
              id="back-from-access-btn"
              type="button"
              onClick={onBack}
              disabled={isDeriving}
              className="inline-flex items-center gap-1.5 rounded-xl border border-border-subtle bg-surface px-3 py-2 text-xs font-medium text-text-secondary transition-colors hover:border-border-strong hover:text-text-primary disabled:opacity-60"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              <span>Voltar para conversas</span>
            </button>
          </div>
        )}

        <header className="flex flex-col items-center gap-3 text-center">
          <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-surface-elevated ring-1 ring-border-subtle">
            <img src="./icon.svg" alt="SeedChat" className="h-9 w-9 rounded-lg" />
          </div>
          <div className="space-y-1.5">
            <h1 className="text-3xl font-semibold tracking-tight text-text-primary sm:text-4xl">
              SeedChat
            </h1>
            <p className="mx-auto max-w-xl text-sm leading-relaxed text-text-secondary sm:text-base">
              Combine 12 palavras ou frases secretas com outra pessoa. Elas derivam a chave
              de criptografia e a sala — sem servidor central, sem cadastro.
            </p>
          </div>
        </header>

        <form
          onSubmit={handleSubmit}
          className="rounded-2xl border border-border-subtle bg-surface p-5 shadow-2xl shadow-black/40 sm:p-7"
          autoComplete="off"
        >
          <div className="mb-5 grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label
                htmlFor="room-name-input"
                className="mb-1.5 block text-xs font-medium tracking-wide text-text-secondary uppercase"
              >
                Nome da conversa / contato
              </label>
              <input
                id="room-name-input"
                type="text"
                value={roomName}
                onChange={(e) => setRoomName(e.target.value)}
                placeholder="Ex.: Maria, Família, Trabalho"
                maxLength={48}
                autoComplete="off"
                autoCorrect="off"
                spellCheck={false}
                disabled={isDeriving}
                className="w-full rounded-xl border border-border-subtle bg-surface-elevated px-3.5 py-2.5 text-sm text-text-primary placeholder:text-text-muted focus:border-accent focus:ring-2 focus:ring-accent/25 focus:outline-none disabled:opacity-60"
              />
            </div>

            <div>
              <label
                htmlFor="nickname-input"
                className="mb-1.5 block text-xs font-medium tracking-wide text-text-secondary uppercase"
              >
                Seu apelido nesta conversa
              </label>
              <input
                id="nickname-input"
                type="text"
                value={nickname}
                onChange={(e) => setNickname(e.target.value)}
                placeholder="Ex.: Eu"
                maxLength={32}
                autoComplete="off"
                autoCorrect="off"
                spellCheck={false}
                disabled={isDeriving}
                className="w-full rounded-xl border border-border-subtle bg-surface-elevated px-3.5 py-2.5 text-sm text-text-primary placeholder:text-text-muted focus:border-accent focus:ring-2 focus:ring-accent/25 focus:outline-none disabled:opacity-60"
              />
            </div>
          </div>

          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <span
              className="rounded-lg bg-surface-elevated px-2.5 py-2 font-mono text-xs text-text-secondary"
              aria-live="polite"
            >
              {filledCount}/{PHRASE_COUNT} preenchidas
            </span>

            <div className="flex flex-wrap items-center gap-2">
              <button
                id="toggle-visibility-btn"
                type="button"
                onClick={() => setShowPhrases((prev) => !prev)}
                disabled={isDeriving}
                className="inline-flex items-center gap-1.5 rounded-xl border border-border-subtle bg-surface-elevated px-3 py-2 text-xs font-medium text-text-primary transition-colors hover:border-border-strong hover:bg-surface-hover disabled:opacity-60"
              >
                {showPhrases ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                {showPhrases ? 'Ocultar' : 'Mostrar'}
              </button>
              <button
                id="paste-phrases-btn"
                type="button"
                onClick={handleOpenPasteModal}
                disabled={isDeriving}
                className="inline-flex items-center gap-1.5 rounded-xl border border-border-subtle bg-surface-elevated px-3 py-2 text-xs font-medium text-text-primary transition-colors hover:border-border-strong hover:bg-surface-hover disabled:opacity-60"
              >
                <ClipboardPaste className="h-3.5 w-3.5 text-accent" />
                Colar 12 frases
              </button>
              {filledCount > 0 && (
                <button
                  id="clear-phrases-btn"
                  type="button"
                  onClick={handleClearFields}
                  disabled={isDeriving}
                  title="Limpar campos"
                  aria-label="Limpar todos os campos"
                  className="inline-flex items-center justify-center rounded-xl border border-border-subtle bg-surface-elevated p-2 text-text-secondary transition-colors hover:border-danger/40 hover:bg-danger-subtle hover:text-danger disabled:opacity-60"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
          </div>

          <div
            className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3"
            role="group"
            aria-label="Grade de 12 frases secretas"
          >
            {phrases.map((value, index) => {
              const phraseNumber = index + 1;
              const labelNumber = String(phraseNumber).padStart(2, '0');
              return (
                <div key={phraseNumber} className="relative flex items-center">
                  <label
                    htmlFor={`phrase-${phraseNumber}`}
                    className="pointer-events-none absolute left-3 font-mono text-xs font-medium text-text-muted select-none"
                  >
                    {labelNumber}
                  </label>
                  <input
                    id={`phrase-${phraseNumber}`}
                    type={showPhrases ? 'text' : 'password'}
                    value={value}
                    onChange={(e) => updatePhrase(index, e.target.value)}
                    onPaste={(e) => handlePhraseInputPaste(index, e)}
                    placeholder={`Frase ${phraseNumber}`}
                    autoComplete="off"
                    autoCorrect="off"
                    autoCapitalize="off"
                    spellCheck={false}
                    disabled={isDeriving}
                    className="w-full rounded-xl border border-border-subtle bg-surface-elevated py-2.5 pr-3 pl-9 text-sm text-text-primary placeholder:text-text-muted transition-colors focus:border-accent focus:ring-2 focus:ring-accent/25 focus:outline-none disabled:opacity-60"
                  />
                </div>
              );
            })}
          </div>

          <label
            htmlFor="save-room-checkbox"
            className="mt-5 flex cursor-pointer items-start gap-2.5 rounded-xl border border-border-subtle bg-surface-elevated px-3.5 py-3"
          >
            <input
              id="save-room-checkbox"
              type="checkbox"
              checked={saveLocally}
              onChange={(e) => setSaveLocally(e.target.checked)}
              disabled={isDeriving}
              className="mt-0.5 h-4 w-4 shrink-0 rounded accent-accent"
            />
            <span className="text-xs leading-relaxed text-text-primary sm:text-sm">
              Salvar conversa neste dispositivo (voltar sem redigitar as 12 palavras e
              receber notificações)
            </span>
          </label>

          <div className="mt-3 flex items-start gap-2.5 rounded-xl bg-accent-subtle px-3.5 py-3 text-xs leading-relaxed text-text-secondary sm:text-sm">
            <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-accent" />
            <p>
              {saveLocally
                ? 'Apenas a chave derivada e o histórico local ficam salvos no aparelho para reabrir rápido e receber alertas. Suas 12 palavras originais nunca são gravadas.'
                : 'Modo temporário: suas 12 palavras e chaves ficam apenas na memória RAM durante esta sessão e são apagadas ao sair.'}
            </p>
          </div>

          {displayError && (
            <div
              role="alert"
              className="mt-4 flex items-start gap-2 rounded-xl bg-danger-subtle px-3.5 py-3 text-xs text-danger sm:text-sm"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{displayError}</span>
            </div>
          )}

          <div className="mt-6 flex flex-col gap-3">
            <button
              id="enter-room-btn"
              type="submit"
              disabled={!canSubmit}
              className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-accent px-5 py-3.5 text-sm font-semibold text-canvas transition-colors hover:bg-accent-hover focus:ring-2 focus:ring-accent/40 focus:ring-offset-2 focus:ring-offset-surface focus:outline-none disabled:cursor-not-allowed disabled:opacity-45"
            >
              {isDeriving ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  <span>
                    Derivando chaves (Argon2id)... {progressPercent > 0 ? `${progressPercent}%` : ''}
                  </span>
                </>
              ) : (
                <>
                  <Lock className="h-4 w-4" />
                  <span>Entrar na Sala Criptografada</span>
                </>
              )}
            </button>

            {isDeriving && (
              <div className="h-1.5 w-full overflow-hidden rounded-full bg-surface-elevated">
                <div
                  className="h-full rounded-full bg-accent transition-all duration-150"
                  style={{ width: `${Math.max(progressPercent, 8)}%` }}
                />
              </div>
            )}
          </div>
        </form>

        <footer className="flex flex-wrap items-center justify-center gap-x-4 gap-y-1 text-center font-mono text-[11px] text-text-muted">
          <span>Argon2id (32 MiB)</span>
          <span aria-hidden="true">·</span>
          <span>HKDF-SHA256</span>
          <span aria-hidden="true">·</span>
          <span>XChaCha20-Poly1305</span>
          <span aria-hidden="true">·</span>
          <span>Nostr Relays</span>
        </footer>
      </div>

      {isPasteModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
          aria-labelledby="paste-modal-title"
          onClick={() => setIsPasteModalOpen(false)}
        >
          <div
            className="animate-modal-in w-full max-w-lg rounded-2xl border border-border-subtle bg-surface p-5 shadow-2xl shadow-black/60 sm:p-6"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mb-3 flex items-center justify-between gap-3">
              <h2 id="paste-modal-title" className="text-base font-semibold text-text-primary">
                Colar 12 frases
              </h2>
              <button
                type="button"
                onClick={() => setIsPasteModalOpen(false)}
                aria-label="Fechar modal"
                className="rounded-lg p-1.5 text-text-secondary transition-colors hover:bg-surface-elevated hover:text-text-primary"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <p className="mb-3 text-xs leading-relaxed text-text-secondary sm:text-sm">
              Cole um texto com 12 linhas (uma frase por linha). Prefixos numéricos como{' '}
              <span className="font-mono text-text-primary">1.</span> são removidos
              automaticamente.
            </p>

            <textarea
              ref={pasteTextareaRef}
              id="bulk-paste-textarea"
              value={pasteText}
              onChange={(e) => {
                setPasteText(e.target.value);
                setPasteFeedback(null);
              }}
              rows={8}
              placeholder={'primeira frase secreta\nsegunda frase secreta\n...'}
              autoComplete="off"
              autoCorrect="off"
              autoCapitalize="off"
              spellCheck={false}
              className="w-full resize-none rounded-xl border border-border-subtle bg-surface-elevated p-3 font-mono text-xs leading-relaxed text-text-primary placeholder:text-text-muted focus:border-accent focus:ring-2 focus:ring-accent/25 focus:outline-none sm:text-sm"
            />

            {pasteFeedback && (
              <p className="mt-2 text-xs text-warning" role="status">
                {pasteFeedback}
              </p>
            )}

            <div className="mt-4 flex flex-wrap items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => void handleReadClipboard()}
                className="inline-flex items-center gap-1.5 rounded-xl border border-border-subtle bg-surface-elevated px-3 py-2 text-xs font-medium text-text-secondary transition-colors hover:border-border-strong hover:text-text-primary"
              >
                <ClipboardPaste className="h-3.5 w-3.5" />
                Ler da área de transferência
              </button>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setIsPasteModalOpen(false)}
                  className="rounded-xl px-3.5 py-2 text-xs font-medium text-text-secondary transition-colors hover:bg-surface-elevated hover:text-text-primary"
                >
                  Cancelar
                </button>
                <button
                  id="apply-paste-btn"
                  type="button"
                  onClick={handleApplyPaste}
                  className="rounded-xl bg-accent px-4 py-2 text-xs font-semibold text-canvas transition-colors hover:bg-accent-hover"
                >
                  Preencher campos
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </main>
  );
}
