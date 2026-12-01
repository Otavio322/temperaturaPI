-- Verificação em duas etapas (TOTP / Google Authenticator).
-- Rode SOMENTE este arquivo no banco que já tem dados (NÃO use `npm run migrate`, que recria tudo do zero).
ALTER TABLE usuario
  ADD COLUMN totp_segredo_enc VARCHAR(255) NULL AFTER senha_hash,
  ADD COLUMN totp_ativo BOOLEAN NOT NULL DEFAULT FALSE AFTER totp_segredo_enc;
