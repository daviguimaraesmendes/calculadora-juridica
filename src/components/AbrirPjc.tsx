import React, { useRef, useState } from 'react';
import { FolderOpen } from 'lucide-react';
import { lerPjc } from '../trabalhista/pjcLeitura';
import { guardarParaTrabalhista } from '../trabalhista/pjcPassagem';

/** Lê o .PJC na tela de entrada e abre o cálculo trabalhista já preenchido. */
export const AbrirPjc: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const input = useRef<HTMLInputElement>(null);
  const [erro, setErro] = useState('');
  return (
    <>
      <button type="button" className="btn" onClick={() => input.current?.click()}><FolderOpen size={15} /> {children}</button>
      <input ref={input} type="file" accept=".pjc,.PJC" hidden aria-label="Arquivo .PJC"
        onChange={async (e) => {
          const f = e.target.files?.[0];
          e.target.value = '';
          if (!f) return;
          setErro('');
          try {
            guardarParaTrabalhista(sessionStorage, { ...(await lerPjc(f)), nome: f.name });
            window.location.assign('./trabalhista/');
          } catch (x) {
            setErro(x instanceof Error ? x.message : 'Não foi possível abrir o arquivo.');
          }
        }} />
      {erro && <p className="notice-box" role="alert">{erro}</p>}
    </>
  );
};
