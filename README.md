# Climora — Backend e visão geral do sistema

Sistema de monitoramento de temperatura e umidade para propriedades agrícolas do Vale do São Francisco.
Sensores (ESP32 + DHT22) publicam no ThingSpeak; a API consulta os canais, grava o histórico no
MySQL, gera alertas quando a leitura sai da faixa ideal da fruta de cada setor e calcula previsões.
Um painel web consome a API.

Este repositório contém o **backend** (API, banco e rotina de previsão). O **front-end** fica em
um repositório à parte: https://github.com/SabrinaBSilva/Climora-frontend.
O conjunto do projeto (backend, front-end, pipeline e infraestrutura em código) está em
https://github.com/Otavio322/CloudAzurePI.

## Sistema publicado

| Parte | URL |
|---|---|
| Front-end (Netlify) | https://appclimora.netlify.app |
| API (Render) | https://temperaturapi.onrender.com |
| Verificação de saúde | https://temperaturapi.onrender.com/api/health |

## Nuvem: provedores e modelo de serviço

| Componente | Serviço | Modelo | Por que |
|---|---|---|---|
| Front-end | Netlify | PaaS (hospedagem estática com CDN e HTTPS) | Páginas estáticas, sem servidor para administrar; deploy a cada push |
| Backend | Render (Web Service, Node.js) | PaaS | A plataforma cuida do servidor, do HTTPS e do deploy; só entregamos o código |
| Banco de dados | Clever Cloud, MySQL gerenciado | PaaS (banco gerenciado) | O provedor mantém e atualiza o servidor MySQL |
| Sensores | ThingSpeak | SaaS | Serviço pronto que recebe as leituras do ESP32 |
| Código e pipeline | GitHub e GitHub Actions | SaaS | Versionamento, testes e rotina de previsão |
| Armazenamento de objetos | não utilizado | — | O sistema não recebe arquivos |

**Modelo de implantação: nuvem pública.** Todos os serviços são de provedores públicos, com planos
acessíveis a estudantes, e não há dado que exija ambiente privado ou híbrido. Nenhum componente
usa IaaS (não administramos máquinas virtuais).

## Arquitetura

```mermaid
flowchart LR
  ESP[ESP32 + DHT22] -->|HTTP| TS[ThingSpeak]
  TS -->|consulta a cada 20 s| API[API Node.js / Express<br/>Render]
  API -->|SQL com TLS| DB[(MySQL<br/>Clever Cloud)]
  USER[Navegador] -->|HTTPS| FRONT[Front-end<br/>Netlify]
  FRONT -->|HTTPS + JWT, CORS| API
  GH[GitHub Actions<br/>previsão de hora em hora] -->|Python + scikit-learn| DB
```

O backend consulta o ThingSpeak, grava em `leitura_climatica`, compara com a faixa ideal da fruta
do setor e grava em `alerta`. O front chama a API com um token JWT. Uma rotina em Python, executada pelo
GitHub Actions, treina o modelo e grava as previsões direto no banco.

## Banco de dados

O schema está em `src/db/schema.sql` (MySQL 8.0+), com 15 tabelas:

- **Acesso e auditoria:** `usuario`, `usuario_propriedade`, `log_auditoria`
- **Cadastro agrícola:** `propriedade`, `setor`, `fruta`, `sensor`
- **Medição e alertas:** `leitura_climatica`, `alerta`
- **Previsão:** `previsao_temperatura`, `previsao_colheita`, `configuracao_modelo_colheita`
- **Dados externos:** `mercado`, `climapi_coleta`, `climapi_ponto`

Pontos importantes:

- `leitura_climatica` tem `UNIQUE (id_sensor, medido_em)`, o que impede a mesma leitura do ThingSpeak
  de entrar duas vezes.
- Leituras fisicamente impossíveis são gravadas com `valida = FALSE` e ficam fora dos cálculos.
- `fruta` tem `CHECK` garantindo mínimo menor que máximo; a API também valida (zod), mas o banco é a
  garantia final.
