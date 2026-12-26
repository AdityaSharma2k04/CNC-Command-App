import type { ReactNode } from 'react';

interface TerminalPanelProps {
  children: ReactNode;
  className?: string;
  brackets?: boolean;
}

export function TerminalPanel({
  children,
  className = '',
  brackets = false,
}: TerminalPanelProps) {
  return (
    <div
      className={`relative border border-[#333333] bg-[#1C1C1C] ${className}`}
    >
      {brackets && (
        <>
          <span
            aria-hidden="true"
            className="pointer-events-none absolute -top-px -left-px h-3 w-3 border-t-2 border-l-2 border-[#FF6600]/40"
          />
          <span
            aria-hidden="true"
            className="pointer-events-none absolute -top-px -right-px h-3 w-3 border-t-2 border-r-2 border-[#FF6600]/40"
          />
          <span
            aria-hidden="true"
            className="pointer-events-none absolute -bottom-px -left-px h-3 w-3 border-b-2 border-l-2 border-[#FF6600]/40"
          />
          <span
            aria-hidden="true"
            className="pointer-events-none absolute -bottom-px -right-px h-3 w-3 border-b-2 border-r-2 border-[#FF6600]/40"
          />
        </>
      )}
      {children}
    </div>
  );
}
