interface StatusPillProps {
  status: string;
  label?: string;
  className?: string;
}

const STYLE_MAP: Record<string, string> = {
  running: 'border-[#34D399]/40 bg-[#34D399]/10 text-[#34D399]',
  active: 'border-[#34D399]/40 bg-[#34D399]/10 text-[#34D399]',
  on_site: 'border-[#34D399]/40 bg-[#34D399]/10 text-[#34D399]',
  completed: 'border-[#22D3EE]/40 bg-[#22D3EE]/10 text-[#22D3EE]',
  setup: 'border-[#FF6600]/30 bg-[#FF6600]/10 text-[#FF6600]',
  warning: 'border-[#FF6600]/30 bg-[#FF6600]/10 text-[#FF6600]',
  maintenance: 'border-[#F87171]/40 bg-[#F87171]/10 text-[#F87171]',
  critical: 'border-[#F87171]/40 bg-[#F87171]/10 text-[#F87171]',
  fault: 'border-[#F87171]/40 bg-[#F87171]/10 text-[#F87171]',
  offline: 'border-[#F87171]/30 bg-[#F87171]/10 text-[#F87171]',
  idle: 'border-[#333333] bg-[#292929] text-[#A1A1A1]',
  info: 'border-[#22D3EE]/30 bg-[#22D3EE]/10 text-[#22D3EE]',
  admin: 'border-[#FF6600]/40 bg-[#FF6600]/10 text-[#FF6600]',
  lead: 'border-[#22D3EE]/40 bg-[#22D3EE]/10 text-[#22D3EE]',
  operator: 'border-[#34D399]/40 bg-[#34D399]/10 text-[#34D399]',
};

export function StatusPill({
  status,
  label,
  className = '',
}: StatusPillProps) {
  const key = status.toLowerCase();
  const styles =
    STYLE_MAP[key] ?? 'border-[#333333] bg-[#292929] text-[#A1A1A1]';
  const display = label ?? status.replace(/_/g, ' ').toUpperCase();

  return (
    <span
      className={`inline-flex items-center border px-2 py-0.5 text-[10px] font-semibold uppercase tracking-[0.16em] ${styles} ${className}`}
    >
      {display}
    </span>
  );
}