- `usuario.perfil` aceita `PRODUTOR`, `ANALISTA` e `ADMIN`.
- `usuario` guarda o 2FA em `totp_segredo_enc` (segredo criptografado) e `totp_ativo`. Em um banco que já tem
  dados, aplique só `src/db/migracao_2fa.sql`; **nunca** rode `npm run migrate` em produção, pois ele recria tudo.

### Backup
O banco usa o **plano gratuito compartilhado (DEV)** do Clever Cloud. Segundo a documentação do provedor,
esse plano é destinado a testes e não tem backups nem SLA; os planos dedicados fazem backup diário com
retenção de 7 dias, baixável no painel. Portanto, **o sistema entregue não tem backup automático do banco**;
isso é uma limitação assumida.

## Perfis de acesso

| Perfil | O que pode fazer |
|---|---|
| `ADMIN` | Gerencia usuários, propriedades, frutas, setores e sensores; vê tudo; acessa relatórios e administração |
| `ANALISTA` | Vê previsões e dados das propriedades vinculadas; calibra pesos e limiares do modelo de previsão |
| `PRODUTOR` | Vê só as propriedades, sensores, leituras, alertas e previsões das propriedades vinculadas a ele |

O cadastro público (`/api/autenticacao/registrar`) sempre cria um `PRODUTOR`.

## Como rodar localmente (ambiente de desenvolvimento)

**1. Banco.** Suba um MySQL 8 (local, Docker ou serviço na nuvem).

**2. Configurar.**
```bash
npm install
cp .env.example .env
```
Preencha o `.env` (veja a tabela de variáveis abaixo). Gere os segredos com:
```bash
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```
Esse comando gera 64 caracteres hexadecimais: use um para `ENCRYPTION_KEY` e outro para `JWT_SECRET`.

**3. Criar o schema.** Atenção: recria o banco do zero, com os dados de exemplo.
```bash
npm run migrate
```

**4. Garantir um admin com senha real.** Preencha `ADMIN_EMAIL` e `ADMIN_PASSWORD` no `.env` e rode:
```bash
npm run seed
```

**5. Subir o servidor.**
```bash
npm run dev      # desenvolvimento (recarrega sozinho)
npm start        # produção
```
Sobe em `http://localhost:3000`. Para o front local conversar com a API, coloque a origem dele em
`CORS_ORIGINS` (ex.: `http://localhost:5500`).

**6. Testes.**
```bash
npm test
npm run test:coverage
```
Os testes ficam em `tests/unit/` e não precisam de banco, mas o `env.js` valida as variáveis ao
carregar: defina valores de teste (`DB_USER`, `JWT_SECRET`, `ENCRYPTION_KEY`) ou use um `.env`.

## Variáveis de ambiente

Sem valores reais aqui. O modelo está em `.env.example`; em produção os valores ficam no painel do
Render e nos secrets do GitHub, nunca no código.

| Variável | Obrigatória | Para que serve |
|---|---|---|
| `NODE_ENV` | sim | `development`, `production` ou `test` |
| `PORT` | não | Porta do servidor (padrão 3000; o Render define sozinho) |
| `DB_HOST`, `DB_PORT`, `DB_USER`, `DB_PASSWORD`, `DB_NAME` | sim | Conexão com o MySQL |
| `DB_SSL` | não | `true` quando o banco exige TLS |
| `DB_POOL_SIZE` | não | Tamanho do pool de conexões |
| `JWT_SECRET` | sim | Assina os tokens; mínimo de 32 caracteres |
| `JWT_EXPIRES_IN` | não | Validade do token (padrão `2h`) |
| `ENCRYPTION_KEY` | sim | Chave AES-256-GCM para dados sensíveis; exatamente 64 caracteres hexadecimais |
| `CORS_ORIGINS` | sim em produção | Origens do front autorizadas, separadas por vírgula |
| `ALLOW_PUBLIC_REGISTER` | não | Liga ou desliga o cadastro público |
| `THINGSPEAK_POLL_INTERVAL_MS`, `THINGSPEAK_BASE_URL`, `THINGSPEAK_SIMULATE_SEM_CANAL` | não | Consulta ao ThingSpeak |
| `SENSOR_OFFLINE_APOS_MIN` | não | Minutos sem leitura até gerar alerta de sensor offline |
| `ENABLE_SCHEDULERS` | não | Liga ou desliga os agendadores internos |
| `MARKET_SIMULATE`, `MARKET_POLL_INTERVAL_MS` | não | Dados de mercado |
| `ADMIN_NAME`, `ADMIN_EMAIL`, `ADMIN_PASSWORD` | só no `seed` | Criação do administrador |

