interface MetricCardProps {
  label: string;
  value: string | number;
  subtext?: string;
  accent?: 'default' | 'critical' | 'moderate' | 'fulfilled';
}

const VALUE_COLORS: Record<NonNullable<MetricCardProps['accent']>, string> = {
  default: 'text-[#101C2C]',
  critical: 'text-[#DC2626]',
  moderate: 'text-[#D97706]',
  fulfilled: 'text-[#16A34A]',
};

export function MetricCard({
  label,
  value,
  subtext,
  accent = 'default',
}: MetricCardProps) {
  return (
    <div className="bg-white border border-[#E2E8F0] rounded-lg px-4 py-3.5 min-w-0">
      <p className="text-[13px] font-medium text-[#526071] truncate">{label}</p>
      <p className={`mt-1 text-2xl font-semibold tracking-tight tabular-nums ${VALUE_COLORS[accent]}`}>
        {value}
      </p>
      {subtext && (
        <p className="mt-1 text-xs text-[#64748B] truncate">{subtext}</p>
      )}
    </div>
  );
}
