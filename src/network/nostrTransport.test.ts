import { describe, expect, it } from 'vitest';
import { DEFAULT_RELAYS, normalizeRelayUrl } from './nostrTransport';

describe('normalizeRelayUrl', () => {
  it('normaliza URLs válidas wss:// e ws:// para o formato canônico', () => {
    expect(normalizeRelayUrl('  wss://nos.lol  ')).toBe('wss://nos.lol/');
    expect(normalizeRelayUrl('WSS://RELAY.PRIMAL.NET')).toBe('wss://relay.primal.net/');
    expect(normalizeRelayUrl('ws://localhost:7777')).toBe('ws://localhost:7777/');
  });

  it('valida todos os relays padrão', () => {
    for (const relay of DEFAULT_RELAYS) {
      expect(normalizeRelayUrl(relay)).toMatch(/^wss:\/\/.+\/$/);
    }
  });

  it('rejeita URLs vazias, malformadas ou sem protocolo WebSocket', () => {
    expect(() => normalizeRelayUrl('')).toThrow();
    expect(() => normalizeRelayUrl('   ')).toThrow();
    expect(() => normalizeRelayUrl('https://nos.lol')).toThrow(/wss/);
    expect(() => normalizeRelayUrl('ftp://relay.exemplo.com')).toThrow(/wss/);
    expect(() => normalizeRelayUrl('nao-e-url')).toThrow();
  });
});
