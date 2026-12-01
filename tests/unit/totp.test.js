process.env.NODE_ENV = 'test';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const {
  gerarSegredo, gerarCodigo, verificarCodigo, urlOtpauth, base32Codificar, base32Decodificar,
} = require('../../src/utils/totp');

// Vetores de teste oficiais da RFC 6238 (SHA-1, segredo "12345678901234567890"); aqui com 6 dígitos.
const SEGREDO_RFC = base32Codificar(Buffer.from('12345678901234567890'));
const VETORES = [
  [59, '287082'],
  [1111111109, '081804'],
  [1111111111, '050471'],
  [1234567890, '005924'],
  [2000000000, '279037'],
  [20000000000, '353130'],
];

test('gera os códigos esperados pela RFC 6238', () => {
  for (const [segundos, esperado] of VETORES) {
    assert.equal(gerarCodigo(SEGREDO_RFC, segundos * 1000), esperado, `t=${segundos}`);
  }
});

test('base32 codifica e decodifica sem perder bytes', () => {
  const original = Buffer.from('segredo-do-climora-123');
  assert.deepEqual(base32Decodificar(base32Codificar(original)), original);
});

test('gerarSegredo cria 32 caracteres base32 diferentes a cada chamada', () => {
  const a = gerarSegredo();
  const b = gerarSegredo();
  assert.match(a, /^[A-Z2-7]{32}$/);
  assert.notEqual(a, b);
});

test('aceita o código atual e tolera 30 s de diferença de relógio', () => {
  const agora = 1111111109 * 1000;
  const codigo = gerarCodigo(SEGREDO_RFC, agora);
  assert.equal(verificarCodigo(SEGREDO_RFC, codigo, { agora }), true);
  assert.equal(verificarCodigo(SEGREDO_RFC, codigo, { agora: agora + 30000 }), true);
  assert.equal(verificarCodigo(SEGREDO_RFC, codigo, { agora: agora - 30000 }), true);
});

test('rejeita código vencido (2 passos) e código errado', () => {
  const agora = 1111111109 * 1000;
  const codigo = gerarCodigo(SEGREDO_RFC, agora);
  assert.equal(verificarCodigo(SEGREDO_RFC, codigo, { agora: agora + 90000 }), false);
  assert.equal(verificarCodigo(SEGREDO_RFC, '000000', { agora }), false);
});

test('rejeita formato inválido e segredo ausente', () => {
  assert.equal(verificarCodigo(SEGREDO_RFC, '12345'), false);
  assert.equal(verificarCodigo(SEGREDO_RFC, 'abcdef'), false);
  assert.equal(verificarCodigo(SEGREDO_RFC, undefined), false);
  assert.equal(verificarCodigo(null, '123456'), false);
});

test('urlOtpauth monta o endereço que o Google Authenticator lê', () => {
  const url = urlOtpauth({ segredo: 'ABCDEFGH', email: 'ana@exemplo.com' });
  assert.ok(url.startsWith('otpauth://totp/Climora%3Aana%40exemplo.com?'));
  assert.match(url, /secret=ABCDEFGH/);
  assert.match(url, /issuer=Climora/);
  assert.match(url, /digits=6/);
  assert.match(url, /period=30/);
});
