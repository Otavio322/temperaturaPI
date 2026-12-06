# Relatório Técnico — Pipeline de Machine Learning (Climora 2AV)

**Equipe:** Equipe Climora
**Integrantes:** Arlane, Daniel Cabral, Dayane Oliveira, Ian Gabriel, Otávio Augusto e Sabrina Beatriz

**Sistema publicado:**

| Parte | URL |
|---|---|
| Front-end (Netlify) | https://appclimora.netlify.app |
| API (Render) | https://temperaturapi.onrender.com |

**Data de geração:** 05/12/2026 22:57

---

## 1. Objetivo e Arquitetura
Integração do módulo de Machine Learning do projeto **Climora** ao banco de dados remoto **MySQL (Clever Cloud)** para previsão de temperatura no horizonte de **+6 horas**, utilizando Python (`pandas`, `scikit-learn`, `SQLAlchemy`, `PyMySQL`).

---

## 2. Auditoria da Base de Dados (`leitura_climatica`)
Verificação dos registros válidos (`valida = TRUE`) disponíveis na base remota:

- **Sensor 1:** 2660 leituras válidas (período: `2026-09-25 14:43:38` até `2026-11-25 13:04:58`)
- **Sensor 2:** 3387 leituras válidas (período: `2026-10-01 08:00:00` até `2026-12-04 13:34:22`)
- **Sensor 3:** 4211 leituras válidas (período: `2025-01-01 00:00:00` até `2025-07-01 23:00:00`)

> **Nota sobre dados históricos:** O Sensor 3 (`INMET_A329_CABROBO`, 4.211 registros válidos entre `2025-01-01` e `2025-07-01`) foi utilizado como base histórica proxy para treino e validação temporal do modelo, permanecendo inativo para não interferir na rotina de coleta em tempo real.

---

## 3. Treinamento e Desempenho do Modelo (+6h)
Avaliação comparativa utilizando divisão temporal sobre a série histórica:
- **Modelo selecionado:** `RandomForestRegressor` (horizonte `+6h`)
- **MAE do Random Forest:** **1,04 °C**
- **MAE do Baseline (Persistência):** **3,83 °C**
- **MAE de treino / teste do Random Forest:** **0,27 °C** / **1,04 °C** (overfitting moderado; o erro de teste segue muito abaixo da persistência).
- **Ganho de precisão:** Redução de **2,79 °C** no erro médio absoluto em relação à persistência simples.

> **Nota sobre o gráfico de validação:** O arquivo `grafico_validacao_climora.png` plota apenas uma janela do conjunto de teste (final de junho a 01/07/2025), na qual o MAE é de **1,12 °C** (Random Forest) contra **3,82 °C** (persistência). Os valores de **1,04 °C** e **3,83 °C** deste relatório referem-se ao conjunto de teste completo. A pequena diferença numérica decorre apenas do recorte plotado; a conclusão é a mesma nos dois casos.

---

## 4. Execução Automatizada (`automatico.py`) e Ambiente
- **Contingência de ambiente:** No ambiente local Windows, políticas de Controle de Aplicativo bloquearam o carregamento de extensões Cython/DLL (`_util_cy`) do SQLAlchemy. A execução foi migrada com sucesso para o **Google Colab** utilizando variáveis de ambiente via *Colab Secrets*.
- **Status da rotina automática:** O script `automatico.py` conectou-se corretamente à Clever Cloud, validou dependências e auditou a janela de recência dos sensores ativos (`sensor 1` e `sensor 2`), identificando ausência de leituras recentes dentro da janela operacional para geração de novas previsões em tempo real.

---

## 5. Validação Previsão vs. Temperatura Real (`avaliar_previsoes.sql`)
Execução das consultas de cruzamento entre `previsao_temperatura` e médias horárias de `leitura_climatica`:
- `0` previsões com `temperatura_real` preenchida até o momento (`avaliar_previsoes.sql` executado sem registros vencidos pendentes).
