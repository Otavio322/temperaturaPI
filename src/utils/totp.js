const crypto = require('crypto');

// TOTP (RFC 6238) com HMAC-SHA1, 6 dígitos e passo de 30 s: é o que o Google Authenticator usa.
const ALFABETO = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
const PASSO_SEGUNDOS = 30;
const DIGITOS = 6;

function base32Codificar(buffer) {
  let bits = 0;
  let valor = 0;
  let saida = '';
  for (const byte of buffer) {
    valor = (valor << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      saida += ALFABETO[(valor >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) saida += ALFABETO[(valor << (5 - bits)) & 31];
  return saida;
}

function base32Decodificar(texto) {
  const limpo = String(texto).replace(/=+$/, '').replace(/\s+/g, '').toUpperCase();
  let bits = 0;
  let valor = 0;
  const bytes = [];
  for (const caractere of limpo) {
    const indice = ALFABETO.indexOf(caractere);
    if (indice === -1) throw new Error('Segredo base32 inválido');
    valor = (valor << 5) | indice;
    bits += 5;
    if (bits >= 8) {
      bytes.push((valor >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  return Buffer.from(bytes);
}

function gerarSegredo(bytes = 20) {
  return base32Codificar(crypto.randomBytes(bytes));
}

function hotp(segredo, contador) {
  const mensagem = Buffer.alloc(8);
  mensagem.writeBigUInt64BE(BigInt(contador));
  const hmac = crypto.createHmac('sha1', segredo).update(mensagem).digest();
  const deslocamento = hmac[hmac.length - 1] & 0x0f;
  const binario =
    ((hmac[deslocamento] & 0x7f) << 24) |
    (hmac[deslocamento + 1] << 16) |
    (hmac[deslocamento + 2] << 8) |
    hmac[deslocamento + 3];
  return String(binario % 10 ** DIGITOS).padStart(DIGITOS, '0');
}

function gerarCodigo(segredoBase32, agora = Date.now()) {
  const contador = Math.floor(agora / 1000 / PASSO_SEGUNDOS);
  return hotp(base32Decodificar(segredoBase32), contador);
}

// `janela` = quantos passos de 30 s para trás e para frente ainda são aceitos (tolera relógio atrasado).
function verificarCodigo(segredoBase32, codigo, { agora = Date.now(), janela = 1 } = {}) {
  if (!segredoBase32 || !/^\d{6}$/.test(String(codigo))) return false;
  const segredo = base32Decodificar(segredoBase32);
  const contador = Math.floor(agora / 1000 / PASSO_SEGUNDOS);
  const recebido = Buffer.from(String(codigo));
  let valido = false;
  for (let desvio = -janela; desvio <= janela; desvio++) {
    const esperado = Buffer.from(hotp(segredo, contador + desvio));
    if (crypto.timingSafeEqual(esperado, recebido)) valido = true;
  }
  return valido;
}

function urlOtpauth({ segredo, email, emissor = 'Climora' }) {
  const rotulo = encodeURIComponent(`${emissor}:${email}`);
  return (
    `otpauth://totp/${rotulo}?secret=${segredo}` +
    `&issuer=${encodeURIComponent(emissor)}&algorithm=SHA1&digits=${DIGITOS}&period=${PASSO_SEGUNDOS}`
  );
}

module.exports = { gerarSegredo, gerarCodigo, verificarCodigo, urlOtpauth, base32Codificar, base32Decodificar };
