const router = require('express').Router();
const bcrypt = require('bcryptjs');
const usuariosRepo = require('../repositorios/usuarios');
const schemas = require('../validators');
const { validar } = require('../middleware/validate');
const { autenticar } = require('../middleware/auth');
const { limitadorAutenticacao } = require('../middleware/rateLimit');
const { assincrono, ErroHttp } = require('../utils/httpError');
const { assinarToken } = require('../utils/token');
const env = require('../config/env');
const QRCode = require('qrcode');
const { encrypt, decrypt } = require('../config/crypto');
const { gerarSegredo, verificarCodigo, urlOtpauth } = require('../utils/totp');

const HASH_FALSO = bcrypt.hashSync('senha-falsa-Xx123456', 10); 

router.post('/registrar', limitadorAutenticacao, validar(schemas.registrar), assincrono(async (req, res) => {
  if (!env.permiteCadastroPublico) throw new ErroHttp(403, 'Cadastro público desativado. Peça a um administrador.');
  const { nome, email, cnpj, senha } = req.body;
  if (await usuariosRepo.emailEmUso(email)) throw new ErroHttp(409, 'Já existe uma conta com esse e-mail');
  const senhaHash = await bcrypt.hash(senha, 12);
  const usuario = await usuariosRepo.criar({ nome, email, cnpj, senhaHash, perfil: 'PRODUTOR' });
  res.status(201).json({ token: assinarToken(usuario), usuario });
}));

router.post('/login', limitadorAutenticacao, validar(schemas.login), assincrono(async (req, res) => {
  const { email, senha, codigo } = req.body;
  const usuario = await usuariosRepo.buscarPorEmailComSenha(email);
  const senhaOk = await bcrypt.compare(senha, usuario ? usuario.senha_hash : HASH_FALSO);
  if (!usuario || !senhaOk || !usuario.ativo) throw new ErroHttp(401, 'E-mail ou senha incorretos');

  
  if (usuario.totp_ativo) {
    if (!codigo) return res.json({ requer2fa: true });
    const registro = await usuariosRepo.buscarSegredoTotp(usuario.id_usuario);
    const segredo = registro && registro.totp_segredo_enc ? decrypt(registro.totp_segredo_enc) : null;
    if (!verificarCodigo(segredo, codigo)) throw new ErroHttp(401, 'Código de verificação incorreto');
  }

  await usuariosRepo.registrarLogin(usuario.id_usuario);
  delete usuario.senha_hash;
  res.json({ token: assinarToken(usuario), usuario });
}));

router.get('/eu', autenticar, (req, res) => res.json({ usuario: req.usuario }));

router.post('/trocar-senha', autenticar, validar(schemas.trocarSenha), assincrono(async (req, res) => {
  const comSenha = await usuariosRepo.buscarPorEmailComSenha(req.usuario.email);
  if (!(await bcrypt.compare(req.body.senhaAtual, comSenha.senha_hash))) throw new ErroHttp(400, 'Senha atual incorreta');
  const novoHash = await bcrypt.hash(req.body.novaSenha, 12);
  await usuariosRepo.atualizarSenha(req.usuario.id_usuario, novoHash);
  res.json({ token: assinarToken(req.usuario), usuario: req.usuario });
}));


router.post('/2fa/configurar', limitadorAutenticacao, autenticar, assincrono(async (req, res) => {
  const atual = await usuariosRepo.buscarSegredoTotp(req.usuario.id_usuario);
  if (atual && atual.totp_ativo) throw new ErroHttp(409, 'A verificação em duas etapas já está ativa');
  const segredo = gerarSegredo();
  await usuariosRepo.salvarSegredoTotp(req.usuario.id_usuario, encrypt(segredo));
  const otpauthUrl = urlOtpauth({ segredo, email: req.usuario.email });
  const qrcode = await QRCode.toDataURL(otpauthUrl);
  res.json({ segredo, otpauthUrl, qrcode });
}));


router.post('/2fa/ativar', limitadorAutenticacao, autenticar, validar(schemas.codigo2fa), assincrono(async (req, res) => {
  const registro = await usuariosRepo.buscarSegredoTotp(req.usuario.id_usuario);
  if (!registro || !registro.totp_segredo_enc) throw new ErroHttp(400, 'Gere o QR code antes de ativar');
  if (registro.totp_ativo) throw new ErroHttp(409, 'A verificação em duas etapas já está ativa');
  if (!verificarCodigo(decrypt(registro.totp_segredo_enc), req.body.codigo)) {
    throw new ErroHttp(400, 'Código incorreto. Confira o horário do celular e tente de novo');
  }
  await usuariosRepo.ativarTotp(req.usuario.id_usuario);
  res.json({ ativo: true });
}));


router.post('/2fa/desativar', limitadorAutenticacao, autenticar, validar(schemas.desativar2fa), assincrono(async (req, res) => {
  const comSenha = await usuariosRepo.buscarPorEmailComSenha(req.usuario.email);
  if (!(await bcrypt.compare(req.body.senha, comSenha.senha_hash))) throw new ErroHttp(400, 'Senha incorreta');
  const registro = await usuariosRepo.buscarSegredoTotp(req.usuario.id_usuario);
  if (!registro || !registro.totp_ativo) throw new ErroHttp(400, 'A verificação em duas etapas não está ativa');
  if (!verificarCodigo(decrypt(registro.totp_segredo_enc), req.body.codigo)) throw new ErroHttp(400, 'Código incorreto');
  await usuariosRepo.desativarTotp(req.usuario.id_usuario);
  res.json({ ativo: false });
}));

module.exports = router;
