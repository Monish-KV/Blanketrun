import React, { useEffect, useMemo, useState } from 'react';
import { Plus, Search } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { Shelter, ShelterFormInput, UrgencyLevel } from '../types/domain';
import {
  computeShelterShortages,
  formatDateTime,
  priorityToTone,
  URGENCY_LABELS,
} from '../utils/formatters';
import { StatusTag } from '../components/ui/StatusTag';
import { Modal } from '../components/ui/Modal';
import { ConfirmDialog } from '../components/ui/ConfirmDialog';
import { EmptyState } from '../components/ui/EmptyState';
import {
  canCreateShelter,
  canDeleteShelter,
  canManageShelter,
} from '../services/rbac';

const EMPTY_FORM: ShelterFormInput = {
  name: '',
  district: '',
  address: '',
  totalResidents: 40,
  residentsRequiringProtection: 20,
  usableBlankets: 10,
  usableJackets: 10,
  requestedBlankets: 30,
  requestedJackets: 25,
  urgency: 'moderate',
  contactName: '',
  contactPhone: '',
  contactEmail: '',
  notes: '',
  overnightLowC: 4,
  windChillC: 1,
  weatherCondition: 'Cold & hazy',
};

const INPUT_CLASS =
  'w-full px-3 py-2 text-sm text-[#101C2C] bg-white border border-[#CBD5E1] rounded-md placeholder:text-[#94A3B8] hover:border-[#94A3B8] transition-colors';
const LABEL_CLASS = 'block text-xs font-medium text-[#526071] mb-1';

