import React, { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Info, X } from 'lucide-react';

export interface InfoTipProps {
  /** Título curto exibido no topo do balão de ajuda (opcional). */
  title?: string;
  /** Texto explicativo objetivo do que preencher no campo. */
  text: string;
  /** Exemplo prático ou base legal opcional exibida em destaque sutil. */
  example?: string;
}

interface PopoverPos {
  top: number;
  left: number;
  placement: 'bottom' | 'top';
}

const POPOVER_MAX_WIDTH = 310;
const VIEWPORT_MARGIN = 12;
const GAP = 8;

/**
 * Botão "i" acessível com popover inteligente (posicionamento via portal para evitar corte em cards/tabelas).
 * Funciona com clique/toque e teclado (Enter/Espaço/Escape) e é automaticamente ocultado na impressão.
 */
export const InfoTip: React.FC<InfoTipProps> = ({ title, text, example }) => {
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState<PopoverPos | null>(null);
  const btnRef = useRef<HTMLButtonElement>(null);
  const popRef = useRef<HTMLDivElement>(null);
  const popId = useId();

  const updatePosition = useCallback(() => {
    const btn = btnRef.current;
    if (!btn) return;
    const rect = btn.getBoundingClientRect();
    const popWidth = Math.min(POPOVER_MAX_WIDTH, window.innerWidth - VIEWPORT_MARGIN * 2);
    const popHeight = popRef.current?.offsetHeight || 130;

    const spaceBelow = window.innerHeight - rect.bottom - VIEWPORT_MARGIN;
    const spaceAbove = rect.top - VIEWPORT_MARGIN;
    const placement: 'bottom' | 'top' =
      spaceBelow >= popHeight + GAP || spaceBelow >= spaceAbove ? 'bottom' : 'top';

    const top =
      placement === 'bottom'
        ? Math.min(rect.bottom + GAP, window.innerHeight - popHeight - VIEWPORT_MARGIN)
        : Math.max(VIEWPORT_MARGIN, rect.top - popHeight - GAP);

    const idealLeft = rect.left + rect.width / 2 - popWidth / 2;
    const left = Math.max(
      VIEWPORT_MARGIN,
      Math.min(idealLeft, window.innerWidth - popWidth - VIEWPORT_MARGIN)
    );

    setPos({ top, left, placement });
  }, []);

  useLayoutEffect(() => {
    if (!open) return;
    updatePosition();
  }, [open, updatePosition]);

  useEffect(() => {
    if (!open) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpen(false);
        btnRef.current?.focus();
      }
    };

    const handlePointerDown = (e: MouseEvent | TouchEvent) => {
      const target = e.target as Node | null;
      if (!target) return;
      if (btnRef.current?.contains(target) || popRef.current?.contains(target)) return;
      setOpen(false);
    };

    const handleScrollOrResize = () => updatePosition();

    document.addEventListener('keydown', handleKeyDown);
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('touchstart', handlePointerDown, { passive: true });
    window.addEventListener('scroll', handleScrollOrResize, true);
    window.addEventListener('resize', handleScrollOrResize);

    return () => {
      document.removeEventListener('keydown', handleKeyDown);
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('touchstart', handlePointerDown);
      window.removeEventListener('scroll', handleScrollOrResize, true);
      window.removeEventListener('resize', handleScrollOrResize);
    };
  }, [open, updatePosition]);

  const toggle = (e: React.MouseEvent<HTMLButtonElement>) => {
    e.preventDefault();
    e.stopPropagation();
    setOpen((prev) => !prev);
  };

  return (
    <>
      <button
        ref={btnRef}
        type="button"
        className={`info-tip-btn no-print${open ? ' is-open' : ''}`}
        aria-label={title ? `Ajuda: ${title}` : 'Mais informações sobre este campo'}
        aria-expanded={open}
        aria-controls={open ? popId : undefined}
        onClick={toggle}
        title={title ? `Ajuda: ${title}` : 'Ver orientação deste campo'}
      >
        <Info size={13} aria-hidden="true" />
      </button>

      {open &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            ref={popRef}
            id={popId}
            role="dialog"
            aria-label={title || 'Orientação de preenchimento'}
            className="info-tip-popover no-print"
            style={{
              top: pos ? `${pos.top}px` : '-9999px',
              left: pos ? `${pos.left}px` : '-9999px',
              maxWidth: `${POPOVER_MAX_WIDTH}px`,
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="info-tip-head">
              <strong className="info-tip-title">{title || 'Orientação'}</strong>
              <button
                type="button"
                className="info-tip-close"
                aria-label="Fechar ajuda"
                onClick={() => setOpen(false)}
              >
                <X size={13} aria-hidden="true" />
              </button>
            </div>
            <p className="info-tip-text">{text}</p>
            {example && <p className="info-tip-example">{example}</p>}
          </div>,
          document.body
        )}
    </>
  );
};
