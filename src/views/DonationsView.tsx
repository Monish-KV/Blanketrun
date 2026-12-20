import React, { useMemo, useState } from 'react';
import { Plus, Search } from 'lucide-react';
import { useApp } from '../context/AppContext';
import {
  Donation,
  DonationCondition,
  DonationFormInput,
  DonationStatus,
  ItemType,
} from '../types/domain';
import {
  CONDITION_LABELS,
  formatDateShort,
  formatDateTime,
  ITEM_TYPE_LABELS,
} from '../utils/formatters';
import { StatusTag } from '../components/ui/StatusTag';
import { Modal } from '../components/ui/Modal';
import { ConfirmDialog } from '../components/ui/ConfirmDialog';
import { EmptyState } from '../components/ui/EmptyState';
import {
  getAllocatedQuantityFromRecords,
  getDonationAllocatedQuantity,
  getMaxAvailableQuantity,
} from '../services/donationService';
import { canCreateDonation, canManageDonation } from '../services/rbac';

const EMPTY_DONATION: DonationFormInput = {
  donorName: '',
  donorOrganization: '',
  donorContact: '',
  itemType: 'blankets',
  totalQuantity: 25,
  condition: 'new',
  pickupLocation: '',
  pickupDistrict: '',
  notes: '',
};

const INPUT_CLASS =
  'w-full px-3 py-2 text-sm text-[#101C2C] bg-white border border-[#CBD5E1] rounded-md placeholder:text-[#94A3B8] hover:border-[#94A3B8] transition-colors';
const LABEL_CLASS = 'block text-xs font-medium text-[#526071] mb-1';

function statusTagForDonation(status: DonationStatus) {
  if (status === 'available') return <StatusTag label="Available" tone="fulfilled" />;
  if (status === 'partially_allocated') return <StatusTag label="Partially allocated" tone="moderate" />;
  return <StatusTag label="Allocated" tone="neutral" />;
}

