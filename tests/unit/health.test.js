process.env.NODE_ENV = 'test';
process.env.DB_USER = process.env.DB_USER || 'teste';
process.env.JWT_SECRET = process.env.JWT_SECRET || 'x'.repeat(40);
process.env.ENCRYPTION_KEY = process.env.ENCRYPTION_KEY || 'a'.repeat(64);

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');

const { pool } = require('../../src/config/db');
const app = require('../../src/app');

let servidor;
let url;
before(async () => {
  await new Promise((ok) => { servidor = app.listen(0, '127.0.0.1', ok); });
  url = `http://127.0.0.1:${servidor.address().port}/api/health`;
});
after(() => servidor.close());

test('/api/health responde 200 quando o banco responde', async () => {
  pool.query = async () => [[{ 1: 1 }]];
  const resposta = await fetch(url);
  const corpo = await resposta.json();
  assert.equal(resposta.status, 200);
  assert.equal(corpo.ok, true);
  assert.equal(corpo.banco, 'ok');
});

test('/api/health responde 503 quando o banco está fora, sem vazar detalhes do erro', async () => {
  pool.query = async () => { throw new Error('ECONNREFUSED 10.0.0.5:3306 senha=segredo'); };
  const resposta = await fetch(url);
  const texto = await resposta.text();
  assert.equal(resposta.status, 503);
  assert.equal(JSON.parse(texto).banco, 'indisponivel');
  assert.equal(texto.includes('ECONNREFUSED'), false);
  assert.equal(texto.includes('segredo'), false);
});