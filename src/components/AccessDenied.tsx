import { ShieldAlert } from 'lucide-react';

interface AccessDeniedProps {
  title?: string;
  description: string;
  actionLabel?: string;
  onAction?: () => void;
}

export function AccessDenied({
  title = 'Access restricted',
  description,
  actionLabel,
  onAction,
}: AccessDeniedProps) {
  return (
    <div className="bg-white border border-[#E2E8F0] rounded-lg px-6 py-10 text-center max-w-lg mx-auto">
      <div className="w-10 h-10 rounded-md bg-[#FEF2F2] border border-[#FECACA] flex items-center justify-center mx-auto">
        <ShieldAlert className="w-5 h-5 text-[#DC2626]" />
      </div>
      <h2 className="mt-3 text-base font-semibold text-[#101C2C]">{title}</h2>
      <p className="mt-1.5 text-sm text-[#526071] leading-relaxed">{description}</p>
      {actionLabel && onAction && (
        <button
          type="button"
          onClick={onAction}
          className="mt-4 px-4 py-2 text-sm font-medium text-[#101C2C] bg-white border border-[#CBD5E1] rounded-md hover:bg-[#F5F7FA] transition-colors"
        >
          {actionLabel}
        </button>
      )}
    </div>
  );
}
