import React from 'react';
import { Briefcase, Calculator, FileText, Sparkles } from 'lucide-react';
import { AbrirPjc } from './AbrirPjc';

interface Props {
  /** Há um cálculo em andamento neste navegador */
  hasCurrent: boolean;
  currentLabel: string;
  onManual: () => void;
  onAi: () => void;
}

/** Tela de entrada: cálculo manual (versão existente) ou preenchimento com IA a partir do PDF. */
export const StartScreen: React.FC<Props> = ({ hasCurrent, currentLabel, onManual, onAi }) => (
  <div className="start-screen">
    <div className="start-inner">
      <span className="brand-tag">Correção monetária · Juros · Honorários</span>
      <h1 className="start-title">Calculadora Jurídica – Atualização de Créditos</h1>
      <p className="start-lead">Como você quer começar?</p>

      <div className="start-cards">
        <button type="button" className="start-card" onClick={onAi}>
          <span className="start-card-icon">
            <Sparkles size={26} />
          </span>
          <span className="start-card-title">Fazer com IA</span>
          <span className="start-card-text">
            Envie o PDF do processo. Ele é convertido em texto aqui no navegador, e uma IA (com a sua chave gratuita
            ou no chat que você já usa) sugere processo, partes, datas, parcelas, critérios, multa e honorários. Você
            confere item por item antes de aplicar.
          </span>
          <span className="start-card-cta">
            <FileText size={14} /> Enviar o PDF do processo
          </span>
        </button>

        <button type="button" className="start-card" onClick={onManual}>
          <span className="start-card-icon">
            <Calculator size={26} />
          </span>
          <span className="start-card-title">Cálculos manuais</span>
          <span className="start-card-text">
            Preencha os dados nas abas da calculadora, como sempre: processo e partes, correção e juros, parcelas,
            multas e honorários e demonstrativo.
          </span>
          <span className="start-card-cta">{hasCurrent ? `Continuar: ${currentLabel}` : 'Abrir a calculadora'}</span>
        </button>

        <a className="start-card" href="./trabalhista/">
          <span className="start-card-icon">
            <Briefcase size={26} />
          </span>
          <span className="start-card-title">Cálculo trabalhista</span>
          <span className="start-card-text">
            Módulo próprio, nos critérios do PJe-Calc: horas extras, adicionais, rescisórias, reflexos e FGTS, com
            preenchimento por IA.
          </span>
          <span className="start-card-cta">
            <FileText size={14} /> Exportar em .PJC
          </span>
        </a>
      </div>

      <div className="start-pjc">
        <span>Já tem o cálculo no PJe-Calc?</span> <AbrirPjc>Abrir arquivo .PJC</AbrirPjc>
      </div>

      <p className="field-hint start-note">
        Em qualquer caso, a conta é feita pela calculadora com os índices oficiais. A IA só ajuda a preencher os dados
        de entrada.
      </p>
    </div>
  </div>
);
