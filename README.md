# Calculadora Jurídica – Atualização de Créditos

Aplicação web estática hospedada no GitHub Pages para atualização monetária, juros, multas processuais e honorários advocatícios, com atualização diária automática dos índices oficiais do Banco Central do Brasil (SGS) e do IBGE (Agregados/SIDRA).

## Acesso em produção

`https://daviguimaraesmendes.github.io/calculadora-juridica/`

## Funcionalidades

- **Identificação do processo e partes**: número CNJ, juízo, fase, múltiplos exequentes/executados, marcos temporais (ajuizamento, citação, sentença, trânsito em julgado) e notas metodológicas.
- **Regimes de correção e juros com faixas temporais**: múltiplos regimes simultâneos atribuíveis por parcela e cumulação sequencial de índices/juros por mudança legislativa (ex.: transição da Lei nº 14.905/2024 – INPC/IPCA-E + 1% a.m. → IPCA + Taxa Legal BCB 29543; EC nº 113/2021 – IPCA-E + Poupança → SELIC).
- **Inclusão de parcelas**: lançamento individual, gerador em lote de séries periódicas (mensal/bimestral/trimestral/semestral/anual, com opção de 13º e reajuste anual), colagem direta de planilhas Excel/CSV, ressarcimentos/custas e abatimentos/pagamentos parciais atualizados.
- **Multas processuais e honorários**: presets do CPC (art. 523, § 1º; art. 81; art. 774; astreintes; contratual) e múltiplas verbas honorárias (percentual sobre bases distintas ou valor certo atualizável), com rateio entre partes e sucumbência recíproca sem compensação (art. 85, § 14, CPC).
- **Demonstrativo e auditoria**: memória de cálculo pronta para PDF/impressão (PJe/eproc), auditoria expansível mês a mês por parcela e exportação em CSV/Excel.
- **Portabilidade**: exportação/importação em `.json` e sincronização opcional na nuvem via GitHub Gist privado (nenhum dado de processo é gravado neste repositório público).

## Atualização automática dos índices oficiais

O workflow `.github/workflows/update-indices.yml` executa diariamente às 09h00 (BRT) o script `scripts/fetch_indices.py`, coletando diretamente do BCB SGS e do IBGE:

- `IPCA` (BCB 433 / IBGE 1737)
- `IPCA-E` (BCB 10764)
- `INPC` (BCB 188 / IBGE 1736)
- `IGP-M` (BCB 189)
- `IGP-DI` (BCB 190)
- `TR` (BCB 226)
- `SELIC` (BCB 4390)
- `Poupança` (BCB 196)
- `Taxa Legal – Lei nº 14.905/2024` (BCB 29543)

## Desenvolvimento local

```bash
npm install
npm run update-indices
npm run dev
```
