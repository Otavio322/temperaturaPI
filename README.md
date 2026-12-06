# Climora — Backend e visão geral do sistema

Sistema de monitoramento de temperatura e umidade para propriedades agrícolas do Vale do São Francisco.
Sensores (ESP32 + DHT22) publicam no ThingSpeak; a API consulta os canais, grava o histórico no
MySQL, gera alertas quando a leitura sai da faixa ideal da fruta de cada setor e calcula previsões.
Um painel web consome a API.

Este repositório contém o **backend** (API, banco e rotina de previsão). O **front-end** fica em
um repositório à parte: [Climora-frontend](https://github.com/SabrinaBSilva/Climora-frontend).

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

### Backup
O banco está no plano gratuito (DEV) da Clever Cloud, que é voltado para testes e não tem backup automático.
Como o projeto é um protótipo, aceitamos esse risco por enquanto. Se precisarmos preservar o histórico, a
alternativa é gerar uma cópia manual com `mysqldump`. Em produção, o plano seria um dedicado, que inclui
backup diário com retenção de 7 dias, disponível no painel da Clever Cloud.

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
| `CORS_ORIGINS` | `http://localhost:5500` | URL exata do Netlify |
| Origem dos valores | arquivo `.env` (fora do Git) | variáveis do painel do Render |

## API

Autenticação: `Authorization: Bearer <token>` (JWT).

| Rota | Quem | Descrição |
|---|---|---|
| `GET /api/health` | público | Verificação de saúde (testa o banco; 503 se estiver fora) |
| `POST /api/autenticacao/registrar` | público | Cria conta `PRODUTOR` |
| `POST /api/autenticacao/login` | público | Retorna o token JWT |
| `GET /api/autenticacao/eu` | logado | Dados do usuário |
| `POST /api/autenticacao/trocar-senha` | logado | Troca de senha |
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

## Inteligência Artificial (previsão de temperatura +6h)

O módulo de Machine Learning está na pasta `ml/` e prevê a temperatura seis horas à frente de cada
sensor ativo, gravando o resultado em `previsao_temperatura`.

- **Técnica:** Machine Learning Supervisionado com `RandomForestRegressor` (Scikit-learn), 200 árvores e `random_state=42`.
- **Features:** temperatura e umidade atuais, temperaturas de 1, 2, 3, 6, 12 e 24 horas antes, média móvel de 6 horas, hora do dia e dia do ano.
- **Preparação:** `ml/limpeza.py` converte tipos, remove valores inválidos (temperatura fora de -40 a 85 °C, umidade fora de 0 a 100%), reorganiza em intervalos horários e interpola lacunas de até 3 horas.
- **Validação:** divisão temporal (80% treino, 20% teste), comparada com o baseline de persistência (última temperatura conhecida).
- **Base histórica:** Sensor 3 (`INMET_A329_CABROBO`, 4.211 leituras válidas, 01/01/2025 a 01/07/2025), usado como proxy para treino e validação e mantido inativo para não interferir na coleta em tempo real.

| Métrica (conjunto de teste, +6h) | Valor |
|---|---|
| MAE do Random Forest | 1,04 °C |
| MAE da persistência | 3,83 °C |
| Redução do erro | 2,79 °C |
| MAE no treino | 0,27 °C (overfitting moderado) |

| Arquivo | Função |
|---|---|
| `ml/limpeza.py` | Limpeza e organização dos dados |
| `ml/comum.py` | Conexão, carga dos dados e criação das features |
| `ml/treinar.py` | Treino manual (300 árvores) |
| `ml/prever.py` | Previsão com um modelo treinado |
| `ml/automatico.py` | Treino, avaliação e gravação das previsões |

**Como executar** (credenciais por variáveis de ambiente, nunca no código):

```bash
cd ml
pip install -r requirements.txt
export DB_HOST=... DB_PORT=... DB_USER=... DB_PASSWORD=... DB_NAME=...
python automatico.py
```

A rotina só gera previsão quando o sensor tem leituras recentes (`ML_MAX_MINUTOS_SEM_LEITURA`) e pelo menos
`ML_MIN_HORAS` registros horários válidos (padrão: 336). Em produção, o workflow `previsao.yml` a executa de hora em hora.
O resultado pode ser comparado com a temperatura real por `src/db/avaliar_previsoes.sql`.

**Estado da integração:** a previsão é gravada no banco do Climora. A rota da API e a exibição no painel
ainda não leem `previsao_temperatura` (próximo passo).

Documentação técnica completa: [`docs/DocumentacaoClimora.txt`](docs/DocumentacaoClimora.txt). Relatório de execução:
[`docs/RelatorioClimora.md`](docs/RelatorioClimora.md). Gráfico de validação:
[`docs/grafico_validacao_climora.png`](docs/grafico_validacao_climora.png). Base histórica usada como proxy:
[`docs/generatedBy_react-csv.csv`](docs/generatedBy_react-csv.csv). Prints de evidência: pasta [`docs/Evidencias/`](docs/Evidencias/).

## CI/CD

| Workflow | Quando roda | O que faz |
|---|---|---|
| `ci.yml` | a cada push e pull request | Instala dependências (`npm ci`), faz o build (`npm run build --if-present`) e roda `npm test` |
| `previsao.yml` | de hora em hora e manualmente | Treina o modelo e grava as previsões no banco (usa os secrets `DB_*`) |

- **Onde ver as execuções:** aba **Actions** do repositório no GitHub.
- **Deploy do backend:** o serviço do Render está ligado a este repositório e republica a cada push
  na `main` (Auto-Deploy ativo). A infraestrutura do serviço está descrita no `render.yaml`.
- **Deploy do front:** o Netlify republica a cada push na `main` do repositório do front.
- Em ambos, o deploy não é manual: ninguém envia arquivos nem clica em "publicar".

Secrets do GitHub usados: `DB_HOST`, `DB_PORT`, `DB_USER`, `DB_PASSWORD`, `DB_NAME`.

## Como refazer o deploy do zero

**1. Banco (Clever Cloud).** Crie um add-on MySQL e copie host, porta, usuário, senha e nome do banco.
Com esses valores no `.env` local, rode `npm run migrate` e depois `npm run seed`.

**2. Backend (Render).** Crie um **Web Service** ligado ao repositório, branch `main`:
- Build command: `npm ci`
- Start command: `npm start`
- Health check path: `/api/health`
- Variáveis: todas as obrigatórias da tabela acima, com `NODE_ENV=production`.

**3. Front (Netlify).** Importe o repositório do front, sem build command, com publish directory `.`.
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
- Senhas com bcrypt (custo 12) e política mínima de 10 caracteres com maiúscula, minúscula e número.
- Todo SQL é parametrizado; entrada validada com zod em modo estrito.
- Controle de acesso por perfil em cada rota e escopo de dados por `usuario_propriedade`.
- Cabeçalhos via Helmet; CORS fechado por padrão; limite de requisições por IP, mais rígido na autenticação.
- Dados sensíveis criptografados em repouso (AES-256-GCM) e conexão com o banco com TLS quando `DB_SSL=true`.
- **Menor privilégio:** a aplicação usa a credencial do banco do próprio add-on, restrita a esse banco
  (não é conta administradora do servidor). Cada perfil da aplicação só acessa o que precisa.

## Escalabilidade e limites atuais

- **Vertical:** aumentar o plano do Render e do banco no Clever Cloud (mais CPU e memória).
- **Horizontal:** possível no Render com mais instâncias, mas hoje o ThingSpeak é consultado por um
  agendador dentro do processo da API, e várias instâncias duplicariam a consulta. Antes de escalar, o
  agendador precisa sair da API (ex.: um worker único) ou ganhar uma trava compartilhada. O limite de
  requisições também fica em memória; com várias instâncias, precisaria de um store compartilhado (Redis).
- **Plano gratuito do Render:** o serviço hiberna depois de um tempo sem acesso, o que atrasa a primeira
  resposta e interrompe a coleta do ThingSpeak enquanto estiver dormindo.

## Custos

O Climora é, por enquanto, um protótipo acadêmico, então usamos os planos gratuitos de cada serviço.
Os valores abaixo vêm das páginas oficiais de preços consultadas em 05/12/2026 e podem mudar.

**Uso atual (protótipo): US$ 0 por mês.**

| Serviço | Plano usado | Custo mensal |
|---|---|---|
| Render (API) | Web Service gratuito, 512 MB de RAM | US$ 0 |
| Netlify (front-end) | Free, com 300 créditos | US$ 0 |
| Clever Cloud (MySQL) | DEV, gratuito, para testes | US$ 0 |
| ThingSpeak e GitHub Actions | Planos gratuitos | US$ 0 |

**Cenário com 10 vezes mais usuários.** Nesse cenário o sistema deixaria de ser um protótipo e alguns planos gratuitos não seriam mais adequados:

| Serviço | O que muda | Custo mensal estimado |
|---|---|---|
| Render | O plano gratuito tem limites de uso e deixa a API "dormindo" quando fica ociosa, o que interrompe a coleta do ThingSpeak. Seria preciso um plano pago, como o de menos de 1 CPU (512 MB) | US$ 7 (ou US$ 25 para 1 CPU e 2 GB, se a carga exigir) |
| Netlify | O front é estático e leve. Pode continuar no Free, mas com mais acessos o consumo de banda gasta os créditos (20 créditos por GB), e então valeria o plano Personal | US$ 0 a US$ 9 |
| Clever Cloud | O DEV é só para testes, com desempenho menor e sem backup. Em produção seria preciso um plano dedicado, que inclui backup diário com retenção de 7 dias | a confirmar no calculador de custos do site (cobrança por segundo, conforme o tamanho) |

Com isso, o custo total passaria de US$ 0 para algo na faixa de US$ 7 a US$ 34 por mês mais o plano dedicado do banco, cujo valor depende do tamanho escolhido e não foi fechado nesta etapa.

Fontes: [Render](https://render.com/pricing), [Netlify](https://www.netlify.com/pricing/) e [Clever Cloud](https://www.clever.cloud/pricing).

## Limitações e próximos passos

- Autenticação em dois fatores (TOTP, com QR code para Google Authenticator) ainda não implementada.
- Não há recuperação de senha por e-mail.
- O limite de requisições é em memória (veja Escalabilidade).
- **Dificuldades que enfrentamos:**
  - No Windows, as políticas de Controle de Aplicativo bloquearam extensões do SQLAlchemy (`_util_cy`). Por isso rodamos o módulo de ML no Google Colab, conectado direto ao banco da Clever Cloud, com as credenciais guardadas nos Colab Secrets.
  - Os sensores 1 e 2 ainda não têm histórico suficiente, então treinamos e validamos o modelo com uma base de apoio (INMET Cabrobó, Sensor 3).
  - Na checagem, os sensores 1 e 2 estavam sem leituras recentes, então ainda não há previsões vencidas para comparar com a temperatura real.
  - A previsão de +6h já é gravada no banco, mas ainda não aparece no painel.

## Arduino/ESP32

O firmware em `arduino/climora_esp32/` publica no ThingSpeak (`field1` = temperatura, `field2` = umidade)
e não fala com esta API diretamente. Preencha `WIFI_SSID`, `WIFI_PASS`, `CHANNEL_ID` e `WRITE_API_KEY`
no topo do arquivo.
