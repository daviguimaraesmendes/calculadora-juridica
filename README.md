# Calculadora Jurídica – Atualização de Créditos

Aplicação web estática hospedada no GitHub Pages para atualização monetária, juros, multas processuais e honorários advocatícios, com atualização diária automática dos índices oficiais do Banco Central do Brasil (SGS) e do IBGE.

## Acesso em produção

`https://daviguimaraesmendes.github.io/calculadora-juridica/`

## Funcionalidades

- **Duas formas de começar**: ao entrar, a calculadora pergunta se o cálculo será feito **com IA** ou **manualmente** (a versão de sempre, com as abas). O botão "Preencher com IA", no topo, abre o assistente a qualquer momento.
- **Preenchimento com IA a partir do PDF do processo**: o PDF (um ou vários) é convertido em texto **no próprio navegador**, com remoção dos rodapés do PJe. Nos processos longos, a seleção automática marca a capa, a inicial e as páginas com sentença, acórdão, planilhas, citação, trânsito, honorários e pagamentos, e a pessoa ajusta as páginas antes do envio. Há a opção de ocultar CPF, CNPJ, e-mails e telefones. Duas formas de envio:
  - **Com a própria chave** (Google Gemini, com plano gratuito; OpenRouter, com modelos gratuitos; ou qualquer API compatível com OpenAI, como Groq, DeepSeek ou Ollama local). A chave fica só no navegador e vai direto ao provedor, sem servidor intermediário. A tela traz o passo a passo para obter a chave.
  - **Sem chave**: a calculadora monta o prompt para copiar ou baixar em `.md`, a pessoa o envia no chat de sua preferência (ChatGPT, Claude, Gemini…) e cola a resposta de volta. Para PDF digitalizado, há a opção de anexar o PDF no chat e enviar o prompt sem o texto.

  A IA devolve um JSON com os dados de entrada: processo, datas, partes, parcelas com valores nominais e termo inicial dos juros, regime (escolhido entre os presets ou montado para a Fazenda Pública com o devedor e a data de expedição), multa do art. 523 e honorários, além de Fazenda Pública. Cada item vem com a página e o trecho de origem. Na tela de revisão, cada item é marcado ou desmarcado, aparecem os alertas da IA e as incoerências detectadas pela calculadora, e escolhe-se entre criar um cálculo novo ou acrescentar ao atual. **A IA não calcula nada**: a conta continua no motor da calculadora, com os índices oficiais.
