interface StatusTagProps {
  label: string;
  tone: 'critical' | 'moderate' | 'fulfilled' | 'neutral' | 'cobalt';
  showDot?: boolean;
}

const TONE_STYLES: Record<StatusTagProps['tone'], { container: string; dot: string }> = {
  critical: {
    container: 'text-[#B91C1C] bg-[#FEF2F2] border-[#FECACA]',
    dot: 'bg-[#DC2626]',
  },
  moderate: {
    container: 'text-[#B45309] bg-[#FFFBEB] border-[#FDE68A]',
    dot: 'bg-[#D97706]',
  },
  fulfilled: {
    container: 'text-[#15803D] bg-[#F0FDF4] border-[#BBF7D0]',
    dot: 'bg-[#16A34A]',
  },
  cobalt: {
    container: 'text-[#1D4ED8] bg-[#EFF6FF] border-[#BFDBFE]',
    dot: 'bg-[#2563EB]',
  },
  neutral: {
    container: 'text-[#475569] bg-[#F8FAFC] border-[#E2E8F0]',
    dot: 'bg-[#64748B]',
  },
};

export function StatusTag({ label, tone, showDot = true }: StatusTagProps) {
  const styles = TONE_STYLES[tone];
  return (
    <span
      className={`inline-flex items-center gap-1.5 px-2 py-0.5 text-xs font-medium rounded border whitespace-nowrap shrink-0 ${styles.container}`}
    >
      {showDot && <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${styles.dot}`} aria-hidden="true" />}
      {label}
    </span>
  );
}