### Desenvolvimento e produção

| | Desenvolvimento | Produção |
|---|---|---|
| Onde | máquina local | Render |
| Banco | MySQL local | MySQL no Clever Cloud |
| `NODE_ENV` | `development` | `production` |
| `DB_SSL` | `false` | conforme o banco |
| `CORS_ORIGINS` | `http://localhost:5500` | `https://appclimora.netlify.app` |
| Origem dos valores | arquivo `.env` (fora do Git) | variáveis do painel do Render |

## API

Autenticação: `Authorization: Bearer <token>` (JWT).

| Rota | Quem | Descrição |
|---|---|---|
| `GET /api/health` | público | Verificação de saúde (testa o banco; 503 se estiver fora) |
| `POST /api/autenticacao/registrar` | público | Cria conta `PRODUTOR` |
| `POST /api/autenticacao/login` | público | Retorna o token JWT; se a conta usa 2FA e o `codigo` não veio, retorna `{ "requer2fa": true }` sem token |
| `GET /api/autenticacao/eu` | logado | Dados do usuário |
| `POST /api/autenticacao/trocar-senha` | logado | Troca de senha |
| `POST /api/autenticacao/2fa/configurar` | logado | Gera o segredo e o QR code do 2FA (ainda não ativa) |
| `POST /api/autenticacao/2fa/ativar` | logado | Confirma o código de 6 dígitos e ativa o 2FA |
| `POST /api/autenticacao/2fa/desativar` | logado | Desativa o 2FA (exige senha e código) |
| `/api/usuarios` | admin | Gestão de usuários |
| `/api/propriedades`, `/api/setores`, `/api/sensores`, `/api/frutas` | logado (escopo por perfil); escrita só admin | Cadastros |
| `POST /api/sensores/:id/consultar-agora` | admin | Consulta o ThingSpeak na hora |
| `GET /api/leituras/:idSensor` | logado (escopo) | Histórico climático |
| `GET /api/painel` | logado (escopo) | Última leitura de cada sensor e situação |
| `GET /api/alertas`, `PATCH /api/alertas/:id/lido` | logado (escopo) | Alertas |
| `GET /api/mercado`, `POST /api/mercado`, `POST /api/mercado/ingest-now` | logado; escrita só admin | Dados de mercado |
| `GET/POST /api/previsoes`, `GET /api/previsoes/historico` | logado | Previsões |
| `GET/PUT /api/previsoes/configuracao` | analista e admin | Calibração do modelo |
| `/api/relatorios/seguranca`, `/qualidade`, `/qualidade/junit` | admin | Relatórios |
| `GET /api/lgpd/me/data`, `DELETE /api/lgpd/me` | logado | Exportar e excluir os próprios dados |

## CI/CD

| Workflow | Quando roda | O que faz |
|---|---|---|
| `ci.yml` | a cada push e pull request | Instala dependências (`npm ci`), faz o build (`npm run build --if-present`) e roda `npm test` |
| `previsao.yml` | de hora em hora e manualmente | Treina o modelo e grava as previsões no banco (usa os secrets `DB_*`) |

