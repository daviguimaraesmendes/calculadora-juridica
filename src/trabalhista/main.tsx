import React from 'react';
import ReactDOM from 'react-dom/client';
import { TrabalhistaApp } from './TrabalhistaApp';
import '../styles/theme.css';
import './trabalhista.css';

// Mesmo tema escolhido na calculadora principal
const salvo = (() => {
  try {
    return localStorage.getItem('calc_jur_theme');
  } catch {
    return null;
  }
})();
const escuro = salvo ? salvo === 'dark' : window.matchMedia('(prefers-color-scheme: dark)').matches;
document.documentElement.setAttribute('data-theme', escuro ? 'dark' : 'light');

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <TrabalhistaApp />
  </React.StrictMode>
);
