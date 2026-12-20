import { useMemo, useState } from 'react';
import { Check } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { AllocationRecommendation, ItemType } from '../types/domain';
import {
  formatDateTime,
  ITEM_TYPE_LABELS,
  priorityToTone,
} from '../utils/formatters';
import { MetricCard } from '../components/ui/MetricCard';
import { StatusTag } from '../components/ui/StatusTag';
import { ConfirmDialog } from '../components/ui/ConfirmDialog';
import { EmptyState } from '../components/ui/EmptyState';

import { canApproveAllocations } from '../services/rbac';

export function AllocationView() {
  const {
    state,
    connectionMode,
    authActor,
    allocationPlan,
    approveOneAllocation,
    approveAllAllocations,
    setActiveSection,
    pushToast,
  } = useApp();

  const isAdmin = canApproveAllocations(authActor.role);
  const [itemFilter, setItemFilter] = useState<'all' | ItemType>('all');
  const [customQuantities, setCustomQuantities] = useState<Record<string, string>>({});
  const [batchConfirmOpen, setBatchConfirmOpen] = useState(false);

  const visibleRecommendations = useMemo(() => {
    return allocationPlan.recommendations.filter(
      (rec) => itemFilter === 'all' || rec.itemType === itemFilter
    );
  }, [allocationPlan.recommendations, itemFilter]);

  const validateQty = (
    rec: AllocationRecommendation
  ): { qty: number; error: string | null } => {
    const rawStr = customQuantities[rec.id];
    const maxAllowed = Math.min(rec.donationAvailableBefore, rec.shelterShortageBefore);
    if (rawStr === undefined) {
      return { qty: rec.recommendedQuantity, error: null };
    }
    const trimmed = rawStr.trim();
    if (trimmed === '') {
      return { qty: 0, error: 'Enter a whole number.' };
    }
    const parsed = Number(trimmed);
    if (!Number.isFinite(parsed) || !Number.isInteger(parsed)) {
      return { qty: parsed, error: 'Quantity must be a whole number.' };
    }
    if (parsed < 1) {
      return { qty: parsed, error: 'Quantity must be at least 1.' };
    }
    if (parsed > maxAllowed) {
      return { qty: parsed, error: `Maximum allowed is ${maxAllowed}.` };
    }
    return { qty: parsed, error: null };
  };

  const getEffectiveQty = (rec: AllocationRecommendation): number => {
    const { qty, error } = validateQty(rec);
    return error ? rec.recommendedQuantity : qty;
  };

  const hasInvalidCustomQty = useMemo(
    () => visibleRecommendations.some((rec) => validateQty(rec).error !== null),
    [visibleRecommendations, customQuantities]
  );

  const totalSelectedUnits = useMemo(
    () => visibleRecommendations.reduce((sum, rec) => sum + getEffectiveQty(rec), 0),
    [visibleRecommendations, customQuantities]
  );

  const handleSingleApprove = (rec: AllocationRecommendation) => {
    const { qty, error } = validateQty(rec);
    if (error) {
      pushToast('error', 'Invalid quantity', error);
      return;
    }
    const ok = approveOneAllocation(rec, qty);
    if (ok) {
      setCustomQuantities((prev) => {
        const next = { ...prev };
        delete next[rec.id];
        return next;
      });
    }
  };

  const handleBatchApprove = () => {
    for (const rec of visibleRecommendations) {
      const { error } = validateQty(rec);
      if (error) {
        pushToast('error', 'Batch approval blocked', `${rec.shelterName}: ${error}`);
        setBatchConfirmOpen(false);
        return;
      }
    }
    const items = visibleRecommendations.map((rec) => ({
      recommendation: rec,
      quantity: validateQty(rec).qty,
    }));
    const ok = approveAllAllocations(items);
    if (ok) {
      setCustomQuantities({});
    }
    setBatchConfirmOpen(false);
  };

  return (
    <div className="space-y-5">
      {/* KPI summary row */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <MetricCard
          label="Available inventory"
          value={allocationPlan.totalAvailableInventory}
          subtext="Across active donations"
        />
        <MetricCard
          label="Recommended allocations"
          value={allocationPlan.totalRecommendedUnits}
          subtext={`${allocationPlan.recommendations.length} matched assignments`}
        />
        <MetricCard
          label="Remaining inventory"
          value={allocationPlan.remainingInventoryAfterPlan}
          subtext="After applying plan"
        />
        <MetricCard
          label="Unmet demand after plan"
          value={allocationPlan.totalUnmetAfter}
          subtext={`Down from ${allocationPlan.totalUnmetBefore} units`}
          accent={allocationPlan.totalUnmetAfter > 0 ? 'moderate' : 'fulfilled'}
        />
      </div>

      {/* Role notice & rules */}
      <div className="bg-white border border-[#E2E8F0] rounded-lg px-4 py-3 flex flex-col md:flex-row md:items-center md:justify-between gap-2 text-xs text-[#526071]">
        <p>
          Matches prioritize highest Warmth Gap Score, shelter urgency, and same-district pickup. Direct matches run before compatible supplemental substitutes (sleeping materials → blankets, warm clothing → jackets).
        </p>
        {!isAdmin && (
          <span className="font-medium text-[#101C2C] whitespace-nowrap shrink-0">
            {connectionMode === 'demo'
              ? 'Switch to Administrator demo role to approve'
              : 'Administrator role required to approve'}
          </span>
        )}
      </div>

      {/* Recommendations toolbar + table */}
      <section className="bg-white border border-[#E2E8F0] rounded-lg overflow-hidden">
        <div className="px-5 py-4 border-b border-[#E2E8F0] flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div>
            <h2 className="text-sm font-semibold text-[#101C2C]">
              Recommended allocation plan
            </h2>
            <p className="text-xs text-[#64748B] mt-0.5">
              Adjust quantities downward for partial allocations. Approvals deduct available stock and create volunteer pickup tasks.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <select
              aria-label="Filter recommendations by item type"
              value={itemFilter}
              onChange={(e) => setItemFilter(e.target.value as 'all' | ItemType)}
              className="px-3 py-1.5 text-xs font-medium text-[#101C2C] bg-white border border-[#CBD5E1] rounded-md cursor-pointer"
            >
              <option value="all">All item types</option>
              <option value="blankets">Blankets</option>
              <option value="jackets">Jackets</option>
              <option value="warm_clothing">Warm clothing</option>
              <option value="sleeping_materials">Sleeping materials</option>
            </select>
            {isAdmin && visibleRecommendations.length > 0 && (
              <button
                type="button"
                disabled={hasInvalidCustomQty}
                onClick={() => setBatchConfirmOpen(true)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-[#2563EB] hover:bg-[#1D4ED8] disabled:bg-[#93C5FD] disabled:cursor-not-allowed rounded-md transition-colors whitespace-nowrap shrink-0"
              >
                <Check className="w-3.5 h-3.5" />
                Approve plan ({totalSelectedUnits} units)
              </button>
            )}
          </div>
        </div>

        {visibleRecommendations.length === 0 ? (
          <div className="p-6">
            <EmptyState
              title="No allocation recommendations available"
              description={
                allocationPlan.totalUnmetBefore === 0
                  ? 'All registered shelter blanket and jacket requests are currently met.'
                  : 'Either no compatible inventory remains or the selected filter has no matches. Register more donations to cover unmet demand.'
              }
              actionLabel={
                itemFilter !== 'all' ? 'Show all items' : 'Go to Donations'
              }
              onAction={() => {
                if (itemFilter !== 'all') setItemFilter('all');
                else setActiveSection('donations');
              }}
            />
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-[#E2E8F0] bg-[#F8FAFC] text-left">
                  <th className="py-2.5 px-4 text-xs font-medium text-[#526071]">Priority / Shelter</th>
                  <th className="py-2.5 px-3 text-xs font-medium text-[#526071]">Source donation</th>
                  <th className="py-2.5 px-3 text-xs font-medium text-[#526071]">Match</th>
                  <th className="py-2.5 px-3 text-xs font-medium text-[#526071] text-right">Qty</th>
                  <th className="py-2.5 px-3 text-xs font-medium text-[#526071]">Rationale</th>
                  {isAdmin && (
                    <th className="py-2.5 px-4 text-xs font-medium text-[#526071] text-right">Action</th>
                  )}
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E2E8F0]">
                {visibleRecommendations.map((rec) => {
                  const maxAllowed = Math.min(
                    rec.donationAvailableBefore,
                    rec.shelterShortageBefore
                  );
                  const qtyCheck = validateQty(rec);
                  const displayQty =
                    customQuantities[rec.id] !== undefined
                      ? customQuantities[rec.id]
                      : String(rec.recommendedQuantity);
                  const remainingAfter = rec.shelterShortageBefore - (qtyCheck.error ? 0 : qtyCheck.qty);

                  return (
                    <tr key={rec.id} className="hover:bg-[#F8FAFC] transition-colors align-top">
                      <td className="py-3 px-4">
                        <div className="flex items-center gap-2">
                          <span className="font-mono text-xs font-semibold text-[#101C2C] tabular-nums">
                            {rec.warmthGapScore}
                          </span>
                          <StatusTag
                            label={rec.priority}
                            tone={priorityToTone(rec.priority)}
                          />
                        </div>
                        <p className="mt-1 font-medium text-[#101C2C] whitespace-nowrap">
                          {rec.shelterName}
                        </p>
                        <p className="text-xs text-[#64748B]">{rec.shelterDistrict}</p>
                      </td>
                      <td className="py-3 px-3">
                        <p className="text-xs font-medium text-[#101C2C] whitespace-nowrap">
                          {rec.donorName}
                        </p>
                        <p className="text-xs text-[#64748B] font-mono">
                          {rec.donationId} · {rec.donationAvailableBefore} avail
                        </p>
                      </td>
                      <td className="py-3 px-3 whitespace-nowrap">
                        <p className="text-xs text-[#101C2C]">
                          {ITEM_TYPE_LABELS[rec.itemType]} → {rec.targetNeedType}
                        </p>
                        <div className="mt-1">
                          <StatusTag
                            label={rec.compatibility === 'direct' ? 'Direct' : 'Supplemental'}
                            tone={rec.compatibility === 'direct' ? 'cobalt' : 'neutral'}
                            showDot={false}
                          />
                        </div>
                      </td>
                      <td className="py-3 px-3 text-right whitespace-nowrap">
                        {isAdmin ? (
                          <div className="inline-flex flex-col items-end gap-1">
                            <input
                              type="number"
                              aria-label={`Quantity for ${rec.shelterName} from ${rec.donationId}`}
                              min={1}
                              max={maxAllowed}
                              step={1}
                              value={displayQty}
                              onChange={(e) => {
                                setCustomQuantities((prev) => ({
                                  ...prev,
                                  [rec.id]: e.target.value,
                                }));
                              }}
                              className={`w-16 px-2 py-1 text-right font-mono text-xs font-semibold text-[#101C2C] bg-white border rounded tabular-nums ${
                                qtyCheck.error ? 'border-[#DC2626]' : 'border-[#CBD5E1]'
                              }`}
                            />
                            {qtyCheck.error ? (
                              <span className="text-[11px] text-[#DC2626] max-w-[140px] whitespace-normal text-right leading-tight">
                                {qtyCheck.error}
                              </span>
                            ) : (
                              <span className="text-[11px] text-[#64748B] tabular-nums">
                                Left: {remainingAfter}
                              </span>
                            )}
                          </div>
                        ) : (
                          <div className="font-mono text-xs tabular-nums">
                            <span className="font-semibold text-[#101C2C]">{rec.recommendedQuantity}</span>
                            <p className="text-[11px] text-[#64748B]">
                              Left: {rec.shelterShortageBefore - rec.recommendedQuantity}
                            </p>
                          </div>
                        )}
                      </td>
                      <td className="py-3 px-3 text-xs text-[#526071] max-w-xs leading-relaxed">
                        {rec.reason}
                      </td>
                      {isAdmin && (
                        <td className="py-3 px-4 text-right whitespace-nowrap">
                          <button
                            type="button"
                            disabled={Boolean(qtyCheck.error)}
                            onClick={() => handleSingleApprove(rec)}
                            className="px-3 py-1.5 text-xs font-medium text-[#2563EB] bg-white border border-[#BFDBFE] rounded-md hover:bg-[#EFF6FF] disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
                          >
                            Approve
                          </button>
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Unmet demand & Approved ledger */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4">
        <section className="xl:col-span-6 bg-white border border-[#E2E8F0] rounded-lg overflow-hidden">
          <div className="px-5 py-4 border-b border-[#E2E8F0]">
            <h2 className="text-sm font-semibold text-[#101C2C]">
              Unfulfilled shelter demand after plan
            </h2>
            <p className="text-xs text-[#64748B] mt-0.5">
              Remaining gaps if all recommended allocations above are approved.
            </p>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-[#E2E8F0] bg-[#F8FAFC] text-left">
                  <th className="py-2.5 px-4 text-xs font-medium text-[#526071]">Shelter</th>
                  <th className="py-2.5 px-3 text-xs font-medium text-[#526071] text-right">Blankets unmet</th>
                  <th className="py-2.5 px-3 text-xs font-medium text-[#526071] text-right">Jackets unmet</th>
                  <th className="py-2.5 px-4 text-xs font-medium text-[#526071] text-right">Total unmet</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E2E8F0]">
                {allocationPlan.unmetDemandByShelter.length === 0 ? (
                  <tr>
                    <td colSpan={4} className="py-6 px-4 text-center text-xs text-[#64748B]">
                      No shelters registered yet.
                    </td>
                  </tr>
                ) : allocationPlan.unmetDemandByShelter.map((row) => (
                  <tr key={row.shelterId}>
                    <td className="py-2.5 px-4">
                      <p className="text-xs font-medium text-[#101C2C] whitespace-nowrap">
                        {row.shelterName}
                      </p>
                      <p className="text-[11px] text-[#64748B]">
                        Score {row.warmthGapScore} · {row.priority}
                      </p>
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono text-xs tabular-nums text-[#526071]">
                      {row.blanketUnmet}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono text-xs tabular-nums text-[#526071]">
                      {row.jacketUnmet}
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono text-xs font-semibold tabular-nums">
                      {row.totalUnmet > 0 ? (
                        <span className="text-[#DC2626]">{row.totalUnmet}</span>
                      ) : (
                        <span className="text-[#16A34A]">0</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        <section className="xl:col-span-6 bg-white border border-[#E2E8F0] rounded-lg overflow-hidden">
          <div className="px-5 py-4 border-b border-[#E2E8F0]">
            <h2 className="text-sm font-semibold text-[#101C2C]">
              Approved allocation history
            </h2>
            <p className="text-xs text-[#64748B] mt-0.5">
              Each approval creates a pickup task in Volunteer Coordination.
            </p>
          </div>
          <div className="divide-y divide-[#E2E8F0] max-h-80 overflow-y-auto">
            {state.allocations.length === 0 ? (
              <p className="px-5 py-6 text-center text-xs text-[#64748B]">
                No allocations have been approved yet.
              </p>
            ) : state.allocations.map((alc) => (
              <div key={alc.id} className="px-5 py-3 flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-[#101C2C]">
                    {alc.shelterName}
                    <span className="ml-2 font-mono font-normal text-[#64748B]">
                      {alc.id}
                    </span>
                  </p>
                  <p className="text-xs text-[#526071] mt-0.5">
                    {alc.quantity} {ITEM_TYPE_LABELS[alc.itemType].toLowerCase()} from {alc.donorName} ({alc.donationId})
                  </p>
                  <p className="text-[11px] text-[#64748B] font-mono mt-0.5 tabular-nums">
                    {formatDateTime(alc.approvedAt)} · Task {alc.pickupTaskId}
                  </p>
                </div>
                <StatusTag
                  label={alc.compatibility === 'direct' ? 'Direct' : 'Supplemental'}
                  tone={alc.compatibility === 'direct' ? 'fulfilled' : 'neutral'}
                  showDot={false}
                />
              </div>
            ))}
          </div>
        </section>
      </div>

      <ConfirmDialog
        open={batchConfirmOpen}
        onCancel={() => setBatchConfirmOpen(false)}
        onConfirm={handleBatchApprove}
        title="Approve recommended allocation plan?"
        description={`This approves ${visibleRecommendations.length} allocation(s) totaling ${totalSelectedUnits} units, updates donation balances and shelter inventory, and generates available pickup tasks for volunteers.`}
        confirmLabel="Approve allocations"
      />
    </div>
  );
}