- **Onde ver as execuções:** aba **Actions** do repositório no GitHub.
- **Deploy do backend:** o serviço do Render está ligado a este repositório e republica a cada push
  na `main` (Auto-Deploy ativo). A infraestrutura do serviço está descrita no `render.yaml`.
- **Deploy do front:** o Netlify republica a cada push na `main` do repositório do front.
- O pipeline completo (CI do backend, do front e da infraestrutura, e o deploy automático pelo `deploy.yml`)
  está no repositório conjunto: https://github.com/Otavio322/CloudAzurePI.
- Em ambos, o deploy não é manual: ninguém envia arquivos nem clica em "publicar".

Secrets do GitHub usados: `DB_HOST`, `DB_PORT`, `DB_USER`, `DB_PASSWORD`, `DB_NAME`.

## Como refazer o deploy do zero

**1. Banco (Clever Cloud).** Crie um add-on MySQL e copie host, porta, usuário, senha e nome do banco.
Com esses valores no `.env` local, rode `npm run migrate` e depois `npm run seed`.
Em um banco que **já tem dados**, não use o `migrate` (ele recria tudo): aplique só o `src/db/migracao_2fa.sql`.

**2. Backend (Render).** Crie um **Web Service** ligado ao repositório, branch `main`:
- Build command: `npm ci`
- Start command: `npm start`
- Health check path: `/api/health`
- Variáveis: todas as obrigatórias da tabela acima, com `NODE_ENV=production`.

**3. Front (Netlify).** Importe o repositório do front, sem build command. A pasta publicada (`Climora-frontend/Climora-frontend-main`)
vem do `netlify.toml` do repositório do front.
Depois coloque a URL gerada em `CORS_ORIGINS` no Render e reinicie o serviço.

**4. Previsão.** Cadastre os secrets `DB_*` no GitHub e ligue o cron do `previsao.yml`.

## Logs e verificação de saúde

- **Logs da API em produção:** painel do Render, serviço, aba **Logs** (tempo real). Requisições lentas
  são registradas conforme `SLOW_REQUEST_MS`.
- **Logs do deploy do front:** painel do Netlify, aba **Deploys**.
- **Logs do pipeline:** aba **Actions** no GitHub.
- **Saúde:** `GET /api/health` responde `200` com `{"ok": true, "banco": "ok"}` ou `503` se o banco
  estiver indisponível. O Render usa essa rota como *health check* do serviço.

## Segurança

- **Segredos fora do código:** senhas, `JWT_SECRET` e `ENCRYPTION_KEY` ficam em variáveis do Render e
  em secrets do GitHub. O repositório só tem o `.env.example`, sem valores reais, e o `.gitignore` bloqueia o `.env`.
- **Verificação em duas etapas (2FA):** TOTP (RFC 6238) compatível com o Google Authenticator. O segredo é
  criptografado em repouso (AES-256-GCM) e nunca volta pela API; o código vale 30 s (com tolerância de um passo)
  e é comparado em tempo constante. É opcional por usuário.
- Senhas com bcrypt (custo 12) e política mínima de 10 caracteres com maiúscula, minúscula e número.
- Todo SQL é parametrizado; entrada validada com zod em modo estrito.
- Controle de acesso por perfil em cada rota e escopo de dados por `usuario_propriedade`.
- Cabeçalhos via Helmet; CORS fechado por padrão; limite de requisições por IP, mais rígido na autenticação.
- Dados sensíveis criptografados em repouso (AES-256-GCM) e conexão com o banco com TLS quando `DB_SSL=true`.
- **Menor privilégio:** a aplicação usa a credencial do banco do próprio add-on, restrita a esse banco
  (não é conta administradora do servidor). O Clever Cloud só permite o dono do banco e usuários somente
  leitura, então não há como ter um usuário de escrita com permissões reduzidas nesse provedor. Cada perfil da
  aplicação só acessa o que precisa.

