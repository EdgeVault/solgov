// Shared dark-theme tooltip primitive used across dashboard panels.

import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

const FOCUSABLE = 'a[href], button, input, select, textarea, [tabindex]';

export function Tooltip({ text, children, align = 'center', wide = false }: { text: string; children: React.ReactNode; align?: 'center' | 'left'; wide?: boolean }) {
  const [show, setShow] = useState(false);
  const [touched, setTouched] = useState(false);
  // When the wrapped content already contains a link or button, that control takes focus and carries
  // the description; otherwise the wrapper itself is made focusable so keyboard users can reach it.
  const [hasFocusableChild, setHasFocusableChild] = useState(false);
  const ref = useRef<HTMLSpanElement>(null);
  const id = useId();
  const [pos, setPos] = useState<{ top: number; left: number; placement: 'top' | 'bottom' }>({ top: 0, left: 0, placement: 'top' });

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const child = el.querySelector<HTMLElement>(FOCUSABLE);
    setHasFocusableChild(!!child);
    if (child) {
      const prev = child.getAttribute('aria-describedby');
      child.setAttribute('aria-describedby', id);
      return () => {
        if (prev) child.setAttribute('aria-describedby', prev);
        else child.removeAttribute('aria-describedby');
      };
    }
  }, [id, children]);

  const updatePos = () => {
    if (ref.current) {
      const rect = ref.current.getBoundingClientRect();
      const tooltipW = wide ? 384 : 256;
      // Estimate height from the line count so tall multi-line tooltips (e.g. the per-multisig
      // benchmark) flip below instead of overflowing the top of the viewport.
      const lineCount = (text.match(/\n/g)?.length ?? 0) + 1;
      const tooltipHEstimate = Math.max(80, lineCount * 20 + 24);
      let left = rect.left + rect.width / 2;
      left = Math.max(tooltipW / 2 + 8, Math.min(left, window.innerWidth - tooltipW / 2 - 8));
      const spaceAbove = rect.top - 8;
      const spaceBelow = window.innerHeight - rect.bottom - 8;
      // Prefer above when it fits; otherwise use whichever side has more room.
      const placement: 'top' | 'bottom' = spaceAbove >= tooltipHEstimate ? 'top' : (spaceBelow >= spaceAbove ? 'bottom' : 'top');
      const top = placement === 'top' ? rect.top - 8 : rect.bottom + 8;
      setPos({ top, left, placement });
    }
  };

  useEffect(() => {
    if (!touched || !show) return;
    const handler = (e: TouchEvent | MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) {
        setShow(false);
        setTouched(false);
      }
    };
    document.addEventListener('touchstart', handler);
    document.addEventListener('mousedown', handler);
    return () => {
      document.removeEventListener('touchstart', handler);
      document.removeEventListener('mousedown', handler);
    };
  }, [touched, show]);

  return (
    <span
      ref={ref}
      className="inline-flex items-center"
      tabIndex={hasFocusableChild ? undefined : 0}
      aria-describedby={hasFocusableChild ? undefined : id}
      onMouseEnter={() => { if (!touched) { updatePos(); setShow(true); } }}
      onMouseLeave={() => { if (!touched) setShow(false); }}
      onFocus={() => { updatePos(); setShow(true); }}
      onBlur={(e) => {
        if (ref.current && e.relatedTarget instanceof Node && ref.current.contains(e.relatedTarget)) return;
        if (!touched) setShow(false);
      }}
      onKeyDown={(e) => { if (e.key === 'Escape') { setShow(false); setTouched(false); } }}
      onClick={(e) => {
        if ((e.target as HTMLElement).closest('a, button')) return;
        e.stopPropagation(); e.preventDefault(); updatePos(); setTouched(true); setShow(s => !s);
      }}
      onTouchEnd={(e) => {
        if ((e.target as HTMLElement).closest('a, button')) return;
        e.stopPropagation(); e.preventDefault(); updatePos(); setTouched(true); setShow(s => !s);
      }}
    >
      {children}
      {/* Description source for aria-describedby. Hidden so it is not read twice as content; the
          visible bubble below is decorative. */}
      <span id={id} role="tooltip" hidden>{text}</span>
      {/* Rendered into <body> so a sticky table cell or header (each its own stacking context)
          cannot paint over the bubble. */}
      {show && typeof document !== 'undefined' && createPortal(
        <span
          aria-hidden="true"
          className={`fixed -translate-x-1/2 ${pos.placement === 'top' ? '-translate-y-full' : ''} px-3 py-2 text-xs bg-gray-800 border border-gray-700 rounded-lg text-gray-300 whitespace-pre-line break-words ${wide ? 'w-max max-w-[24rem]' : 'w-64'} z-[100] shadow-lg pointer-events-none`}
          style={{
            top: pos.top,
            left: pos.left,
            textTransform: 'none',
            textAlign: align,
            letterSpacing: 'normal',
            fontWeight: 'normal',
            fontFamily: "'Inter', -apple-system, BlinkMacSystemFont, sans-serif",
            overflowWrap: 'anywhere',
          }}
        >
          {text}
        </span>,
        document.body,
      )}
    </span>
  );
}

export function InfoIcon() {
  return <span className="ml-1 text-gray-600 cursor-help text-[10px]" aria-hidden="true">&#9432;</span>;
}