- **Identificação do processo, partes e responsável pelo cálculo**: número CNJ, juízo, fase, múltiplos exequentes/executados, marcos temporais e responsável técnico (nome, qualificação, registro, organização, contato), com perfil reutilizável salvo apenas no navegador.
- **Regimes de correção e juros totalmente configuráveis**: presets prontos (Tema 1368 STJ, transição da Lei nº 14.905/2024, Fazenda Pública antes e depois da expedição do requisitório (EC nº 113/2021 e EC nº 136/2025), SELIC pura, IGP-M + 1% a.m., correção pura por INPC, IPCA-E ou IPCA) e montagem livre de faixas temporais com qualquer índice oficial, taxa fixa (mensal ou anual) ou série personalizada, como correção ou como juros; percentual da série de juros; juros simples ou compostos; compensatórios; SELIC com acumulação simples ou composta, incidência sobre o principal ou sobre o valor consolidado e correção diversa antes do termo inicial dos juros; teto pela SELIC do período (o que for menor, na forma da EC nº 136/2025), com a comparação registrada no demonstrativo; mês cheio (com escolha de aplicar o índice do mês inicial e do mês final) ou pro rata die.
- **Séries personalizadas**: criação de índices próprios do caso (tabela do tribunal, índice contratual, taxa pactuada variável), edição mês a mês, colagem, taxa constante em intervalo, cópia editável de série oficial e importação de planilha/PDF (variação mensal ou número-índice).
- **Inclusão de parcelas**: lançamento individual, séries periódicas em lote, colagem de planilha e **importação de arquivos Excel (.xlsx/.xls/.ods/.csv) e PDF de cálculo** (PJe-Calc, contadorias, parte contrária) com detecção automática de colunas e prévia editável.
- **Abatimentos e pagamentos parciais**: lançados na categoria "Abatimento / Pagamento Parcial", com dois métodos de dedução: atualização em paralelo (débito e pagamentos atualizados até a data-base e subtraídos) ou imputação na data de cada pagamento (arts. 354 e 355 do CC – primeiro nos juros vencidos, depois no capital, das parcelas mais antigas para as mais recentes; juros vencidos não pagos seguem só com correção; na SELIC englobada, a SELIC acumulada conta como juros), com quadro de imputação no demonstrativo e no Excel.
- **Valores no padrão brasileiro**: todos os campos numéricos aceitam 2.179,98, 2179,98, R$ 2.179,98 ou 2179.98.
- **Valores anteriores ao Real**: conversão automática da moeda da época (Cr$, NCr$, Cz$, NCz$, CR$) pelas paridades oficiais.
- **Multas processuais e honorários**: presets do CPC (arts. 77, § 2º, 81, 523, § 1º, 774, 1.021, § 4º, e 1.026, § 2º), base no valor da causa atualizado desde o ajuizamento pelo índice escolhido (ou pelo regime padrão, sem juros), opção de a multa integrar a base dos honorários sucumbenciais e múltiplas verbas honorárias com rateio entre partes (art. 85, § 14, CPC).
- **Destaque de honorários contratuais (art. 22, § 4º, da Lei 8.906/1994)**: um ou mais titulares (advogado ou escritório, CPF/CNPJ e percentual). Por padrão, o destaque incide sobre todo o crédito do exequente (saldo líquido + multas); opcionalmente, só sobre as verbas marcadas (abatimentos marcados entram negativos). O resumo mostra a repartição do crédito e o valor líquido ao exequente, sem alterar o total do débito.
- **Fazenda Pública – informações fiscais e de RRA**: opção ativável para indicar no cálculo e no demonstrativo (tela, PDF, Excel e CSV) se a verba é remuneratória ou indenizatória, se tem caráter alimentar (art. 100, § 1º, da CF), se há recolhimento de IR, se está sujeita à tributação por RRA (art. 12-A da Lei nº 7.713/1988) e a quantidade de meses de RRA, apurada automaticamente pelas competências distintas das parcelas tributáveis (com soma automática de 1 competência anual para o 13º salário / abono anual, filtro opcional de anos-calendário anteriores à data-base e possibilidade de ajuste manual).
- **Demonstrativo modular e exportação controlada**: ordem padrão dados gerais → critérios de atualização → resumo consolidado (sem quebra de página, pronto para recorte na petição) → demonstração analítica em nova página, com reordenação livre pelo usuário entre os quatro blocos (refletida na tela, no PDF, no Excel e no CSV) e numeração automática. PDF (impressão), Excel (.xlsx com abas Resumo, Parcelas, Multas e Honorários, Imputação e Auditoria) e CSV. O usuário escolhe exatamente o que sai no arquivo (responsável, registro, contato, assinatura, processo, partes, documentos, notas, critérios, auditoria, rodapé), com atalhos "Completo", "Sem dados do responsável" e "Anônimo". O título do PDF e os metadados do Excel não carregam autoria.
- **Identificador do cálculo (à moda do PROJEF)**: cada cálculo novo recebe um identificador de 16 caracteres (ex.: `7KQ2-M9XD-4TPA-3VRH`). Salvo na nuvem, o cálculo reabre em qualquer computador pelo identificador ou pelo link `…/calculadora-juridica/#c=<identificador>`, que pode sair impresso no demonstrativo para conferência pelo juízo. A cópia fica no ramo `calculos` deste repositório, cifrada com AES-GCM 256 por chave derivada do próprio identificador: o arquivo público é ilegível sem ele. Abrir não exige login; gravar exige token do GitHub com permissão `Contents: Read and write` no repositório, guardado só no navegador. Versões salvas são imutáveis: quem abre um cálculo pelo identificador (inclusive o próprio autor) recebe uma cópia com identificador novo, que registra o cálculo de origem ("Elaborado a partir do cálculo …") e pode ser corrigida e salva sem tocar no original; e alterar um cálculo já salvo e salvar de novo gera nova versão, com novo identificador, mantendo a anterior intacta. Se o demonstrativo for exportado com o identificador marcado, a versão atual é salva antes, para que o link abra exatamente o que foi impresso.
- **Portabilidade**: `.json` (com opção de remover responsável, partes e dados do processo) e sincronização opcional via GitHub Gist privado.

