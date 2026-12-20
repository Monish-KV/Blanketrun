interface EmptyStateProps {
  title: string;
  description: string;
  actionLabel?: string;
  onAction?: () => void;
}

export function EmptyState({
  title,
  description,
  actionLabel,
  onAction,
}: EmptyStateProps) {
  return (
    <div className="flex flex-col items-center justify-center text-center px-6 py-12 bg-white border border-[#E2E8F0] rounded-lg">
      <p className="text-sm font-semibold text-[#101C2C]">{title}</p>
      <p className="mt-1 text-sm text-[#526071] max-w-md">{description}</p>
      {actionLabel && onAction && (
        <button
          type="button"
          onClick={onAction}
          className="mt-4 px-4 py-2 text-sm font-medium text-[#101C2C] bg-white border border-[#CBD5E1] rounded-md hover:bg-[#F5F7FA] transition-colors whitespace-nowrap shrink-0"
        >
          {actionLabel}
        </button>
      )}
    </div>
  );
}
