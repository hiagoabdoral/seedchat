import { bytesToHex } from '@noble/hashes/utils.js';
import { beforeAll, describe, expect, it } from 'vitest';
import {
  AUTH_TAG_LENGTH,
  NONCE_LENGTH,
  base64ToKey,
  decryptMessage,
  deriveKeys,
  encryptMessage,
  keyToBase64,
  normalizePhrases,
  wipeKey,
  type DerivedKeys,
} from './seedCrypto';

const BASE_PHRASES = [
  'sol nascente na serra',
  'café quente de manhã',
  'vento fresco no jardim',
  'mar azul ao horizonte',
  'chuva fina de outono',
  'luz suave na janela',
  'pedra antiga do caminho',
  'rio calmo entre pedras',
  'folha verde na estrada',
  'lua cheia no silêncio',
  'nuvem branca no verão',
  'estrela guia da noite',
];

function base64ToBytes(b64: string): Uint8Array {
  const binary = atob(b64);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

describe('normalizePhrases', () => {
  it('normaliza maiúsculas, espaços extras, tabs e Unicode NFKC/NFD', () => {
    const messy = [
      '  SOL   Nascente\tna   SERRA  ',
      'Cafe\u0301   quente   de   MANHÃ',
      'vento  fresco no jardim',
      'Ｍａｒ azul ao horizonte',
      'chuva fina de outono',
      'luz suave na janela',
      'pedra antiga do caminho',
      'rio calmo entre pedras',
      'folha verde na estrada',
      'lua cheia no silêncio',
      'nuvem branca no verão',
      'estrela   guia   da   noite',
    ];

    expect(normalizePhrases(messy)).toBe(BASE_PHRASES.join('|'));
  });

  it('rejeita quantidade diferente de 12 frases (ex.: 5, 11 ou 13)', () => {
    expect(() => normalizePhrases(BASE_PHRASES.slice(0, 5))).toThrow(/12/);
    expect(() => normalizePhrases(BASE_PHRASES.slice(0, 11))).toThrow(/12/);
    expect(() => normalizePhrases([...BASE_PHRASES, 'extra'])).toThrow(/12/);
  });

  it('rejeita frase vazia ou contendo apenas espaços', () => {
    const withEmpty = [...BASE_PHRASES];
    withEmpty[4] = '   \t  ';
    expect(() => normalizePhrases(withEmpty)).toThrow(/5/);
  });
});

describe('deriveKeys + encryptMessage + decryptMessage + key serialization', () => {
  let primaryKeys: DerivedKeys;
  let alteredKeys: DerivedKeys;

  beforeAll(async () => {
    primaryKeys = await deriveKeys(BASE_PHRASES);
    const alteredPhrases = [...BASE_PHRASES];
    alteredPhrases[11] = 'estrela guia da noitf';
    alteredKeys = await deriveKeys(alteredPhrases);
  }, 60_000);

  it('deriva encryptionKey de 32 bytes e roomTag hex de 64 chars distintos entre si', () => {
    expect(primaryKeys.encryptionKey).toBeInstanceOf(Uint8Array);
    expect(primaryKeys.encryptionKey.length).toBe(32);
    expect(primaryKeys.roomTag).toMatch(/^[0-9a-f]{64}$/);
    expect(primaryKeys.roomTag).not.toBe(bytesToHex(primaryKeys.encryptionKey));
  });

  it('suporta roundtrip de keyToBase64/base64ToKey e rejeita tamanho inválido', () => {
    const encoded = keyToBase64(primaryKeys.encryptionKey);
    const decoded = base64ToKey(encoded);
    expect(bytesToHex(decoded)).toBe(bytesToHex(primaryKeys.encryptionKey));
    wipeKey(decoded);

    expect(() => base64ToKey(bytesToBase64(new Uint8Array(16)))).toThrow(/32/);
    expect(() => keyToBase64(new Uint8Array(16))).toThrow(/32/);
  });

  it('produz as mesmas chaves para frases equivalentes após normalização', async () => {
    const equivalent = BASE_PHRASES.map((phrase, idx) =>
      idx === 1 ? '  CAFE\u0301   QUENTE DE MANHÃ  ' : `  ${phrase.toUpperCase()}  `,
    );
    const derived = await deriveKeys(equivalent);
    expect(derived.roomTag).toBe(primaryKeys.roomTag);
    expect(bytesToHex(derived.encryptionKey)).toBe(bytesToHex(primaryKeys.encryptionKey));
    wipeKey(derived.encryptionKey);
  }, 30_000);

  it('executa ciclo completo com acentos em português, emojis complexos, JSON e string vazia', () => {
    const samples = [
      'Olá, ação, coração, pão de queijo e çedilha!',
      'Criptografia E2EE ativa 🔐🚀👨‍👩‍👧‍👦🇧🇷',
      JSON.stringify({
        id: 'msg-1',
        senderName: 'Alice 🌱',
        text: 'Teste com\nquebra de linha e "aspas"',
        timestamp: 1735250000000,
      }),
      '',
    ];

    for (const sample of samples) {
      const encrypted = encryptMessage(sample, primaryKeys.encryptionKey);
      const bytes = base64ToBytes(encrypted);
      expect(bytes.length).toBeGreaterThanOrEqual(NONCE_LENGTH + AUTH_TAG_LENGTH);
      expect(decryptMessage(encrypted, primaryKeys.encryptionKey)).toBe(sample);
    }
  });

  it('gera saídas e nonces diferentes ao criptografar a mesma mensagem duas vezes', () => {
    const msg = 'Mensagem repetida para testar aleatoriedade do nonce';
    const first = encryptMessage(msg, primaryKeys.encryptionKey);
    const second = encryptMessage(msg, primaryKeys.encryptionKey);

    expect(first).not.toBe(second);

    const firstNonce = bytesToHex(base64ToBytes(first).subarray(0, NONCE_LENGTH));
    const secondNonce = bytesToHex(base64ToBytes(second).subarray(0, NONCE_LENGTH));
    expect(firstNonce).not.toBe(secondNonce);
  });

  it('alterar 1 letra em uma das 12 frases gera roomTag diferente e falha na descriptografia', () => {
    expect(alteredKeys.roomTag).not.toBe(primaryKeys.roomTag);
    expect(bytesToHex(alteredKeys.encryptionKey)).not.toBe(bytesToHex(primaryKeys.encryptionKey));

    const encrypted = encryptMessage('Segredo compartilhado', primaryKeys.encryptionKey);
    expect(() => decryptMessage(encrypted, alteredKeys.encryptionKey)).toThrow();
  });

  it('adulterar 1 byte no nonce, ciphertext ou tag de autenticação falha na descriptografia', () => {
    const encrypted = encryptMessage('Integridade garantida por Poly1305', primaryKeys.encryptionKey);
    const original = base64ToBytes(encrypted);

    const tamperedNonce = original.slice();
    tamperedNonce[0] ^= 0x01;
    expect(() => decryptMessage(bytesToBase64(tamperedNonce), primaryKeys.encryptionKey)).toThrow();

    const tamperedCipher = original.slice();
    tamperedCipher[NONCE_LENGTH] ^= 0x01;
    expect(() => decryptMessage(bytesToBase64(tamperedCipher), primaryKeys.encryptionKey)).toThrow();

    const tamperedTag = original.slice();
    tamperedTag[tamperedTag.length - 1] ^= 0x01;
    expect(() => decryptMessage(bytesToBase64(tamperedTag), primaryKeys.encryptionKey)).toThrow();
  });

  it('rejeita payload truncado ou Base64 inválido', () => {
    const tooShort = bytesToBase64(new Uint8Array(NONCE_LENGTH + AUTH_TAG_LENGTH - 1));
    expect(() => decryptMessage(tooShort, primaryKeys.encryptionKey)).toThrow();
    expect(() => decryptMessage('!!!nao-e-base64!!!', primaryKeys.encryptionKey)).toThrow();
  });
});
