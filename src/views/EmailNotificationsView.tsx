import { useEffect, useMemo, useState } from 'react';
import { Check, Copy, ExternalLink, Info, Mail, Search } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { EmailNotificationPreview, EmailNotificationType } from '../types/domain';
import {
  buildMailtoHref,
  EMAIL_NOTIFICATION_TYPE_LABELS,
  EMAIL_TYPE_TARGET_SECTION,
  formatEmailForClipboard,
} from '../services/emailPreviewService';
import { formatDateTime } from '../utils/formatters';
import { StatusTag } from '../components/ui/StatusTag';
import { EmptyState } from '../components/ui/EmptyState';

const TYPE_OPTIONS: Array<{ value: 'all' | EmailNotificationType; label: string }> = [
  { value: 'all', label: 'All notification types' },
  { value: 'donation_registered', label: 'Donation registration' },
  { value: 'allocation_approved', label: 'Allocation approval' },
  { value: 'volunteer_assigned', label: 'Volunteer assignment' },
  { value: 'pickup_completed', label: 'Pickup completion' },
  { value: 'delivery_completed', label: 'Delivery completion' },
];

export function EmailNotificationsView() {
  const { state, connectionMode, setActiveSection, pushToast } = useApp();
  const records = state.emailNotifications ?? [];

  const [typeFilter, setTypeFilter] = useState<'all' | EmailNotificationType>('all');
  const [search, setSearch] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(records[0]?.id ?? null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return [...records]
      .filter((item) => {
        if (typeFilter !== 'all' && item.type !== typeFilter) return false;
        if (!q) return true;
        return (
          item.subject.toLowerCase().includes(q) ||
          item.recipientEmail.toLowerCase().includes(q) ||
          item.recipientName.toLowerCase().includes(q) ||
          item.relatedEntityId.toLowerCase().includes(q) ||
          item.relatedEntityLabel.toLowerCase().includes(q) ||
          item.typeLabel.toLowerCase().includes(q)
        );
      })
      .sort((a, b) => b.timestamp.localeCompare(a.timestamp));
  }, [records, typeFilter, search]);

  useEffect(() => {
    if (filtered.length === 0) {
      setSelectedId(null);
      return;
    }
    if (!selectedId || !filtered.some((item) => item.id === selectedId)) {
      setSelectedId(filtered[0].id);
    }
  }, [filtered, selectedId]);

  const selected: EmailNotificationPreview | null = useMemo(
    () => filtered.find((item) => item.id === selectedId) ?? filtered[0] ?? null,
    [filtered, selectedId]
  );

  const handleCopy = async (preview: EmailNotificationPreview) => {
    const text = formatEmailForClipboard(preview);
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(text);
      } else {
        const textarea = document.createElement('textarea');
        textarea.value = text;
        textarea.style.position = 'fixed';
        textarea.style.opacity = '0';
        document.body.appendChild(textarea);
        textarea.select();
        document.execCommand('copy');
        document.body.removeChild(textarea);
      }
      setCopiedId(preview.id);
      pushToast('success', 'Email content copied', 'Ready to paste into your email client.');
      window.setTimeout(() => {
        setCopiedId((prev) => (prev === preview.id ? null : prev));
      }, 2500);
    } catch {
      pushToast('error', 'Could not copy email content', 'Select the message text and copy manually.');
    }
  };

  return (
    <div className="space-y-4">
      {/* Honest simulation notice */}
      <div className="bg-white border border-[#E2E8F0] rounded-lg px-4 py-3 flex items-start gap-2.5 text-xs text-[#526071]">
        <Info className="w-4 h-4 text-[#2563EB] shrink-0 mt-0.5" />
        <div className="space-y-0.5 leading-relaxed">
          <p className="font-medium text-[#101C2C]">
            {connectionMode === 'demo'
              ? 'Email previews are simulated locally — no emails are sent'
              : 'Email delivery preview'}
          </p>
          <p>
            Every record below is saved in browser <span className="font-mono">localStorage</span> when donations, allocations, assignments, pickups, or deliveries occur. Copy the message or open your own mail app to send manually. The AWS SES Lambda handler remains available in <span className="font-mono">amplify/functions/send-notification/</span> for future deployment.
          </p>
        </div>
      </div>

      {/* Filter & search toolbar */}
      <div className="bg-white border border-[#E2E8F0] rounded-lg p-4 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
        <div className="flex flex-col sm:flex-row sm:items-center gap-2.5 flex-1">
          <div className="relative flex-1 max-w-sm">
            <Search className="w-4 h-4 text-[#64748B] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search recipient, subject, or record ID..."
              className="w-full pl-9 pr-3 py-2 text-sm text-[#101C2C] bg-white border border-[#CBD5E1] rounded-md placeholder:text-[#94A3B8]"
            />
          </div>
          <select
            aria-label="Filter by notification type"
            value={typeFilter}
            onChange={(e) =>
              setTypeFilter(e.target.value as 'all' | EmailNotificationType)
            }
            className="px-3 py-2 text-sm text-[#101C2C] bg-white border border-[#CBD5E1] rounded-md cursor-pointer"
          >
            {TYPE_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
        </div>
        <span className="text-xs text-[#64748B] tabular-nums whitespace-nowrap shrink-0">
          {filtered.length} preview{filtered.length === 1 ? '' : 's'} stored locally
        </span>
      </div>

      {filtered.length === 0 ? (
        <EmptyState
          title="No email previews match your filter"
          description="Register a donation, approve an allocation, or update a volunteer task to generate an email preview."
          actionLabel="Clear filters"
          onAction={() => {
            setSearch('');
            setTypeFilter('all');
          }}
        />
      ) : (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-start">
          {/* Notification list */}
          <section className="xl:col-span-5 bg-white border border-[#E2E8F0] rounded-lg overflow-hidden">
            <div className="px-4 py-3 border-b border-[#E2E8F0] bg-[#F8FAFC] flex items-center justify-between">
              <h2 className="text-xs font-semibold text-[#101C2C]">
                Generated notification history
              </h2>
              <span className="text-[11px] text-[#64748B]">Newest first</span>
            </div>
            <div className="divide-y divide-[#E2E8F0] max-h-[620px] overflow-y-auto">
              {filtered.map((item) => {
                const isSelected = selected?.id === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setSelectedId(item.id)}
                    className={`w-full text-left px-4 py-3.5 transition-colors ${
                      isSelected ? 'bg-[#EFF6FF]' : 'bg-white hover:bg-[#F8FAFC]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] font-medium text-[#1D4ED8]">
                        {EMAIL_NOTIFICATION_TYPE_LABELS[item.type]}
                      </span>
                      <span className="text-[11px] font-mono text-[#64748B] tabular-nums whitespace-nowrap">
                        {formatDateTime(item.timestamp)}
                      </span>
                    </div>
                    <p className="mt-1 text-sm font-medium text-[#101C2C] leading-snug line-clamp-2">
                      {item.subject}
                    </p>
                    <div className="mt-1.5 flex items-center justify-between gap-2 text-xs text-[#64748B]">
                      <span className="truncate">{item.recipientEmail}</span>
                      <span className="font-mono text-[11px] shrink-0">
                        {item.relatedEntityId}
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          </section>

          {/* Email preview detail */}
          <section className="xl:col-span-7 bg-white border border-[#E2E8F0] rounded-lg overflow-hidden">
            {selected ? (
              <>
                <div className="px-5 py-4 border-b border-[#E2E8F0] flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3">
                  <div className="space-y-1.5 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <StatusTag label={selected.typeLabel} tone="cobalt" showDot={false} />
                      <StatusTag label={selected.deliveryStatus} tone="moderate" />
                    </div>
                    <h2 className="text-base font-semibold text-[#101C2C] leading-snug">
                      {selected.subject}
                    </h2>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <a
                      href={buildMailtoHref(selected)}
                      className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-[#101C2C] bg-white border border-[#CBD5E1] rounded-md hover:bg-[#F5F7FA] transition-colors whitespace-nowrap"
                    >
                      <ExternalLink className="w-3.5 h-3.5 text-[#526071]" />
                      Open in mail app
                    </a>
                    <button
                      type="button"
                      onClick={() => {
                        void handleCopy(selected);
                      }}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-[#2563EB] hover:bg-[#1D4ED8] rounded-md transition-colors whitespace-nowrap"
                    >
                      {copiedId === selected.id ? (
                        <>
                          <Check className="w-3.5 h-3.5" />
                          Copied
                        </>
                      ) : (
                        <>
                          <Copy className="w-3.5 h-3.5" />
                          Copy content
                        </>
                      )}
                    </button>
                  </div>
                </div>

                <dl className="divide-y divide-[#E2E8F0] border-b border-[#E2E8F0] text-xs bg-[#F8FAFC]">
                  <div className="px-5 py-2.5 flex flex-col sm:flex-row sm:items-center gap-1 sm:gap-4">
                    <dt className="w-32 text-[#64748B] shrink-0">Recipient</dt>
                    <dd className="text-[#101C2C] font-medium min-w-0 break-all">
                      {selected.recipientName}{' '}
                      <span className="font-mono font-normal text-[#526071]">
                        &lt;{selected.recipientEmail}&gt;
                      </span>
                    </dd>
                  </div>
                  <div className="px-5 py-2.5 flex flex-col sm:flex-row sm:items-center gap-1 sm:gap-4">
                    <dt className="w-32 text-[#64748B] shrink-0">Related record</dt>
                    <dd className="flex items-center gap-2 min-w-0">
                      <span className="text-[#101C2C]">{selected.relatedEntityLabel}</span>
                      <button
                        type="button"
                        onClick={() =>
                          setActiveSection(EMAIL_TYPE_TARGET_SECTION[selected.type])
                        }
                        className="text-[#2563EB] font-medium hover:underline whitespace-nowrap"
                      >
                        Open section
                      </button>
                    </dd>
                  </div>
                  <div className="px-5 py-2.5 flex flex-col sm:flex-row sm:items-center gap-1 sm:gap-4">
                    <dt className="w-32 text-[#64748B] shrink-0">Generated at</dt>
                    <dd className="font-mono text-[#526071] tabular-nums">
                      {formatDateTime(selected.timestamp)}
                    </dd>
                  </div>
                  <div className="px-5 py-2.5 flex flex-col sm:flex-row sm:items-center gap-1 sm:gap-4">
                    <dt className="w-32 text-[#64748B] shrink-0">Delivery status</dt>
                    <dd className="text-[#92400E] font-medium">{selected.deliveryStatus}</dd>
                  </div>
                </dl>

                <div className="p-5">
                  <div className="flex items-center gap-1.5 text-xs font-medium text-[#526071] mb-2">
                    <Mail className="w-3.5 h-3.5 text-[#64748B]" />
                    <span>Message preview</span>
                  </div>
                  <pre className="whitespace-pre-wrap font-sans text-sm text-[#101C2C] leading-relaxed bg-[#F8FAFC] border border-[#E2E8F0] rounded-md p-4">
                    {selected.body}
                  </pre>
                </div>
              </>
            ) : null}
          </section>
        </div>
      )}
    </div>
  );
}