export function DonationsView() {
  const {
    state,
    connectionMode,
    authActor,
    addDonation,
    editDonation,
    adjustDonationAvailable,
    removeDonation,
  } = useApp();

  const canCreate = canCreateDonation(authActor.role);

  const [search, setSearch] = useState('');
  const [itemFilter, setItemFilter] = useState<'all' | ItemType>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | DonationStatus>('all');

  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<Donation | null>(null);
  const [form, setForm] = useState<DonationFormInput>(EMPTY_DONATION);
  const [totalQtyInput, setTotalQtyInput] = useState(String(EMPTY_DONATION.totalQuantity));
  const [formError, setFormError] = useState<string | null>(null);

  const [qtyTarget, setQtyTarget] = useState<Donation | null>(null);
  const [qtyInput, setQtyInput] = useState('0');
  const [qtyError, setQtyError] = useState<string | null>(null);

  const [historyTarget, setHistoryTarget] = useState<Donation | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Donation | null>(null);

  const filteredDonations = useMemo(() => {
    const q = search.trim().toLowerCase();
    return state.donations
      .filter((d) => {
        if (itemFilter !== 'all' && d.itemType !== itemFilter) return false;
        if (statusFilter !== 'all' && d.status !== statusFilter) return false;
        if (!q) return true;
        return (
          d.id.toLowerCase().includes(q) ||
          d.donorName.toLowerCase().includes(q) ||
          (d.donorOrganization ?? '').toLowerCase().includes(q) ||
          d.pickupLocation.toLowerCase().includes(q) ||
          d.pickupDistrict.toLowerCase().includes(q)
        );
      })
      .sort((a, b) => b.registeredDate.localeCompare(a.registeredDate));
  }, [state.donations, search, itemFilter, statusFilter]);

  const totalAvailableUnits = useMemo(
    () => filteredDonations.reduce((sum, d) => sum + d.availableQuantity, 0),
    [filteredDonations]
  );

  const openRegister = () => {
    setEditing(null);
    setForm(EMPTY_DONATION);
    setTotalQtyInput(String(EMPTY_DONATION.totalQuantity));
    setFormError(null);
    setFormOpen(true);
  };

  const openEdit = (d: Donation) => {
    setEditing(d);
    setForm({
      donorName: d.donorName,
      donorOrganization: d.donorOrganization ?? '',
      donorContact: d.donorContact,
      itemType: d.itemType,
      totalQuantity: d.totalQuantity,
      availableQuantity: d.availableQuantity,
      condition: d.condition,
      pickupLocation: d.pickupLocation,
      pickupDistrict: d.pickupDistrict,
      notes: d.notes ?? '',
    });
    setTotalQtyInput(String(d.totalQuantity));
    setFormError(null);
    setFormOpen(true);
  };

  const openQtyModal = (d: Donation) => {
    setQtyTarget(d);
    setQtyInput(String(d.availableQuantity));
    setQtyError(null);
  };

  const editingAllocatedFromRecords = editing
    ? getAllocatedQuantityFromRecords(state.allocations, editing.id)
    : 0;
  const editingAllocatedTotal = editing
    ? getDonationAllocatedQuantity(state, editing)
    : 0;

  const qtyTargetAllocated = qtyTarget
    ? getDonationAllocatedQuantity(state, qtyTarget)
    : 0;
  const qtyTargetMaxAvailable = qtyTarget
    ? getMaxAvailableQuantity(state, qtyTarget)
    : 0;

  const handleFormSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (
      !form.donorName.trim() ||
      !form.donorContact.trim() ||
      !form.pickupDistrict.trim() ||
      !form.pickupLocation.trim()
    ) {
      setFormError('Donor name, contact info, pickup district, and pickup address are required.');
      return;
    }
    const parsedTotal = totalQtyInput.trim() === '' ? NaN : Number(totalQtyInput);
    if (!Number.isFinite(parsedTotal) || !Number.isInteger(parsedTotal)) {
      setFormError('Total quantity must be a whole number (no decimals).');
      return;
    }
    if (parsedTotal <= 0) {
      setFormError('Total quantity must be greater than 0.');
      return;
    }
    if (editing && editingAllocatedFromRecords > 0 && parsedTotal !== editing.totalQuantity) {
      setFormError(
        `Total quantity cannot be changed after allocations have been recorded (original total: ${editing.totalQuantity}, allocated: ${editingAllocatedFromRecords}).`
      );
      return;
    }
    if (editing && parsedTotal < editingAllocatedTotal) {
      setFormError(
        `Total quantity cannot be less than already-allocated units (${editingAllocatedTotal}).`
      );
      return;
    }
    const payload: DonationFormInput = {
      ...form,
      totalQuantity: parsedTotal,
    };
    const ok = editing ? editDonation(editing.id, payload) : addDonation(payload);
    if (ok) {
      setFormOpen(false);
      setFormError(null);
    }
  };

  const handleQtySubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!qtyTarget) return;
    const trimmed = qtyInput.trim();
    const parsed = trimmed === '' ? NaN : Number(trimmed);
    if (!Number.isFinite(parsed) || !Number.isInteger(parsed) || parsed < 0) {
      setQtyError('Available quantity must be a non-negative whole number.');
      return;
    }
    if (parsed > qtyTargetMaxAvailable) {
      setQtyError(
        qtyTargetMaxAvailable === 0
          ? `Cannot set available quantity to ${parsed}: all ${qtyTarget.totalQuantity} units are already allocated. Maximum available quantity is 0.`
          : `Cannot set available quantity to ${parsed}: ${qtyTargetAllocated} of ${qtyTarget.totalQuantity} units are already allocated. Maximum available quantity is ${qtyTargetMaxAvailable}.`
      );
      return;
    }
    const ok = adjustDonationAvailable(qtyTarget.id, parsed);
    if (ok) setQtyTarget(null);
  };

  const linkedAllocations = useMemo(() => {
    if (!historyTarget) return [];
    return state.allocations.filter((a) => a.donationId === historyTarget.id);
  }, [historyTarget, state.allocations]);

  const linkedTasks = useMemo(() => {
    if (!historyTarget) return [];
    return state.pickupTasks.filter((t) => t.donationId === historyTarget.id);
  }, [historyTarget, state.pickupTasks]);

  return (
    <div className="space-y-4">
      {/* Toolbar */}
      <div className="bg-white border border-[#E2E8F0] rounded-lg p-4 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
        <div className="flex flex-col sm:flex-row sm:items-center gap-2.5 flex-1">
          <div className="relative flex-1 max-w-sm">
            <Search className="w-4 h-4 text-[#64748B] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search ID, donor, district..."
              className="w-full pl-9 pr-3 py-2 text-sm text-[#101C2C] bg-white border border-[#CBD5E1] rounded-md placeholder:text-[#94A3B8]"
            />
          </div>

          <select
            aria-label="Filter by item type"
            value={itemFilter}
            onChange={(e) => setItemFilter(e.target.value as 'all' | ItemType)}
            className="px-3 py-2 text-sm text-[#101C2C] bg-white border border-[#CBD5E1] rounded-md cursor-pointer"
          >
            <option value="all">All item types</option>
            <option value="blankets">Blankets</option>
            <option value="jackets">Jackets</option>
            <option value="warm_clothing">Warm clothing</option>
            <option value="sleeping_materials">Sleeping materials</option>
          </select>

          <select
            aria-label="Filter by status"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as 'all' | DonationStatus)}
            className="px-3 py-2 text-sm text-[#101C2C] bg-white border border-[#CBD5E1] rounded-md cursor-pointer"
          >
            <option value="all">All statuses</option>
            <option value="available">Available</option>
            <option value="partially_allocated">Partially allocated</option>
            <option value="allocated">Allocated</option>
          </select>
        </div>

        <div className="flex items-center gap-3 shrink-0">
          <span className="text-xs text-[#64748B] tabular-nums whitespace-nowrap">
            {filteredDonations.length} donations · {totalAvailableUnits} available
          </span>
          {canCreate && (
            <button
              type="button"
              onClick={openRegister}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-medium text-white bg-[#2563EB] hover:bg-[#1D4ED8] rounded-md transition-colors whitespace-nowrap shrink-0"
            >
              <Plus className="w-4 h-4" />
              Register donation
            </button>
          )}
        </div>
      </div>

      {!canCreate && (
        <div className="bg-white border border-[#E2E8F0] rounded-lg px-4 py-2.5 text-xs text-[#526071]">
          {connectionMode === 'demo' ? (
            <>
              Read-only view for your current demo role. Switch to <span className="font-medium text-[#101C2C]">Donor</span> (owns DON-401 & DON-404) or <span className="font-medium text-[#101C2C]">Administrator</span> to register or edit donations.
            </>
          ) : (
            <>Read-only view. Only Donors and Administrators can register or edit donations.</>
          )}
        </div>
      )}

      {/* Donations table */}
      {filteredDonations.length === 0 ? (
        <EmptyState
          title="No donations match your filters"
          description="Clear search or status filters to view all registered winter-relief supplies."
          actionLabel="Clear filters"
          onAction={() => {
            setSearch('');
            setItemFilter('all');
            setStatusFilter('all');
          }}
        />
      ) : (
        <div className="bg-white border border-[#E2E8F0] rounded-lg overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-[#E2E8F0] bg-[#F8FAFC] text-left">
                  <th className="py-2.5 px-4 text-xs font-medium text-[#526071]">ID / Donor</th>
                  <th className="py-2.5 px-3 text-xs font-medium text-[#526071]">Item type</th>
                  <th className="py-2.5 px-3 text-xs font-medium text-[#526071] text-right">Available / Total</th>
                  <th className="py-2.5 px-3 text-xs font-medium text-[#526071]">Condition</th>
                  <th className="py-2.5 px-3 text-xs font-medium text-[#526071]">Pickup location</th>
                  <th className="py-2.5 px-3 text-xs font-medium text-[#526071]">Status</th>
                  <th className="py-2.5 px-3 text-xs font-medium text-[#526071]">Registered</th>
                  <th className="py-2.5 px-4 text-xs font-medium text-[#526071] text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E2E8F0]">
                {filteredDonations.map((donation) => (
                  <tr key={donation.id} className="hover:bg-[#F8FAFC] transition-colors">
                    <td className="py-3 px-4">
                      <button
                        type="button"
                        onClick={() => setHistoryTarget(donation)}
                        className="font-medium text-[#101C2C] hover:text-[#2563EB] text-left transition-colors"
                      >
                        {donation.donorOrganization || donation.donorName}
                      </button>
                      <p className="text-xs text-[#64748B] font-mono">{donation.id}</p>
                    </td>
                    <td className="py-3 px-3 text-xs text-[#101C2C] whitespace-nowrap">
                      {ITEM_TYPE_LABELS[donation.itemType]}
                    </td>
                    <td className="py-3 px-3 text-right font-mono text-xs tabular-nums whitespace-nowrap">
                      <span className={donation.availableQuantity > 0 ? 'font-semibold text-[#101C2C]' : 'text-[#64748B]'}>
                        {donation.availableQuantity}
                      </span>
                      <span className="text-[#64748B]"> / {donation.totalQuantity}</span>
                    </td>
                    <td className="py-3 px-3 text-xs text-[#526071] whitespace-nowrap">
                      {CONDITION_LABELS[donation.condition]}
                    </td>
                    <td className="py-3 px-3 text-xs text-[#526071]">
                      <p className="text-[#101C2C] truncate max-w-[200px]">{donation.pickupLocation}</p>
                      <p className="text-[#64748B]">{donation.pickupDistrict}</p>
                    </td>
                    <td className="py-3 px-3">{statusTagForDonation(donation.status)}</td>
                    <td className="py-3 px-3 text-xs text-[#64748B] whitespace-nowrap tabular-nums">
                      {formatDateShort(donation.registeredDate)}
                    </td>
                    <td className="py-3 px-4 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-3 text-xs font-medium">
                        <button
                          type="button"
                          onClick={() => setHistoryTarget(donation)}
                          className="text-[#526071] hover:text-[#101C2C]"
                        >
                          History
                        </button>
                        {canManageDonation(authActor, donation) && (
                          <>
                            <button
                              type="button"
                              onClick={() => openQtyModal(donation)}
                              className="text-[#2563EB] hover:underline"
                            >
                              Quantity
                            </button>
                            <button
                              type="button"
                              onClick={() => openEdit(donation)}
                              className="text-[#526071] hover:text-[#101C2C]"
                            >
                              Edit
                            </button>
                            <button
                              type="button"
                              onClick={() => setDeleteTarget(donation)}
                              className="text-[#DC2626] hover:underline"
                            >
                              Delete
                            </button>
                          </>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Register / Edit Donation Modal */}
      <Modal
        open={formOpen}
        onClose={() => setFormOpen(false)}
        title={editing ? `Edit ${editing.id}` : 'Register donation'}
        subtitle="Provide accurate item counts and pickup details. Allocations never exceed available quantity."
        maxWidthClass="max-w-xl"
        footer={
          <>
            <button
              type="button"
              onClick={() => setFormOpen(false)}
              className="px-3.5 py-2 text-sm font-medium text-[#101C2C] bg-white border border-[#CBD5E1] rounded-md hover:bg-[#F5F7FA]"
            >
              Cancel
            </button>
            <button
              type="submit"
              form="donation-form"
              className="px-4 py-2 text-sm font-medium text-white bg-[#2563EB] hover:bg-[#1D4ED8] rounded-md"
            >
              {editing ? 'Save changes' : 'Register donation'}
            </button>
          </>
        }
      >
        <form id="donation-form" onSubmit={handleFormSubmit} noValidate className="space-y-4">
          {formError && (
            <div className="px-3 py-2 text-xs text-[#B91C1C] bg-[#FEF2F2] border border-[#FECACA] rounded-md">
              {formError}
            </div>
          )}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className={LABEL_CLASS} htmlFor="dn-name">Donor name</label>
              <input
                id="dn-name"
                required
                className={INPUT_CLASS}
                value={form.donorName}
                onChange={(e) => setForm({ ...form, donorName: e.target.value })}
              />
            </div>
            <div>
              <label className={LABEL_CLASS} htmlFor="dn-org">Organization (optional)</label>
              <input
                id="dn-org"
                className={INPUT_CLASS}
                value={form.donorOrganization ?? ''}
                onChange={(e) => setForm({ ...form, donorOrganization: e.target.value })}
              />
            </div>
            <div className="sm:col-span-2">
              <label className={LABEL_CLASS} htmlFor="dn-contact">Contact email or phone</label>
              <input
                id="dn-contact"
                required
                className={INPUT_CLASS}
                value={form.donorContact}
                onChange={(e) => setForm({ ...form, donorContact: e.target.value })}
              />
            </div>
            <div>
              <label className={LABEL_CLASS} htmlFor="dn-item">Item type</label>
              <select
                id="dn-item"
                className={INPUT_CLASS}
                value={form.itemType}
                onChange={(e) => setForm({ ...form, itemType: e.target.value as ItemType })}
              >
                <option value="blankets">Blankets</option>
                <option value="jackets">Jackets</option>
                <option value="warm_clothing">Warm clothing</option>
                <option value="sleeping_materials">Sleeping materials</option>
              </select>
            </div>
            <div>
              <label className={LABEL_CLASS} htmlFor="dn-cond">Condition</label>
              <select
                id="dn-cond"
                className={INPUT_CLASS}
                value={form.condition}
                onChange={(e) =>
                  setForm({ ...form, condition: e.target.value as DonationCondition })
                }
              >
                <option value="new">New</option>
                <option value="gently_used">Gently used</option>
                <option value="refurbished">Refurbished</option>
              </select>
            </div>
            <div>
              <label className={LABEL_CLASS} htmlFor="dn-total">Total quantity</label>
              <input
                id="dn-total"
                type="number"
                min={1}
                step={1}
                required
                disabled={Boolean(editing && editingAllocatedFromRecords > 0)}
                className={`${INPUT_CLASS} font-mono tabular-nums disabled:bg-[#F8FAFC] disabled:text-[#64748B] disabled:cursor-not-allowed`}
                value={totalQtyInput}
                onChange={(e) => {
                  setTotalQtyInput(e.target.value);
                  setFormError(null);
                }}
              />
              {editing && editingAllocatedFromRecords > 0 && (
                <p className="mt-1 text-[11px] text-[#64748B]">
                  Locked to preserve allocation history ({editingAllocatedFromRecords} allocated).
                </p>
              )}
            </div>
            <div>
              <label className={LABEL_CLASS} htmlFor="dn-district">Pickup district</label>
              <input
                id="dn-district"
                required
                className={INPUT_CLASS}
                value={form.pickupDistrict}
                onChange={(e) => setForm({ ...form, pickupDistrict: e.target.value })}
              />
            </div>
            <div className="sm:col-span-2">
              <label className={LABEL_CLASS} htmlFor="dn-loc">Pickup address / dock</label>
              <input
                id="dn-loc"
                required
                className={INPUT_CLASS}
                value={form.pickupLocation}
                onChange={(e) => setForm({ ...form, pickupLocation: e.target.value })}
              />
            </div>
            <div className="sm:col-span-2">
              <label className={LABEL_CLASS} htmlFor="dn-notes">Notes (optional)</label>
              <textarea
                id="dn-notes"
                rows={2}
                className={INPUT_CLASS}
                value={form.notes ?? ''}
                onChange={(e) => setForm({ ...form, notes: e.target.value })}
              />
            </div>
          </div>
        </form>
      </Modal>

      {/* Adjust available quantity modal */}
      <Modal
        open={Boolean(qtyTarget)}
        onClose={() => setQtyTarget(null)}
        title={`Update available quantity — ${qtyTarget?.id ?? ''}`}
        subtitle={
          qtyTarget
            ? `Total: ${qtyTarget.totalQuantity} · Allocated: ${qtyTargetAllocated} · Max available: ${qtyTargetMaxAvailable} ${ITEM_TYPE_LABELS[qtyTarget.itemType].toLowerCase()}`
            : undefined
        }
        maxWidthClass="max-w-md"
        footer={
          <>
            <button
              type="button"
              onClick={() => setQtyTarget(null)}
              className="px-3.5 py-2 text-sm font-medium text-[#101C2C] bg-white border border-[#CBD5E1] rounded-md hover:bg-[#F5F7FA]"
            >
              Cancel
            </button>
            <button
              type="submit"
              form="qty-form"
              className="px-4 py-2 text-sm font-medium text-white bg-[#2563EB] hover:bg-[#1D4ED8] rounded-md"
            >
              Save quantity
            </button>
          </>
        }
      >
        {qtyTarget && (
          <form id="qty-form" onSubmit={handleQtySubmit} noValidate className="space-y-3">
            {qtyError && (
              <div className="px-3 py-2 text-xs text-[#B91C1C] bg-[#FEF2F2] border border-[#FECACA] rounded-md">
                {qtyError}
              </div>
            )}
            <div>
              <label className={LABEL_CLASS} htmlFor="qty-input">
                Available units (0 to {qtyTargetMaxAvailable})
              </label>
              <input
                id="qty-input"
                type="number"
                min={0}
                max={qtyTargetMaxAvailable}
                step={1}
                required
                className={`${INPUT_CLASS} font-mono tabular-nums`}
                value={qtyInput}
                onChange={(e) => {
                  setQtyInput(e.target.value);
                  setQtyError(null);
                }}
              />
            </div>
            <p className="text-xs text-[#526071]">
              Previously allocated stock ({qtyTargetAllocated} unit{qtyTargetAllocated === 1 ? '' : 's'}) cannot be restored through editing. Setting available stock to 0 marks this donation as allocated.
            </p>
          </form>
        )}
      </Modal>

      {/* Donation history modal */}
      <Modal
        open={Boolean(historyTarget)}
        onClose={() => setHistoryTarget(null)}
        title={`Donation history — ${historyTarget?.id ?? ''}`}
        subtitle={
          historyTarget
            ? `${historyTarget.donorOrganization || historyTarget.donorName} · ${ITEM_TYPE_LABELS[historyTarget.itemType]}`
            : undefined
        }
        maxWidthClass="max-w-xl"
        footer={
          <button
            type="button"
            onClick={() => setHistoryTarget(null)}
            className="px-3.5 py-2 text-sm font-medium text-[#101C2C] bg-white border border-[#CBD5E1] rounded-md hover:bg-[#F5F7FA]"
          >
            Close
          </button>
        }
      >
        {historyTarget && (
          <div className="space-y-4">
            <div className="grid grid-cols-3 gap-3">
              <div className="border border-[#E2E8F0] rounded-md p-3">
                <p className="text-xs text-[#64748B]">Total units</p>
                <p className="mt-1 font-mono text-base font-semibold text-[#101C2C] tabular-nums">
                  {historyTarget.totalQuantity}
                </p>
              </div>
              <div className="border border-[#E2E8F0] rounded-md p-3">
                <p className="text-xs text-[#64748B]">Available</p>
                <p className="mt-1 font-mono text-base font-semibold text-[#101C2C] tabular-nums">
                  {historyTarget.availableQuantity}
                </p>
              </div>
              <div className="border border-[#E2E8F0] rounded-md p-3">
                <p className="text-xs text-[#64748B]">Allocated</p>
                <p className="mt-1 font-mono text-base font-semibold text-[#101C2C] tabular-nums">
                  {getDonationAllocatedQuantity(state, historyTarget)}
                </p>
              </div>
            </div>

            <div className="text-xs text-[#526071] space-y-1 border border-[#E2E8F0] rounded-md p-3 bg-[#F8FAFC]">
              <p><span className="font-medium text-[#101C2C]">Contact:</span> {historyTarget.donorContact}</p>
              <p><span className="font-medium text-[#101C2C]">Pickup:</span> {historyTarget.pickupLocation}, {historyTarget.pickupDistrict}</p>
              <p><span className="font-medium text-[#101C2C]">Condition:</span> {CONDITION_LABELS[historyTarget.condition]}</p>
              {historyTarget.notes && (
                <p><span className="font-medium text-[#101C2C]">Notes:</span> {historyTarget.notes}</p>
              )}
            </div>

            <div>
              <h3 className="text-xs font-semibold text-[#101C2C] mb-2">Approved allocations</h3>
              {linkedAllocations.length === 0 ? (
                <p className="text-xs text-[#64748B] border border-[#E2E8F0] rounded-md px-3 py-4 text-center">
                  No allocations have been approved from this donation yet.
                </p>
              ) : (
                <div className="border border-[#E2E8F0] rounded-md divide-y divide-[#E2E8F0]">
                  {linkedAllocations.map((alc) => (
                    <div key={alc.id} className="px-3 py-2.5 flex items-center justify-between gap-3">
                      <div className="min-w-0">
                        <p className="text-xs font-medium text-[#101C2C]">{alc.shelterName}</p>
                        <p className="text-[11px] text-[#64748B] font-mono">
                          {alc.id} · {formatDateTime(alc.approvedAt)} · Task {alc.pickupTaskId}
                        </p>
                      </div>
                      <span className="font-mono text-xs font-semibold text-[#101C2C] tabular-nums shrink-0">
                        {alc.quantity} units
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div>
              <h3 className="text-xs font-semibold text-[#101C2C] mb-2">Linked pickup tasks</h3>
              {linkedTasks.length === 0 ? (
                <p className="text-xs text-[#64748B] border border-[#E2E8F0] rounded-md px-3 py-4 text-center">
                  No pickup tasks created yet.
                </p>
              ) : (
                <div className="border border-[#E2E8F0] rounded-md divide-y divide-[#E2E8F0]">
                  {linkedTasks.map((t) => (
                    <div key={t.id} className="px-3 py-2.5 flex items-center justify-between gap-3">
                      <div>
                        <p className="text-xs font-medium text-[#101C2C]">
                          <span className="font-mono">{t.id}</span> → {t.shelterName}
                        </p>
                        <p className="text-[11px] text-[#64748B]">
                          {t.assignedVolunteer ?? 'Unassigned'} · {t.quantity} units
                        </p>
                      </div>
                      <StatusTag
                        label={t.status}
                        tone={
                          t.status === 'Delivered'
                            ? 'fulfilled'
                            : t.status === 'Available'
                            ? 'moderate'
                            : 'cobalt'
                        }
                      />
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}
      </Modal>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onCancel={() => setDeleteTarget(null)}
        onConfirm={() => {
          if (deleteTarget) removeDonation(deleteTarget.id);
          setDeleteTarget(null);
        }}
        title={`Delete donation ${deleteTarget?.id ?? ''}?`}
        description="This permanently removes the donation record. Donations with active pickup tasks or recorded allocations cannot be deleted."
        confirmLabel="Delete donation"
        destructive
      />
    </div>
  );
}