## Cálculo trabalhista (`/trabalhista/`)

Módulo separado da calculadora cível, nos termos do PJe-Calc, que é o padrão da Justiça do Trabalho.

- **Página separada** (`trabalhista/index.html` e `src/trabalhista/`), com a mesma identidade visual da calculadora. O cálculo fica no `localStorage` do navegador.
- **Verbas** (`verbas.ts`): pedidos do período trabalhado, reflexos, rescisórias, FGTS e multas.
- **EC nº 141/2026** (`FASES_EC141`, em `verbas.ts`): divisor de no máximo 210 desde 16/12/2026 e 200 desde 16/12/2027. O reflexo no repouso tem dois critérios, à escolha do usuário: um sexto (Portaria MTE nº 2.041/2026, art. 11, § 7º; padrão) ou a contagem dos dois repousos. Rever quando os tribunais decidirem.
- **Atualização** (`atualizacao.ts`): critérios do PJe-Calc. Mês seguinte ao vencimento, mês da liquidação incluído, meses de troca de índice divididos por dias e juros sobre todo o valor corrigido. `TAXA_LEGAL_PJECALC` guarda os meses em que a tabela do PJe-Calc difere da do Banco Central (hoje, só 04/2026); vale só neste módulo, e a tela deixa escolher entre as duas taxas.
- **Exportação .PJC** (`pjc.ts`): o arquivo sai sem liquidação e marcado como tal. Quem liquida é o PJe-Calc; nunca simular a liquidação nem o hash. Ao mudar o XML, importar e liquidar de novo no PJe-Calc.
- **Leitura de documentos** (`ponto.ts`, `contracheque.ts`, `documentos.ts`): cartão de ponto (PDF, planilha ou AFD) e contracheque (PDF ou planilha), por regras fixas, no navegador e sem IA. O ponto preenche as quantidades de cada mês; o contracheque, os salários e o que já foi pago por verba.
- **Abertura de .PJC** (`pjcLeitura.ts`): recupera contrato, salários e verbas. O que o módulo não calcula fica de fora, com aviso. Testada só com arquivos gerados aqui.
- **IA** (`ia.ts`): só extrai dados de entrada das peças. Nada entra no cálculo sem conferência item a item.
- **Municípios** (`public/data/municipios-pjecalc.json`): códigos da tabela do PJe-Calc, que não são os do IBGE.
- **Fora do arquivo**: dano moral, honorários e histórico salarial. INSS, IR e custas são apurados no PJe-Calc.

## EC nº 136/2025

A emenda rege a atualização do requisitório, da expedição do precatório ou da RPV até o pagamento. O painel "Condenação contra a Fazenda Pública", na aba de regimes, pede o devedor, o tipo de requisitório e a data de expedição e monta as faixas (`buildFazendaRegime`, em `src/engine/presets.ts`):

| Período | Critério |
|---|---|
| Até 08/12/2021 | IPCA-E + juros da poupança |
| De 09/12/2021 até o marco da EC 136 | SELIC englobada sobre o valor consolidado |
| Do marco até a expedição | Em aberto no STF (Tema 1.484). O usuário escolhe: SELIC mantida, IPCA-E + poupança ou IPCA + 2% a.a. por extensão |
| Da expedição em diante, nunca antes do marco | IPCA + juros simples de 2% a.a., com teto pela SELIC do mesmo intervalo |
| Da expedição ao fim do prazo do art. 100, § 5º, da Constituição (só precatório; prevalece sobre as linhas acima) | Só correção, sem juros nem SELIC: IPCA-E até o marco (Tema 1.335 do STF), IPCA depois dele |

