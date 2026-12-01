process.env.NODE_ENV = 'test';
process.env.DB_USER = process.env.DB_USER || 'teste';
process.env.JWT_SECRET = process.env.JWT_SECRET || 'x'.repeat(40);
process.env.ENCRYPTION_KEY = process.env.ENCRYPTION_KEY || 'a'.repeat(64);

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const bcrypt = require('bcryptjs');

// Banco simulado em memória: troca as funções do repositório antes de as rotas serem usadas.
const repo = require('../../src/repositorios/usuarios');
const SENHA = 'SenhaForte123';
const usuario = {
  id_usuario: 1, nome: 'Ana', email: 'ana@exemplo.com', cnpj: null, perfil: 'PRODUTOR',
  ativo: true, totp_ativo: false, ultimo_login_em: null, criado_em: new Date(),
};
let segredoEnc = null;
const hash = bcrypt.hashSync(SENHA, 4);
const publico = () => ({ ...usuario });

repo.buscarPorId = async (id) => (id === usuario.id_usuario ? publico() : null);
repo.buscarPorEmailComSenha = async (email) => (email === usuario.email ? { ...publico(), senha_hash: hash } : null);
repo.registrarLogin = async () => {};
repo.buscarSegredoTotp = async () => ({ totp_segredo_enc: segredoEnc, totp_ativo: usuario.totp_ativo });
repo.salvarSegredoTotp = async (_id, enc) => { segredoEnc = enc; usuario.totp_ativo = false; };
repo.ativarTotp = async () => { usuario.totp_ativo = true; };
repo.desativarTotp = async () => { usuario.totp_ativo = false; segredoEnc = null; };

const app = require('../../src/app');
const { gerarCodigo } = require('../../src/utils/totp');
const { decrypt } = require('../../src/config/crypto');

let servidor;
let base;
before(async () => {
  await new Promise((ok) => { servidor = app.listen(0, '127.0.0.1', ok); });
  base = `http://127.0.0.1:${servidor.address().port}/api/autenticacao`;
});
after(() => servidor.close());

const chamar = async (caminho, corpo, token) => {
  const resposta = await fetch(base + caminho, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: JSON.stringify(corpo),
  });
  return { status: resposta.status, dados: await resposta.json() };
};

test('fluxo completo do 2FA: configurar, ativar, login em duas etapas e desativar', async () => {
  // Login normal, sem 2FA
  let r = await chamar('/login', { email: usuario.email, senha: SENHA });
  assert.equal(r.status, 200);
  assert.ok(r.dados.token);
  const token = r.dados.token;

  // Gera o QR code
  r = await chamar('/2fa/configurar', {}, token);
  assert.equal(r.status, 200);
  assert.match(r.dados.qrcode, /^data:image\/png;base64,/);
  assert.match(r.dados.segredo, /^[A-Z2-7]{32}$/);
  assert.ok(r.dados.otpauthUrl.startsWith('otpauth://totp/'));
  assert.notEqual(segredoEnc, r.dados.segredo, 'o segredo não pode ficar em texto puro no banco');
  assert.equal(decrypt(segredoEnc), r.dados.segredo);
  assert.equal(usuario.totp_ativo, false, 'só ativa depois de confirmar o código');
  const segredo = r.dados.segredo;

  // Antes de ativar, o login continua sem pedir código
  r = await chamar('/login', { email: usuario.email, senha: SENHA });
  assert.ok(r.dados.token);

  // Código errado não ativa; código certo ativa
  r = await chamar('/2fa/ativar', { codigo: '000000' }, token);
  assert.equal(r.status, 400);
  r = await chamar('/2fa/ativar', { codigo: gerarCodigo(segredo) }, token);
  assert.equal(r.status, 200);
  assert.equal(usuario.totp_ativo, true);

  // Login passa a exigir o código: sem ele não entrega token
  r = await chamar('/login', { email: usuario.email, senha: SENHA });
  assert.equal(r.status, 200);
  assert.equal(r.dados.requer2fa, true);
  assert.equal(r.dados.token, undefined);

  // Código errado é recusado; senha errada continua recusada
  r = await chamar('/login', { email: usuario.email, senha: SENHA, codigo: '000000' });
  assert.equal(r.status, 401);
  r = await chamar('/login', { email: usuario.email, senha: 'errada', codigo: gerarCodigo(segredo) });
  assert.equal(r.status, 401);

  // Senha e código certos entram
  r = await chamar('/login', { email: usuario.email, senha: SENHA, codigo: gerarCodigo(segredo) });
  assert.equal(r.status, 200);
  assert.ok(r.dados.token);
  assert.equal(r.dados.usuario.totp_ativo, true);
  assert.equal(JSON.stringify(r.dados).includes('totp_segredo_enc'), false, 'o segredo nunca sai pela API');

  // Não dá para reconfigurar com o 2FA ativo
  r = await chamar('/2fa/configurar', {}, token);
  assert.equal(r.status, 409);

  // Desativar exige senha E código
  r = await chamar('/2fa/desativar', { senha: 'errada', codigo: gerarCodigo(segredo) }, token);
  assert.equal(r.status, 400);
  r = await chamar('/2fa/desativar', { senha: SENHA, codigo: '000000' }, token);
  assert.equal(r.status, 400);
  r = await chamar('/2fa/desativar', { senha: SENHA, codigo: gerarCodigo(segredo) }, token);
  assert.equal(r.status, 200);
  assert.equal(usuario.totp_ativo, false);

  // De volta ao login simples
  r = await chamar('/login', { email: usuario.email, senha: SENHA });
  assert.ok(r.dados.token);
});

test('rotas de 2FA exigem login', async () => {
  const r = await chamar('/2fa/configurar', {});
  assert.equal(r.status, 401);
});

test('código com formato inválido é rejeitado na validação', async () => {
  const r = await chamar('/login', { email: usuario.email, senha: SENHA, codigo: '12ab' });
  assert.equal(r.status, 400);
});