## Escalabilidade e limites atuais

- **Vertical:** aumentar o plano do Render e do banco no Clever Cloud (mais CPU e memória).
- **Horizontal:** possível no Render com mais instâncias, mas hoje o ThingSpeak é consultado por um
  agendador dentro do processo da API, e várias instâncias duplicariam a consulta. Antes de escalar, o
  agendador precisa sair da API (ex.: um worker único) ou ganhar uma trava compartilhada. O limite de
  requisições também fica em memória; com várias instâncias, precisaria de um store compartilhado (Redis).
- **Plano gratuito do Render:** o serviço hiberna depois de um tempo sem acesso, o que atrasa a primeira
  resposta e interrompe a coleta do ThingSpeak enquanto estiver dormindo.

## Custos

Valores em dólar, conforme as páginas oficiais dos provedores consultadas em 01/12/2026. São **estimativas**.
*Uso atual:* 20 usuários, 10 sensores (uma leitura a cada 20 s) e até 10 deploys do front por mês.
*Cenário 10 vezes maior:* 200 usuários e 100 sensores.

| Componente | Cenário 1: uso atual | Cenário 2: 10 vezes mais usuários |
|---|---|---|
| Render (API) | **Free: US$ 0** (hiberna após 15 min sem acesso; sempre ligada: Starter, US$ 7) | **Standard: US$ 25** (2 GB de RAM, 1 vCPU) |
| Netlify (front) | **Free: US$ 0** (300 créditos/mês; uso estimado de uns 160) | **Personal: US$ 9** (1.000 créditos) |
| Clever Cloud (MySQL) | **Plano DEV: gratuito** (para testes, sem backup nem SLA) | **Plano dedicado, a partir do XS: [CONFIRMAR o valor no Price Estimator do Clever Cloud]** |
| **Total** | **US$ 0** (US$ 7 com a API sempre ligada) | **US$ 34 + valor do MySQL dedicado** |

No Netlify, cada deploy de produção consome 15 créditos, somados a 20 por GB de tráfego e 2 por 10.000
requisições. Com 100 sensores o banco cresce uns 2 GB por mês, então o cenário 2 exige um plano dedicado com
disco suficiente ou uma política de retenção. A análise completa está no relatório técnico.

## Limitações e próximos passos

- O 2FA não tem códigos de recuperação nem bloqueio de reuso do mesmo código dentro da janela de 30 s. Se um
  usuário perder o celular, o administrador zera o 2FA no banco:
  `UPDATE usuario SET totp_ativo = FALSE, totp_segredo_enc = NULL WHERE email = '...';`.
- O banco gratuito (DEV) não tem backup automático; migrar para um plano dedicado é um próximo passo.
- Não há recuperação de senha por e-mail.
- O limite de requisições é em memória (veja *Escalabilidade*).
- As dificuldades enfrentadas e como foram resolvidas estão no relatório técnico.

## Arduino/ESP32

O firmware em `arduino/climora_esp32/` publica no ThingSpeak (`field1` = temperatura, `field2` = umidade)
e não fala com esta API diretamente. Preencha `WIFI_SSID`, `WIFI_PASS`, `CHANNEL_ID` e `WRITE_API_KEY`
no topo do arquivo.

## Equipe

**Equipe Climora** — Projeto Integrador de Computação em Nuvem, curso de Análise e Desenvolvimento de Sistemas (SENAC, Recife).

| Integrante | Funções |
|---|---|
| Arlane | Banco de dados e testes |
| Daniel Cabral | Relatórios, front-end e Arduino |
| Dayane Oliveira | Banco de dados e testes |
| Ian Gabriel | Relatórios, front-end e Arduino |
| Otavio Augusto | Todo o backend e algumas atualizações do front-end |
| Sabrina Beatriz | Relatórios, front-end, testes e Arduino |