O preenchimento com IA usa o mesmo modelo: quando o devedor é ente público, a IA extrai o devedor, o tipo de requisitório e a data de expedição, e a tela de revisão mostra os mesmos campos do painel para conferência antes de aplicar. Se a IA sugerir um regime cível para devedor público, a calculadora troca pelo da Fazenda Pública e avisa; se não identificar o devedor, pede a escolha. A multa do art. 523 vem desmarcada (art. 534, § 2º, do CPC).

O marco é setembro de 2025 para a União (EC nº 113/2021, art. 3º, na nova redação; Provimento CNJ nº 207/2025, art. 2º) e 1º/08/2025 para estados, Distrito Federal e municípios (ADCT, art. 97, §§ 16 e 16-A). A opção "Limitar à SELIC do período" pode ser marcada em qualquer faixa de regime personalizado.

**Prazo constitucional.** Começa na expedição e vai até 31 de dezembro do ano seguinte à data-limite em que o precatório entra no orçamento: 1º de julho até 2021, 2 de abril de 2022 a 2025 (EC nº 114/2021) e 1º de fevereiro desde 2026 (EC nº 136/2025). Exemplo: expedido em 03/11/2025, fica sem juros até 31/12/2027. Vencido o prazo sem pagamento, os juros voltam a correr, sem retroagir (Tema 1.037 do STF). A RPV não tem esse prazo.

**Base do teto.** Quando a SELIC substitui IPCA + 2% a.a., ela incide sobre o valor consolidado: o principal corrigido e os juros anteriores, sem a SELIC já vencida (Resolução CJF nº 983/2026, art. 7º). O modelo aplica essa regra a todos os entes. O Provimento CNJ nº 207/2025 fala em SELIC só sobre o principal; quem precisar desse critério pode trocá-lo na faixa do regime.

Pontos que o modelo não automatiza: (i) o crédito tributário, que segue apenas a SELIC; (ii) a comparação com a SELIC é feita pelo acumulado da faixa, enquanto o Provimento CNJ nº 207/2025 fala na SELIC "no mês da atualização".

Cálculos salvos com o modelo antigo não são alterados: neles, IPCA + 2% a.a. corre desde 10/09/2025 mesmo sem requisitório expedido, e convém refazer o regime. O mesmo vale para os regimes montados antes da separação do prazo constitucional: reabrem com o resultado original.

## Índices oficiais (série histórica integral)

O workflow `.github/workflows/update-indices.yml` executa diariamente `scripts/fetch_indices.py`, que coleta cada série desde a primeira competência disponível na fonte:

| Chave | Série | Fonte |
|---|---|---|
| `IPCA` | IPCA | IBGE / BCB SGS 433 (complemento IBGE 1737) |
| `IPCA_E` | IPCA-E | BCB SGS 10764 |
| `IPCA_15` | IPCA-15 | BCB SGS 7478 |
| `INPC` | INPC | IBGE / BCB SGS 188 (complemento IBGE 1736) |
| `IGPM` | IGP-M | FGV / BCB SGS 189 |
| `IGPDI` | IGP-DI | FGV / BCB SGS 190 |
| `IGP10` | IGP-10 | FGV / BCB SGS 7447 |
| `IPC_BR` | IPC-Br | FGV / BCB SGS 191 |
| `IPC_FIPE` | IPC-Fipe | Fipe / BCB SGS 193 |
| `INCC` | INCC-DI | FGV / BCB SGS 192 |
| `INCC_M` | INCC-M | FGV / BCB SGS 7456 |
| `TR` | TR mensal | BCB SGS 7811 |
| `SELIC` | SELIC acumulada no mês | BCB SGS 4390 |
| `CDI` | CDI acumulado no mês | BCB SGS 4391 |
| `TAXA_LEGAL` | Taxa Legal (Lei nº 14.905/2024) | BCB SGS 29543 |
| `POUPANCA_RENT` | Poupança – rentabilidade total | BCB SGS 196 (antes de 06/2012: SGS 25) |
| `POUPANCA` | Poupança – somente juros (sem TR) | derivada: (1 + rentabilidade)/(1 + TR) − 1; 0,5% a.m. antes de 06/2012 |

SELIC e CDI do mês corrente só entram na base depois de encerrado o mês.

## Desenvolvimento local

```bash
npm install
npm run update-indices
npm test
npm run dev
```
