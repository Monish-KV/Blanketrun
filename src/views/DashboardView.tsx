import { ArrowRight } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { MetricCard } from '../components/ui/MetricCard';
import { StatusTag } from '../components/ui/StatusTag';
import {
  formatDateShort,
  formatDateTime,
  ITEM_TYPE_LABELS,
  priorityToTone,
  ROLE_DESCRIPTIONS,
  ROLE_LABELS,
} from '../utils/formatters';

export function DashboardView() {
  const { state, metrics, warmthGaps, setActiveSection, setSelectedShelterId } = useApp();

  const urgentShelters = warmthGaps.slice(0, 5);
  const recentDonations = [...state.donations]
    .sort((a, b) => b.registeredDate.localeCompare(a.registeredDate))
    .slice(0, 5);
  const recentVolunteerActivity = state.activities
    .filter((a) => a.category === 'volunteer' || a.category === 'allocation')
    .slice(0, 5);

  const maxChartValue = Math.max(
    10,
    ...metrics.activitySeries.flatMap((d) => [d.donationsUnits, d.deliveredUnits])
  );

  const rolePrimaryCta = () => {
    switch (state.activeRole) {
      case 'donor':
        return { label: 'Register donation', section: 'donations' as const };
      case 'shelter_manager':
        return { label: 'Manage shelters', section: 'shelters' as const };
      case 'volunteer':
        return { label: 'View pickup tasks', section: 'volunteers' as const };
      default:
        return { label: 'Review allocations', section: 'allocation' as const };
    }
  };
  const cta = rolePrimaryCta();

  return (
    <div className="space-y-6">
      {/* Contextual role strip */}
      <div className="bg-white border border-[#E2E8F0] rounded-lg px-4 py-3.5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div className="min-w-0">
          <p className="text-sm font-medium text-[#101C2C]">
            {ROLE_LABELS[state.activeRole]} workspace
          </p>
          <p className="text-xs text-[#526071] mt-0.5">
            {ROLE_DESCRIPTIONS[state.activeRole]}
          </p>
        </div>
        <button
          type="button"
          onClick={() => setActiveSection(cta.section)}
          className="inline-flex items-center justify-center gap-1.5 px-4 py-2 text-sm font-medium text-white bg-[#2563EB] hover:bg-[#1D4ED8] rounded-md transition-colors whitespace-nowrap shrink-0"
        >
          {cta.label}
          <ArrowRight className="w-4 h-4" />
        </button>
      </div>

      {/* Primary KPI summary row */}
      <div className="grid grid-cols-2 md:grid-cols-4 xl:grid-cols-7 gap-3">
        <MetricCard
          label="Registered shelters"
          value={metrics.registeredShelters}
          subtext="Active locations"
        />
        <MetricCard
          label="Total donations"
          value={metrics.totalDonationsCount}
          subtext={`${metrics.totalDonatedUnits} total units`}
        />
        <MetricCard
          label="Available supplies"
          value={metrics.availableSuppliesUnits}
          subtext="Unallocated units"
        />
        <MetricCard
          label="Outstanding requests"
          value={metrics.outstandingRequestsUnits}
          subtext="Blankets & jackets"
          accent={metrics.outstandingRequestsUnits > 0 ? 'moderate' : 'fulfilled'}
        />
        <MetricCard
          label="Critical / high shelters"
          value={metrics.criticalHighSheltersCount}
          subtext="Warmth Gap ≥ 55"
          accent={metrics.criticalHighSheltersCount > 0 ? 'critical' : 'fulfilled'}
        />
        <MetricCard
          label="Pending pickups"
          value={metrics.pendingPickupsCount}
          subtext="Open volunteer runs"
        />
        <MetricCard
          label="Completed deliveries"
          value={metrics.completedDeliveriesCount}
          subtext="Confirmed arrivals"
          accent="fulfilled"
        />
      </div>

      {/* Middle analytical row: Priority overview + Donation/delivery activity */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        {/* Shelter priority overview */}
        <section className="lg:col-span-5 bg-white border border-[#E2E8F0] rounded-lg flex flex-col">
          <div className="px-5 py-4 border-b border-[#E2E8F0] flex items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-semibold text-[#101C2C]">
                Shelter priority overview
              </h2>
              <p className="text-xs text-[#64748B] mt-0.5">
                Ranked by Warmth Gap Score (0–100)
              </p>
            </div>
            <button
              type="button"
              onClick={() => setActiveSection('warmth_gap')}
              className="text-xs font-medium text-[#2563EB] hover:underline whitespace-nowrap shrink-0"
            >
              Open analysis
            </button>
          </div>
          <div className="p-5 space-y-4 flex-1">
            {urgentShelters.length === 0 ? (
              <p className="text-xs text-[#64748B] py-6 text-center">
                No shelters registered yet. Add a shelter to calculate Warmth Gap scores.
              </p>
            ) : urgentShelters.map((gap) => {
              const barColor =
                gap.priority === 'Critical'
                  ? 'bg-[#DC2626]'
                  : gap.priority === 'High' || gap.priority === 'Moderate'
                  ? 'bg-[#D97706]'
                  : 'bg-[#16A34A]';
              return (
                <button
                  key={gap.shelterId}
                  type="button"
                  onClick={() => {
                    setSelectedShelterId(gap.shelterId);
                    setActiveSection('warmth_gap');
                  }}
                  className="w-full text-left group"
                >
                  <div className="flex items-center justify-between gap-3">
                    <span className="text-sm font-medium text-[#101C2C] group-hover:text-[#2563EB] transition-colors truncate">
                      {gap.shelterName}
                    </span>
                    <span className="font-mono text-xs font-semibold text-[#101C2C] tabular-nums shrink-0">
                      {gap.score}/100
                    </span>
                  </div>
                  <div className="mt-1.5 h-2 w-full bg-[#F1F5F9] rounded-sm overflow-hidden">
                    <div
                      className={`h-full ${barColor} rounded-sm`}
                      style={{ width: `${gap.score}%` }}
                    />
                  </div>
                  <div className="mt-1 flex items-center justify-between text-xs text-[#64748B]">
                    <span>{gap.district}</span>
                    <span className="tabular-nums">
                      Shortage: {gap.totalShortage} units
                    </span>
                  </div>
                </button>
              );
            })}
          </div>
        </section>

        {/* Donation & delivery activity chart */}
        <section className="lg:col-span-7 bg-white border border-[#E2E8F0] rounded-lg flex flex-col">
          <div className="px-5 py-4 border-b border-[#E2E8F0] flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-sm font-semibold text-[#101C2C]">
                Donation and delivery activity
              </h2>
              <p className="text-xs text-[#64748B] mt-0.5">
                Units registered vs. delivered over the past 5 days
              </p>
            </div>
            <div className="flex items-center gap-4 text-xs text-[#526071]">
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-sm bg-[#2563EB]" />
                Registered
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-sm bg-[#16A34A]" />
                Delivered
              </span>
            </div>
          </div>

          <div className="p-5 flex-1 flex flex-col justify-end">
            <div className="h-56 w-full flex items-end justify-between gap-3 sm:gap-6 border-b border-[#E2E8F0] pb-2 relative">
              {/* Subtle horizontal reference lines */}
              <div className="absolute inset-x-0 top-0 border-t border-dashed border-[#E2E8F0]" />
              <div className="absolute inset-x-0 top-1/2 border-t border-dashed border-[#E2E8F0]" />
              <span className="absolute left-0 -top-2.5 text-[10px] font-mono text-[#64748B] tabular-nums bg-white pr-1">
                {maxChartValue}
              </span>
              <span className="absolute left-0 top-1/2 -translate-y-2.5 text-[10px] font-mono text-[#64748B] tabular-nums bg-white pr-1">
                {Math.round(maxChartValue / 2)}
              </span>

              {metrics.activitySeries.map((point) => {
                const regHeight = Math.round((point.donationsUnits / maxChartValue) * 100);
                const delHeight = Math.round((point.deliveredUnits / maxChartValue) * 100);
                return (
                  <div
                    key={point.dateLabel}
                    className="flex-1 flex flex-col items-center justify-end h-full relative z-10"
                  >
                    <div className="w-full max-w-[68px] flex items-end justify-center gap-1.5 h-[88%]">
                      <div
                        className="w-1/2 bg-[#2563EB] rounded-t-sm min-h-[2px]"
                        style={{ height: `${point.donationsUnits > 0 ? Math.max(4, regHeight) : 0}%` }}
                        title={`${point.dateLabel}: ${point.donationsUnits} registered`}
                      />
                      <div
                        className="w-1/2 bg-[#16A34A] rounded-t-sm min-h-[2px]"
                        style={{ height: `${point.deliveredUnits > 0 ? Math.max(4, delHeight) : 0}%` }}
                        title={`${point.dateLabel}: ${point.deliveredUnits} delivered`}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
            <div className="mt-2.5 flex items-center justify-between gap-3 sm:gap-6">
              {metrics.activitySeries.map((point) => (
                <div key={point.dateLabel} className="flex-1 text-center min-w-0">
                  <p className="text-xs font-medium text-[#526071]">{point.dateLabel}</p>
                  <p className="text-[11px] font-mono text-[#64748B] tabular-nums mt-0.5">
                    {point.donationsUnits} / {point.deliveredUnits}
                  </p>
                </div>
              ))}
            </div>
          </div>
        </section>
      </div>

      {/* Bottom detail row: Urgent shelter requests + Recent donations + Volunteer activity */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4">
        {/* Most urgent shelter requests */}
        <section className="xl:col-span-6 bg-white border border-[#E2E8F0] rounded-lg overflow-hidden">
          <div className="px-5 py-4 border-b border-[#E2E8F0] flex items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-[#101C2C]">
              Most urgent shelter requests
            </h2>
            <button
              type="button"
              onClick={() => setActiveSection('shelters')}
              className="text-xs font-medium text-[#2563EB] hover:underline whitespace-nowrap shrink-0"
            >
              View all shelters
            </button>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-[#E2E8F0] bg-[#F8FAFC] text-left">
                  <th className="py-2.5 px-4 text-xs font-medium text-[#526071]">Shelter</th>
                  <th className="py-2.5 px-3 text-xs font-medium text-[#526071] text-right">Blankets</th>
                  <th className="py-2.5 px-3 text-xs font-medium text-[#526071] text-right">Jackets</th>
                  <th className="py-2.5 px-3 text-xs font-medium text-[#526071] text-right">Score</th>
                  <th className="py-2.5 px-4 text-xs font-medium text-[#526071]">Priority</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E2E8F0]">
                {urgentShelters.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="py-6 px-4 text-center text-xs text-[#64748B]">
                      No active shelter requests right now.
                    </td>
                  </tr>
                ) : urgentShelters.map((gap) => (
                  <tr
                    key={gap.shelterId}
                    className="hover:bg-[#F8FAFC] transition-colors cursor-pointer"
                    onClick={() => {
                      setSelectedShelterId(gap.shelterId);
                      setActiveSection('shelters');
                    }}
                  >
                    <td className="py-2.5 px-4">
                      <p className="font-medium text-[#101C2C] whitespace-nowrap">{gap.shelterName}</p>
                      <p className="text-xs text-[#64748B]">{gap.district}</p>
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono text-xs text-[#101C2C] tabular-nums">
                      -{gap.blanketShortage}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono text-xs text-[#101C2C] tabular-nums">
                      -{gap.jacketShortage}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono text-xs font-semibold text-[#101C2C] tabular-nums">
                      {gap.score}
                    </td>
                    <td className="py-2.5 px-4">
                      <StatusTag label={gap.priority} tone={priorityToTone(gap.priority)} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        {/* Recent donations */}
        <section className="xl:col-span-6 bg-white border border-[#E2E8F0] rounded-lg overflow-hidden">
          <div className="px-5 py-4 border-b border-[#E2E8F0] flex items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-[#101C2C]">
              Recent donations
            </h2>
            <button
              type="button"
              onClick={() => setActiveSection('donations')}
              className="text-xs font-medium text-[#2563EB] hover:underline whitespace-nowrap shrink-0"
            >
              View all donations
            </button>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-[#E2E8F0] bg-[#F8FAFC] text-left">
                  <th className="py-2.5 px-4 text-xs font-medium text-[#526071]">ID / Donor</th>
                  <th className="py-2.5 px-3 text-xs font-medium text-[#526071]">Item</th>
                  <th className="py-2.5 px-3 text-xs font-medium text-[#526071] text-right">Available</th>
                  <th className="py-2.5 px-4 text-xs font-medium text-[#526071]">Date</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E2E8F0]">
                {recentDonations.length === 0 ? (
                  <tr>
                    <td colSpan={4} className="py-6 px-4 text-center text-xs text-[#64748B]">
                      No donations registered yet.
                    </td>
                  </tr>
                ) : recentDonations.map((donation) => (
                  <tr
                    key={donation.id}
                    className="hover:bg-[#F8FAFC] transition-colors cursor-pointer"
                    onClick={() => setActiveSection('donations')}
                  >
                    <td className="py-2.5 px-4">
                      <p className="font-medium text-[#101C2C] whitespace-nowrap">
                        {donation.donorOrganization || donation.donorName}
                      </p>
                      <p className="text-xs text-[#64748B] font-mono">{donation.id}</p>
                    </td>
                    <td className="py-2.5 px-3 text-xs text-[#526071] whitespace-nowrap">
                      {ITEM_TYPE_LABELS[donation.itemType]}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono text-xs text-[#101C2C] tabular-nums whitespace-nowrap">
                      {donation.availableQuantity}/{donation.totalQuantity}
                    </td>
                    <td className="py-2.5 px-4 text-xs text-[#64748B] whitespace-nowrap tabular-nums">
                      {formatDateShort(donation.registeredDate)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      </div>

      {/* Recent volunteer & allocation activity */}
      <section className="bg-white border border-[#E2E8F0] rounded-lg overflow-hidden">
        <div className="px-5 py-4 border-b border-[#E2E8F0] flex items-center justify-between gap-2">
          <h2 className="text-sm font-semibold text-[#101C2C]">
            Recent volunteer and allocation activity
          </h2>
          <button
            type="button"
            onClick={() => setActiveSection('volunteers')}
            className="text-xs font-medium text-[#2563EB] hover:underline whitespace-nowrap shrink-0"
          >
            Open coordination
          </button>
        </div>
        <div className="divide-y divide-[#E2E8F0]">
          {recentVolunteerActivity.length === 0 ? (
            <p className="px-5 py-6 text-center text-xs text-[#64748B]">
              No volunteer or allocation activity recorded yet.
            </p>
          ) : recentVolunteerActivity.map((event) => (
            <div
              key={event.id}
              className="px-5 py-3 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1.5"
            >
              <div className="min-w-0">
                <p className="text-sm font-medium text-[#101C2C]">{event.summary}</p>
                <p className="text-xs text-[#526071] mt-0.5">{event.detail}</p>
              </div>
              <div className="text-xs text-[#64748B] whitespace-nowrap sm:text-right shrink-0">
                <span className="font-medium text-[#526071]">{event.actor}</span>
                <span className="mx-1.5" aria-hidden="true">·</span>
                <span className="font-mono tabular-nums">{formatDateTime(event.timestamp)}</span>
              </div>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