export function SheltersView() {
  const {
    state,
    connectionMode,
    authActor,
    warmthGaps,
    addShelter,
    editShelter,
    saveShelterInventory,
    removeShelter,
    selectedShelterId,
    setSelectedShelterId,
  } = useApp();

  const canCreate = canCreateShelter(authActor.role);
  const canDelete = canDeleteShelter(authActor.role);
  const canManageAny =
    authActor.role === 'administrator' || authActor.role === 'shelter_manager';

  const [search, setSearch] = useState('');
  const [urgencyFilter, setUrgencyFilter] = useState<'all' | UrgencyLevel>('all');
  const [sortBy, setSortBy] = useState<'score' | 'shortage' | 'name' | 'residents'>('score');

  const [formOpen, setFormOpen] = useState(false);
  const [editingShelter, setEditingShelter] = useState<Shelter | null>(null);
  const [form, setForm] = useState<ShelterFormInput>(EMPTY_FORM);
  const [formError, setFormError] = useState<string | null>(null);

  const [viewingShelter, setViewingShelter] = useState<Shelter | null>(null);
  const [inventoryShelter, setInventoryShelter] = useState<Shelter | null>(null);
  const [invForm, setInvForm] = useState({
    usableBlankets: 0,
    usableJackets: 0,
    requestedBlankets: 0,
    requestedJackets: 0,
    residentsRequiringProtection: 0,
    urgency: 'moderate' as UrgencyLevel,
  });
  const [invError, setInvError] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Shelter | null>(null);

  const gapMap = useMemo(
    () => new Map(warmthGaps.map((g) => [g.shelterId, g])),
    [warmthGaps]
  );

  // Open detail modal when navigated from Dashboard
  useEffect(() => {
    if (selectedShelterId) {
      const target = state.shelters.find((s) => s.id === selectedShelterId);
      if (target) setViewingShelter(target);
      setSelectedShelterId(null);
    }
  }, [selectedShelterId, state.shelters, setSelectedShelterId]);

  const filteredShelters = useMemo(() => {
    const q = search.trim().toLowerCase();
    return state.shelters
      .filter((s) => {
        if (urgencyFilter !== 'all' && s.urgency !== urgencyFilter) return false;
        if (!q) return true;
        return (
          s.name.toLowerCase().includes(q) ||
          s.district.toLowerCase().includes(q) ||
          s.contactName.toLowerCase().includes(q) ||
          s.id.toLowerCase().includes(q)
        );
      })
      .sort((a, b) => {
        if (sortBy === 'name') return a.name.localeCompare(b.name);
        if (sortBy === 'residents') return b.totalResidents - a.totalResidents;
        if (sortBy === 'shortage') {
          return (
            computeShelterShortages(b).totalShortage -
            computeShelterShortages(a).totalShortage
          );
        }
        return (gapMap.get(b.id)?.score ?? 0) - (gapMap.get(a.id)?.score ?? 0);
      });
  }, [state.shelters, search, urgencyFilter, sortBy, gapMap]);

  const openAddModal = () => {
    setEditingShelter(null);
    setForm(EMPTY_FORM);
    setFormError(null);
    setFormOpen(true);
  };

  const openEditModal = (shelter: Shelter) => {
    setEditingShelter(shelter);
    setForm({
      name: shelter.name,
      district: shelter.district,
      address: shelter.address,
      totalResidents: shelter.totalResidents,
      residentsRequiringProtection: shelter.residentsRequiringProtection,
      usableBlankets: shelter.usableBlankets,
      usableJackets: shelter.usableJackets,
      requestedBlankets: shelter.requestedBlankets,
      requestedJackets: shelter.requestedJackets,
      urgency: shelter.urgency,
      contactName: shelter.contactName,
      contactPhone: shelter.contactPhone,
      contactEmail: shelter.contactEmail,
      notes: shelter.notes ?? '',
      overnightLowC: shelter.weather.overnightLowC,
      windChillC: shelter.weather.windChillC,
      weatherCondition: shelter.weather.condition,
    });
    setFormError(null);
    setFormOpen(true);
  };

  const openInventoryModal = (shelter: Shelter) => {
    setInventoryShelter(shelter);
    setInvForm({
      usableBlankets: shelter.usableBlankets,
      usableJackets: shelter.usableJackets,
      requestedBlankets: shelter.requestedBlankets,
      requestedJackets: shelter.requestedJackets,
      residentsRequiringProtection: shelter.residentsRequiringProtection,
      urgency: shelter.urgency,
    });
    setInvError(null);
  };

  const isNonNegInt = (n: number) => Number.isFinite(n) && Number.isInteger(n) && n >= 0;

  const handleSaveForm = (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.name.trim() || !form.district.trim() || !form.address.trim()) {
      setFormError('Name, district, and street address are required.');
      return;
    }
    if (!form.contactName.trim() || !form.contactPhone.trim() || !form.contactEmail.trim()) {
      setFormError('Contact person, phone, and email are required.');
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.contactEmail.trim())) {
      setFormError('Enter a valid contact email address.');
      return;
    }
    if (
      !isNonNegInt(form.totalResidents) ||
      !isNonNegInt(form.residentsRequiringProtection) ||
      !isNonNegInt(form.usableBlankets) ||
      !isNonNegInt(form.usableJackets) ||
      !isNonNegInt(form.requestedBlankets) ||
      !isNonNegInt(form.requestedJackets)
    ) {
      setFormError('Resident, inventory, and requested counts must be non-negative whole numbers.');
      return;
    }
    if (form.residentsRequiringProtection > form.totalResidents) {
      setFormError('At-risk residents cannot exceed total residents.');
      return;
    }
    const ok = editingShelter
      ? editShelter(editingShelter.id, form)
      : addShelter(form);
    if (ok) {
      setFormOpen(false);
      setFormError(null);
    }
  };

  const handleSaveInventory = (e: React.FormEvent) => {
    e.preventDefault();
    if (!inventoryShelter) return;
    if (
      !isNonNegInt(invForm.usableBlankets) ||
      !isNonNegInt(invForm.usableJackets) ||
      !isNonNegInt(invForm.requestedBlankets) ||
      !isNonNegInt(invForm.requestedJackets) ||
      !isNonNegInt(invForm.residentsRequiringProtection)
    ) {
      setInvError('All inventory and resident counts must be non-negative whole numbers.');
      return;
    }
    if (invForm.residentsRequiringProtection > inventoryShelter.totalResidents) {
      setInvError(
        `At-risk residents cannot exceed total residents (${inventoryShelter.totalResidents}).`
      );
      return;
    }
    const ok = saveShelterInventory(inventoryShelter.id, invForm);
    if (ok) {
      setInventoryShelter(null);
      setInvError(null);
    }
  };

  const totalShortageAll = useMemo(
    () =>
      filteredShelters.reduce(
        (sum, s) => sum + computeShelterShortages(s).totalShortage,
        0
      ),
    [filteredShelters]
  );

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
              placeholder="Search shelters, districts, contacts..."
              className="w-full pl-9 pr-3 py-2 text-sm text-[#101C2C] bg-white border border-[#CBD5E1] rounded-md placeholder:text-[#94A3B8]"
            />
          </div>

          <select
            aria-label="Filter by urgency"
            value={urgencyFilter}
            onChange={(e) => setUrgencyFilter(e.target.value as 'all' | UrgencyLevel)}
            className="px-3 py-2 text-sm text-[#101C2C] bg-white border border-[#CBD5E1] rounded-md cursor-pointer"
          >
            <option value="all">All urgencies</option>
            <option value="critical">Critical</option>
            <option value="high">High</option>
            <option value="moderate">Moderate</option>
            <option value="low">Low</option>
          </select>

          <select
            aria-label="Sort shelters"
            value={sortBy}
            onChange={(e) =>
              setSortBy(e.target.value as 'score' | 'shortage' | 'name' | 'residents')
            }
            className="px-3 py-2 text-sm text-[#101C2C] bg-white border border-[#CBD5E1] rounded-md cursor-pointer"
          >
            <option value="score">Sort: Warmth Gap Score</option>
            <option value="shortage">Sort: Remaining shortage</option>
            <option value="residents">Sort: Total residents</option>
            <option value="name">Sort: Name (A–Z)</option>
          </select>
        </div>

        <div className="flex items-center gap-3 shrink-0">
          <span className="text-xs text-[#64748B] tabular-nums whitespace-nowrap">
            {filteredShelters.length} shelters · {totalShortageAll} units short
          </span>
          {canCreate && (
            <button
              type="button"
              onClick={openAddModal}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-medium text-white bg-[#2563EB] hover:bg-[#1D4ED8] rounded-md transition-colors whitespace-nowrap shrink-0"
            >
              <Plus className="w-4 h-4" />
              Add shelter
            </button>
          )}
        </div>
      </div>

      {!canManageAny && (
        <div className="bg-white border border-[#E2E8F0] rounded-lg px-4 py-2.5 text-xs text-[#526071]">
          {connectionMode === 'demo' ? (
            <>
              Read-only view for your current demo role. Switch to <span className="font-medium text-[#101C2C]">Shelter Manager</span> (assigned to SHL-101) or <span className="font-medium text-[#101C2C]">Administrator</span> to manage shelters.
            </>
          ) : (
            <>Read-only view. Shelter management is restricted to assigned Shelter Managers and Administrators.</>
          )}
        </div>
      )}

      {/* Shelters table */}
      {filteredShelters.length === 0 ? (
        <EmptyState
          title="No matching shelters"
          description="Try clearing your search or urgency filter to see all registered shelters."
          actionLabel="Clear filters"
          onAction={() => {
            setSearch('');
            setUrgencyFilter('all');
          }}
        />
      ) : (
        <div className="bg-white border border-[#E2E8F0] rounded-lg overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-[#E2E8F0] bg-[#F8FAFC] text-left">
                  <th className="py-2.5 px-4 text-xs font-medium text-[#526071]">Shelter</th>
                  <th className="py-2.5 px-3 text-xs font-medium text-[#526071] text-right">Residents</th>
                  <th className="py-2.5 px-3 text-xs font-medium text-[#526071] text-right">Blankets (U/R)</th>
                  <th className="py-2.5 px-3 text-xs font-medium text-[#526071] text-right">Jackets (U/R)</th>
                  <th className="py-2.5 px-3 text-xs font-medium text-[#526071] text-right">Shortage</th>
                  <th className="py-2.5 px-3 text-xs font-medium text-[#526071] text-right">Gap score</th>
                  <th className="py-2.5 px-3 text-xs font-medium text-[#526071]">Urgency</th>
                  <th className="py-2.5 px-4 text-xs font-medium text-[#526071] text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E2E8F0]">
                {filteredShelters.map((shelter) => {
                  const shortages = computeShelterShortages(shelter);
                  const gap = gapMap.get(shelter.id);
                  return (
                    <tr key={shelter.id} className="hover:bg-[#F8FAFC] transition-colors">
                      <td className="py-3 px-4">
                        <button
                          type="button"
                          onClick={() => setViewingShelter(shelter)}
                          className="font-medium text-[#101C2C] hover:text-[#2563EB] text-left transition-colors"
                        >
                          {shelter.name}
                        </button>
                        <p className="text-xs text-[#64748B]">
                          {shelter.district} · <span className="font-mono">{shelter.id}</span>
                        </p>
                      </td>
                      <td className="py-3 px-3 text-right font-mono text-xs tabular-nums whitespace-nowrap">
                        <span className="text-[#101C2C] font-medium">
                          {shelter.residentsRequiringProtection}
                        </span>
                        <span className="text-[#64748B]"> / {shelter.totalResidents}</span>
                      </td>
                      <td className="py-3 px-3 text-right font-mono text-xs tabular-nums whitespace-nowrap">
                        <span className="text-[#101C2C]">{shelter.usableBlankets}</span>
                        <span className="text-[#64748B]"> / {shelter.requestedBlankets}</span>
                      </td>
                      <td className="py-3 px-3 text-right font-mono text-xs tabular-nums whitespace-nowrap">
                        <span className="text-[#101C2C]">{shelter.usableJackets}</span>
                        <span className="text-[#64748B]"> / {shelter.requestedJackets}</span>
                      </td>
                      <td className="py-3 px-3 text-right font-mono text-xs tabular-nums whitespace-nowrap">
                        {shortages.totalShortage > 0 ? (
                          <span className="font-semibold text-[#DC2626]">
                            {shortages.totalShortage}
                          </span>
                        ) : (
                          <span className="text-[#16A34A] font-medium">0</span>
                        )}
                      </td>
                      <td className="py-3 px-3 text-right font-mono text-xs font-semibold text-[#101C2C] tabular-nums">
                        {gap?.score ?? 0}
                      </td>
                      <td className="py-3 px-3">
                        <StatusTag
                          label={URGENCY_LABELS[shelter.urgency]}
                          tone={priorityToTone(shelter.urgency)}
                        />
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-3 text-xs font-medium">
                          <button
                            type="button"
                            onClick={() => setViewingShelter(shelter)}
                            className="text-[#526071] hover:text-[#101C2C]"
                          >
                            View
                          </button>
                          {canManageShelter(authActor, shelter) && (
                            <>
                              <button
                                type="button"
                                onClick={() => openInventoryModal(shelter)}
                                className="text-[#2563EB] hover:underline"
                              >
                                Inventory
                              </button>
                              <button
                                type="button"
                                onClick={() => openEditModal(shelter)}
                                className="text-[#526071] hover:text-[#101C2C]"
                              >
                                Edit
                              </button>
                            </>
                          )}
                          {canDelete && (
                            <button
                              type="button"
                              onClick={() => setDeleteTarget(shelter)}
                              className="text-[#DC2626] hover:underline"
                            >
                              Delete
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <div className="px-4 py-2.5 border-t border-[#E2E8F0] bg-[#F8FAFC] text-xs text-[#64748B]">
            U/R denotes usable units on hand vs. requested units. Residents column shows at-risk residents needing winter protection out of total residents.
          </div>
        </div>
      )}

      {/* Add / Edit Shelter Modal */}
      <Modal
        open={formOpen}
        onClose={() => setFormOpen(false)}
        title={editingShelter ? `Edit ${editingShelter.name}` : 'Add shelter'}
        subtitle="Update population, supply requirements, contact info, and simulated weather context."
        maxWidthClass="max-w-2xl"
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
              form="shelter-form"
              className="px-4 py-2 text-sm font-medium text-white bg-[#2563EB] hover:bg-[#1D4ED8] rounded-md"
            >
              {editingShelter ? 'Save changes' : 'Add shelter'}
            </button>
          </>
        }
      >
        <form id="shelter-form" onSubmit={handleSaveForm} noValidate className="space-y-4">
          {formError && (
            <div className="px-3 py-2 text-xs text-[#B91C1C] bg-[#FEF2F2] border border-[#FECACA] rounded-md">
              {formError}
            </div>
          )}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="sm:col-span-2">
              <label className={LABEL_CLASS} htmlFor="sh-name">Shelter name</label>
              <input
                id="sh-name"
                required
                className={INPUT_CLASS}
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
              />
            </div>
            <div>
              <label className={LABEL_CLASS} htmlFor="sh-district">District</label>
              <input
                id="sh-district"
                required
                className={INPUT_CLASS}
                value={form.district}
                onChange={(e) => setForm({ ...form, district: e.target.value })}
              />
            </div>
            <div>
              <label className={LABEL_CLASS} htmlFor="sh-urgency">Urgency level</label>
              <select
                id="sh-urgency"
                className={INPUT_CLASS}
                value={form.urgency}
                onChange={(e) => setForm({ ...form, urgency: e.target.value as UrgencyLevel })}
              >
                <option value="critical">Critical</option>
                <option value="high">High</option>
                <option value="moderate">Moderate</option>
                <option value="low">Low</option>
              </select>
            </div>
            <div className="sm:col-span-2">
              <label className={LABEL_CLASS} htmlFor="sh-address">Street address</label>
              <input
                id="sh-address"
                required
                className={INPUT_CLASS}
                value={form.address}
                onChange={(e) => setForm({ ...form, address: e.target.value })}
              />
            </div>
            <div>
              <label className={LABEL_CLASS} htmlFor="sh-total">Total residents</label>
              <input
                id="sh-total"
                type="number"
                min={0}
                step={1}
                required
                className={`${INPUT_CLASS} font-mono tabular-nums`}
                value={form.totalResidents}
                onChange={(e) => setForm({ ...form, totalResidents: Number(e.target.value) })}
              />
            </div>
            <div>
              <label className={LABEL_CLASS} htmlFor="sh-risk">Requiring winter protection</label>
              <input
                id="sh-risk"
                type="number"
                min={0}
                step={1}
                required
                className={`${INPUT_CLASS} font-mono tabular-nums`}
                value={form.residentsRequiringProtection}
                onChange={(e) =>
                  setForm({ ...form, residentsRequiringProtection: Number(e.target.value) })
                }
              />
            </div>
            <div>
              <label className={LABEL_CLASS} htmlFor="sh-ub">Usable blankets</label>
              <input
                id="sh-ub"
                type="number"
                min={0}
                step={1}
                required
                className={`${INPUT_CLASS} font-mono tabular-nums`}
                value={form.usableBlankets}
                onChange={(e) => setForm({ ...form, usableBlankets: Number(e.target.value) })}
              />
            </div>
            <div>
              <label className={LABEL_CLASS} htmlFor="sh-rb">Requested blankets</label>
              <input
                id="sh-rb"
                type="number"
                min={0}
                step={1}
                required
                className={`${INPUT_CLASS} font-mono tabular-nums`}
                value={form.requestedBlankets}
                onChange={(e) => setForm({ ...form, requestedBlankets: Number(e.target.value) })}
              />
            </div>
            <div>
              <label className={LABEL_CLASS} htmlFor="sh-uj">Usable jackets</label>
              <input
                id="sh-uj"
                type="number"
                min={0}
                step={1}
                required
                className={`${INPUT_CLASS} font-mono tabular-nums`}
                value={form.usableJackets}
                onChange={(e) => setForm({ ...form, usableJackets: Number(e.target.value) })}
              />
            </div>
            <div>
              <label className={LABEL_CLASS} htmlFor="sh-rj">Requested jackets</label>
              <input
                id="sh-rj"
                type="number"
                min={0}
                step={1}
                required
                className={`${INPUT_CLASS} font-mono tabular-nums`}
                value={form.requestedJackets}
                onChange={(e) => setForm({ ...form, requestedJackets: Number(e.target.value) })}
              />
            </div>
            <div>
              <label className={LABEL_CLASS} htmlFor="sh-cname">Contact person</label>
              <input
                id="sh-cname"
                required
                className={INPUT_CLASS}
                value={form.contactName}
                onChange={(e) => setForm({ ...form, contactName: e.target.value })}
              />
            </div>
            <div>
              <label className={LABEL_CLASS} htmlFor="sh-cphone">Contact phone</label>
              <input
                id="sh-cphone"
                required
                className={INPUT_CLASS}
                value={form.contactPhone}
                onChange={(e) => setForm({ ...form, contactPhone: e.target.value })}
              />
            </div>
            <div className="sm:col-span-2">
              <label className={LABEL_CLASS} htmlFor="sh-cemail">Contact email</label>
              <input
                id="sh-cemail"
                type="email"
                required
                className={INPUT_CLASS}
                value={form.contactEmail}
                onChange={(e) => setForm({ ...form, contactEmail: e.target.value })}
              />
            </div>
            <div>
              <label className={LABEL_CLASS} htmlFor="sh-low">Simulated overnight low (°C)</label>
              <input
                id="sh-low"
                type="number"
                className={`${INPUT_CLASS} font-mono tabular-nums`}
                value={form.overnightLowC ?? 4}
                onChange={(e) => setForm({ ...form, overnightLowC: Number(e.target.value) })}
              />
            </div>
            <div>
              <label className={LABEL_CLASS} htmlFor="sh-wc">Simulated wind chill (°C)</label>
              <input
                id="sh-wc"
                type="number"
                className={`${INPUT_CLASS} font-mono tabular-nums`}
                value={form.windChillC ?? 1}
                onChange={(e) => setForm({ ...form, windChillC: Number(e.target.value) })}
              />
            </div>
            <div className="sm:col-span-2">
              <label className={LABEL_CLASS} htmlFor="sh-notes">Operational notes (optional)</label>
              <textarea
                id="sh-notes"
                rows={2}
                className={INPUT_CLASS}
                value={form.notes ?? ''}
                onChange={(e) => setForm({ ...form, notes: e.target.value })}
              />
            </div>
          </div>
        </form>
      </Modal>

      {/* Quick inventory update modal */}
      <Modal
        open={Boolean(inventoryShelter)}
        onClose={() => setInventoryShelter(null)}
        title={`Update inventory — ${inventoryShelter?.name ?? ''}`}
        subtitle="Changes immediately recalculate remaining shortages and Warmth Gap Score."
        maxWidthClass="max-w-lg"
        footer={
          <>
            <button
              type="button"
              onClick={() => setInventoryShelter(null)}
              className="px-3.5 py-2 text-sm font-medium text-[#101C2C] bg-white border border-[#CBD5E1] rounded-md hover:bg-[#F5F7FA]"
            >
              Cancel
            </button>
            <button
              type="submit"
              form="inventory-form"
              className="px-4 py-2 text-sm font-medium text-white bg-[#2563EB] hover:bg-[#1D4ED8] rounded-md"
            >
              Update inventory
            </button>
          </>
        }
      >
        {inventoryShelter && (
          <form id="inventory-form" onSubmit={handleSaveInventory} noValidate className="space-y-4">
            {invError && (
              <div className="px-3 py-2 text-xs text-[#B91C1C] bg-[#FEF2F2] border border-[#FECACA] rounded-md">
                {invError}
              </div>
            )}
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className={LABEL_CLASS} htmlFor="inv-ub">Usable blankets</label>
                <input
                  id="inv-ub"
                  type="number"
                  min={0}
                  step={1}
                  required
                  className={`${INPUT_CLASS} font-mono tabular-nums`}
                  value={invForm.usableBlankets}
                  onChange={(e) =>
                    setInvForm({ ...invForm, usableBlankets: Number(e.target.value) })
                  }
                />
              </div>
              <div>
                <label className={LABEL_CLASS} htmlFor="inv-rb">Requested blankets</label>
                <input
                  id="inv-rb"
                  type="number"
                  min={0}
                  step={1}
                  required
                  className={`${INPUT_CLASS} font-mono tabular-nums`}
                  value={invForm.requestedBlankets}
                  onChange={(e) =>
                    setInvForm({ ...invForm, requestedBlankets: Number(e.target.value) })
                  }
                />
              </div>
              <div>
                <label className={LABEL_CLASS} htmlFor="inv-uj">Usable jackets</label>
                <input
                  id="inv-uj"
                  type="number"
                  min={0}
                  step={1}
                  required
                  className={`${INPUT_CLASS} font-mono tabular-nums`}
                  value={invForm.usableJackets}
                  onChange={(e) =>
                    setInvForm({ ...invForm, usableJackets: Number(e.target.value) })
                  }
                />
              </div>
              <div>
                <label className={LABEL_CLASS} htmlFor="inv-rj">Requested jackets</label>
                <input
                  id="inv-rj"
                  type="number"
                  min={0}
                  step={1}
                  required
                  className={`${INPUT_CLASS} font-mono tabular-nums`}
                  value={invForm.requestedJackets}
                  onChange={(e) =>
                    setInvForm({ ...invForm, requestedJackets: Number(e.target.value) })
                  }
                />
              </div>
              <div>
                <label className={LABEL_CLASS} htmlFor="inv-risk">
                  At-risk residents (max {inventoryShelter.totalResidents})
                </label>
                <input
                  id="inv-risk"
                  type="number"
                  min={0}
                  max={inventoryShelter.totalResidents}
                  step={1}
                  required
                  className={`${INPUT_CLASS} font-mono tabular-nums`}
                  value={invForm.residentsRequiringProtection}
                  onChange={(e) =>
                    setInvForm({
                      ...invForm,
                      residentsRequiringProtection: Number(e.target.value),
                    })
                  }
                />
              </div>
              <div>
                <label className={LABEL_CLASS} htmlFor="inv-urgency">Urgency level</label>
                <select
                  id="inv-urgency"
                  className={INPUT_CLASS}
                  value={invForm.urgency}
                  onChange={(e) =>
                    setInvForm({ ...invForm, urgency: e.target.value as UrgencyLevel })
                  }
                >
                  <option value="critical">Critical</option>
                  <option value="high">High</option>
                  <option value="moderate">Moderate</option>
                  <option value="low">Low</option>
                </select>
              </div>
            </div>
            <div className="px-3.5 py-2.5 bg-[#F8FAFC] border border-[#E2E8F0] rounded-md text-xs text-[#526071] tabular-nums">
              Resulting shortage:{' '}
              <span className="font-semibold text-[#101C2C]">
                {Math.max(0, invForm.requestedBlankets - invForm.usableBlankets)} blankets
              </span>{' '}
              and{' '}
              <span className="font-semibold text-[#101C2C]">
                {Math.max(0, invForm.requestedJackets - invForm.usableJackets)} jackets
              </span>
              .
            </div>
          </form>
        )}
      </Modal>

      {/* Shelter details view modal */}
      <Modal
        open={Boolean(viewingShelter)}
        onClose={() => setViewingShelter(null)}
        title={viewingShelter?.name ?? ''}
        subtitle={
          viewingShelter
            ? `${viewingShelter.id} · ${viewingShelter.district} · Last updated ${formatDateTime(viewingShelter.lastUpdated)}`
            : undefined
        }
        maxWidthClass="max-w-xl"
        footer={
          <div className="flex items-center justify-between w-full gap-3">
            {viewingShelter && canManageShelter(authActor, viewingShelter) ? (
              <button
                type="button"
                onClick={() => {
                  const s = viewingShelter;
                  setViewingShelter(null);
                  openInventoryModal(s);
                }}
                className="px-3.5 py-2 text-sm font-medium text-[#2563EB] bg-white border border-[#BFDBFE] rounded-md hover:bg-[#EFF6FF]"
              >
                Update inventory
              </button>
            ) : (
              <span />
            )}
            <button
              type="button"
              onClick={() => setViewingShelter(null)}
              className="px-3.5 py-2 text-sm font-medium text-[#101C2C] bg-white border border-[#CBD5E1] rounded-md hover:bg-[#F5F7FA]"
            >
              Close
            </button>
          </div>
        }
      >
        {viewingShelter && (() => {
          const s = viewingShelter;
          const shortages = computeShelterShortages(s);
          const gap = gapMap.get(s.id);
          return (
            <div className="space-y-4 text-sm">
              <div className="flex flex-wrap items-center gap-2">
                <StatusTag
                  label={`Urgency: ${URGENCY_LABELS[s.urgency]}`}
                  tone={priorityToTone(s.urgency)}
                />
                {gap && (
                  <StatusTag
                    label={`Warmth Gap: ${gap.score}/100 (${gap.priority})`}
                    tone={priorityToTone(gap.priority)}
                  />
                )}
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-1">
                <div className="border border-[#E2E8F0] rounded-md p-3">
                  <p className="text-xs text-[#64748B]">Residents</p>
                  <p className="mt-1 font-mono text-base font-semibold text-[#101C2C] tabular-nums">
                    {s.totalResidents}
                  </p>
                </div>
                <div className="border border-[#E2E8F0] rounded-md p-3">
                  <p className="text-xs text-[#64748B]">Need protection</p>
                  <p className="mt-1 font-mono text-base font-semibold text-[#101C2C] tabular-nums">
                    {s.residentsRequiringProtection}
                  </p>
                </div>
                <div className="border border-[#E2E8F0] rounded-md p-3">
                  <p className="text-xs text-[#64748B]">Blanket gap</p>
                  <p className={`mt-1 font-mono text-base font-semibold tabular-nums ${shortages.blanketShortage > 0 ? 'text-[#DC2626]' : 'text-[#16A34A]'}`}>
                    {shortages.blanketShortage}
                  </p>
                </div>
                <div className="border border-[#E2E8F0] rounded-md p-3">
                  <p className="text-xs text-[#64748B]">Jacket gap</p>
                  <p className={`mt-1 font-mono text-base font-semibold tabular-nums ${shortages.jacketShortage > 0 ? 'text-[#DC2626]' : 'text-[#16A34A]'}`}>
                    {shortages.jacketShortage}
                  </p>
                </div>
              </div>

              <dl className="divide-y divide-[#E2E8F0] border border-[#E2E8F0] rounded-md">
                <div className="px-3.5 py-2.5 flex justify-between gap-4">
                  <dt className="text-xs text-[#64748B]">Address</dt>
                  <dd className="text-xs font-medium text-[#101C2C] text-right">{s.address}</dd>
                </div>
                <div className="px-3.5 py-2.5 flex justify-between gap-4">
                  <dt className="text-xs text-[#64748B]">Blankets (usable / requested)</dt>
                  <dd className="text-xs font-mono font-medium text-[#101C2C] tabular-nums">
                    {s.usableBlankets} / {s.requestedBlankets}
                  </dd>
                </div>
                <div className="px-3.5 py-2.5 flex justify-between gap-4">
                  <dt className="text-xs text-[#64748B]">Jackets (usable / requested)</dt>
                  <dd className="text-xs font-mono font-medium text-[#101C2C] tabular-nums">
                    {s.usableJackets} / {s.requestedJackets}
                  </dd>
                </div>
                <div className="px-3.5 py-2.5 flex justify-between gap-4">
                  <dt className="text-xs text-[#64748B]">Primary contact</dt>
                  <dd className="text-xs text-[#101C2C] text-right">
                    <span className="font-medium">{s.contactName}</span> · {s.contactPhone}
                    <br />
                    <span className="text-[#526071]">{s.contactEmail}</span>
                  </dd>
                </div>
                <div className="px-3.5 py-2.5 flex justify-between gap-4">
                  <dt className="text-xs text-[#64748B]">Weather (simulated)</dt>
                  <dd className="text-xs text-[#101C2C] text-right font-mono tabular-nums">
                    Low {s.weather.overnightLowC}°C · Wind chill {s.weather.windChillC}°C ({s.weather.condition})
                  </dd>
                </div>
              </dl>

              {s.notes && (
                <div>
                  <p className="text-xs font-medium text-[#526071] mb-1">Operational notes</p>
                  <p className="text-xs text-[#526071] leading-relaxed bg-[#F8FAFC] border border-[#E2E8F0] rounded-md px-3.5 py-2.5">
                    {s.notes}
                  </p>
                </div>
              )}
            </div>
          );
        })()}
      </Modal>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onCancel={() => setDeleteTarget(null)}
        onConfirm={() => {
          if (deleteTarget) removeShelter(deleteTarget.id);
          setDeleteTarget(null);
        }}
        title={`Remove ${deleteTarget?.name ?? 'shelter'}?`}
        description="This permanently removes the shelter from your local workspace directory. Shelters with active pickup deliveries cannot be deleted."
        confirmLabel="Remove shelter"
        destructive
      />
    </div>
  );
}
