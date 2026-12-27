import { xchacha20poly1305 } from '@noble/ciphers/chacha.js';
import { argon2idAsync } from '@noble/hashes/argon2.js';
import { hkdf } from '@noble/hashes/hkdf.js';
import { sha256 } from '@noble/hashes/sha2.js';
import { bytesToHex, utf8ToBytes } from '@noble/hashes/utils.js';

export const PHRASE_COUNT = 12;
export const NONCE_LENGTH = 24;
export const KEY_LENGTH = 32;
export const AUTH_TAG_LENGTH = 16;

const ARGON2_SALT = 'seedchat-v1-salt';
const ARGON2_PARAMS = {
  m: 32768,
  t: 3,
  p: 1,
  dkLen: KEY_LENGTH,
  asyncTick: 10,
} as const;

const HKDF_INFO_ENCRYPTION = 'seedchat-enc-v1';
const HKDF_INFO_ROOM_TAG = 'seedchat-room-v1';

const utf8Decoder = new TextDecoder('utf-8', { fatal: true });

export interface DerivedKeys {
  encryptionKey: Uint8Array;
  roomTag: string;
}

function assertValidKey(encryptionKey: Uint8Array): void {
  if (!(encryptionKey instanceof Uint8Array) || encryptionKey.length !== KEY_LENGTH) {
    throw new Error(`A chave de criptografia deve ter exatamente ${KEY_LENGTH} bytes.`);
  }
}

function bytesToBase64(bytes: Uint8Array): string {
  const chunkSize = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const chunk = bytes.subarray(i, i + chunkSize);
    for (let j = 0; j < chunk.length; j += 1) {
      binary += String.fromCharCode(chunk[j]);
    }
  }
  return btoa(binary);
}

function base64ToBytes(payloadBase64: string): Uint8Array {
  if (typeof payloadBase64 !== 'string' || payloadBase64.trim().length === 0) {
    throw new Error('Payload Base64 inválido ou vazio.');
  }

  let binary: string;
  try {
    binary = atob(payloadBase64);
  } catch {
    throw new Error('Payload Base64 malformado.');
  }

  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

export function keyToBase64(encryptionKey: Uint8Array): string {
  assertValidKey(encryptionKey);
  return bytesToBase64(encryptionKey);
}

export function base64ToKey(keyBase64: string): Uint8Array {
  const bytes = base64ToBytes(keyBase64);
  assertValidKey(bytes);
  return bytes;
}

export function wipeKey(key: Uint8Array | null | undefined): void {
  if (key instanceof Uint8Array) {
    key.fill(0);
  }
}

/**
 * Normaliza exatamente 12 frases/palavras não vazias (NFKC, trim, lowercase, espaços colapsados)
 * e une com o separador "|".
 */
export function normalizePhrases(phrases: string[]): string {
  if (!Array.isArray(phrases) || phrases.length !== PHRASE_COUNT) {
    throw new Error(`São necessárias exatamente ${PHRASE_COUNT} palavras/frases.`);
  }

  const normalized = phrases.map((phrase, index) => {
    if (typeof phrase !== 'string') {
      throw new Error(`A frase ${index + 1} deve ser um texto válido.`);
    }
    const clean = phrase.normalize('NFKC').trim().toLowerCase().replace(/\s+/g, ' ');
    if (clean.length === 0) {
      throw new Error(`A frase ${index + 1} não pode estar vazia.`);
    }
    return clean;
  });

  return normalized.join('|');
}

/**
 * Deriva a encryptionKey (32 bytes) e a roomTag (hex 64 chars) via Argon2id assíncrono + HKDF-SHA256
 * com separação explícita de domínio.
 */
export async function deriveKeys(
  phrases: string[],
  onProgress?: (progress: number) => void,
): Promise<DerivedKeys> {
  const normalizedSeed = normalizePhrases(phrases);
  const seedBytes = utf8ToBytes(normalizedSeed);
  const saltBytes = utf8ToBytes(ARGON2_SALT);
  let masterKey: Uint8Array | null = null;
  let roomTagBytes: Uint8Array | null = null;

  try {
    masterKey = await argon2idAsync(seedBytes, saltBytes, {
      ...ARGON2_PARAMS,
      ...(onProgress ? { onProgress } : {}),
    });

    const encryptionKey = new Uint8Array(
      hkdf(sha256, masterKey, undefined, utf8ToBytes(HKDF_INFO_ENCRYPTION), KEY_LENGTH),
    );
    roomTagBytes = hkdf(sha256, masterKey, undefined, utf8ToBytes(HKDF_INFO_ROOM_TAG), KEY_LENGTH);
    const roomTag = bytesToHex(roomTagBytes);

    return { encryptionKey, roomTag };
  } finally {
    wipeKey(seedBytes);
    wipeKey(masterKey);
    wipeKey(roomTagBytes);
  }
}

/**
 * Cifra uma mensagem UTF-8 com XChaCha20-Poly1305 e novo nonce aleatório de 24 bytes.
 * Retorna Base64 de (nonce || ciphertext).
 */
export function encryptMessage(plaintext: string, encryptionKey: Uint8Array): string {
  assertValidKey(encryptionKey);
  if (typeof plaintext !== 'string') {
    throw new Error('O conteúdo da mensagem deve ser uma string.');
  }

  const nonce = new Uint8Array(NONCE_LENGTH);
  crypto.getRandomValues(nonce);

  const plaintextBytes = utf8ToBytes(plaintext);
  try {
    const ciphertext = xchacha20poly1305(encryptionKey, nonce).encrypt(plaintextBytes);
    const combined = new Uint8Array(NONCE_LENGTH + ciphertext.length);
    combined.set(nonce, 0);
    combined.set(ciphertext, NONCE_LENGTH);
    return bytesToBase64(combined);
  } finally {
    wipeKey(plaintextBytes);
  }
}

/**
 * Decodifica Base64, separa nonce (24 bytes) e ciphertext, descriptografa e valida tag Poly1305.
 */
export function decryptMessage(payloadBase64: string, encryptionKey: Uint8Array): string {
  assertValidKey(encryptionKey);
  const combined = base64ToBytes(payloadBase64);
  if (combined.length < NONCE_LENGTH + AUTH_TAG_LENGTH) {
    throw new Error('Payload criptografado truncado ou inválido.');
  }

  const nonce = combined.subarray(0, NONCE_LENGTH);
  const ciphertext = combined.subarray(NONCE_LENGTH);
  const plaintextBytes = xchacha20poly1305(encryptionKey, nonce).decrypt(ciphertext);

  try {
    return utf8Decoder.decode(plaintextBytes);
  } finally {
    wipeKey(plaintextBytes);
  }
}
