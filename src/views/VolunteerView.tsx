import React, { useMemo, useState } from 'react';
import { Info, Search } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { PickupStatus, PickupTask } from '../types/domain';
import {
  formatDateTime,
  ITEM_TYPE_LABELS,
  KNOWN_VOLUNTEERS,
} from '../utils/formatters';
import { MetricCard } from '../components/ui/MetricCard';
import { StatusTag } from '../components/ui/StatusTag';
import { Modal } from '../components/ui/Modal';
import { ConfirmDialog } from '../components/ui/ConfirmDialog';
import { EmptyState } from '../components/ui/EmptyState';
import {
  canAssignVolunteers,
  canClaimTask,
  canUpdateTaskStatus,
} from '../services/rbac';

type TaskFilter = 'all' | 'pending' | 'completed' | PickupStatus;

function statusTagForTask(status: PickupStatus) {
  switch (status) {
    case 'Available':
      return <StatusTag label="Available" tone="moderate" />;
    case 'Claimed':
      return <StatusTag label="Claimed" tone="cobalt" />;
    case 'Picked Up':
      return <StatusTag label="Picked Up" tone="cobalt" />;
    case 'Delivered':
      return <StatusTag label="Delivered" tone="fulfilled" />;
  }
}

export function VolunteerView() {
  const {
    state,
    connectionMode,
    authActor,
    setCurrentVolunteerName,
    claimTask,
    assignVolunteer,
    changeTaskStatus,
  } = useApp();

  const isDemo = connectionMode === 'demo';
  const isAdmin = canAssignVolunteers(authActor.role);
  const canClaim = canClaimTask(authActor.role);
  const isVolunteer = authActor.role === 'volunteer';

  const [filter, setFilter] = useState<TaskFilter>('all');
  const [search, setSearch] = useState('');

  const [assignModalTask, setAssignModalTask] = useState<PickupTask | null>(null);
  const [volunteerInput, setVolunteerInput] = useState(state.currentVolunteerName);
  const [phoneInput, setPhoneInput] = useState('');

  const [detailTask, setDetailTask] = useState<PickupTask | null>(null);
  const [releaseTarget, setReleaseTarget] = useState<PickupTask | null>(null);

  const counts = useMemo(() => {
    const tasks = state.pickupTasks;
    return {
      Available: tasks.filter((t) => t.status === 'Available').length,
      Claimed: tasks.filter((t) => t.status === 'Claimed').length,
      'Picked Up': tasks.filter((t) => t.status === 'Picked Up').length,
      Delivered: tasks.filter((t) => t.status === 'Delivered').length,
    };
  }, [state.pickupTasks]);

  const filteredTasks = useMemo(() => {
    const q = search.trim().toLowerCase();
    return state.pickupTasks
      .filter((t) => {
        if (filter === 'pending' && t.status === 'Delivered') return false;
        if (filter === 'completed' && t.status !== 'Delivered') return false;
        if (
          filter !== 'all' &&
          filter !== 'pending' &&
          filter !== 'completed' &&
          t.status !== filter
        ) {
          return false;
        }
        if (!q) return true;
        return (
          t.id.toLowerCase().includes(q) ||
          t.donationId.toLowerCase().includes(q) ||
          t.shelterName.toLowerCase().includes(q) ||
          t.pickupLocation.toLowerCase().includes(q) ||
          (t.assignedVolunteer ?? '').toLowerCase().includes(q)
        );
      })
      .sort((a, b) => {
        const order: Record<PickupStatus, number> = {
          Available: 0,
          Claimed: 1,
          'Picked Up': 2,
          Delivered: 3,
        };
        if (order[a.status] !== order[b.status]) return order[a.status] - order[b.status];
        return b.updatedAt.localeCompare(a.updatedAt);
      });
  }, [state.pickupTasks, filter, search]);

  const openAssignModal = (task: PickupTask) => {
    setAssignModalTask(task);
    setVolunteerInput(task.assignedVolunteer ?? state.currentVolunteerName);
    setPhoneInput(task.volunteerPhone ?? '');
  };

  const handleAssignSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!assignModalTask) return;
    const ok =
      assignModalTask.status === 'Available' && isVolunteer && !isAdmin
        ? claimTask(assignModalTask.id, volunteerInput, phoneInput, assignModalTask.version)
        : assignVolunteer(assignModalTask.id, volunteerInput, phoneInput);
    if (ok) setAssignModalTask(null);
  };

  return (
    <div className="space-y-5">
      {/* Status metrics */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <MetricCard
          label="Available tasks"
          value={counts.Available}
          subtext="Ready to claim"
          accent={counts.Available > 0 ? 'moderate' : 'default'}
        />
        <MetricCard
          label="Claimed"
          value={counts.Claimed}
          subtext="Awaiting pickup"
        />
        <MetricCard
          label="Picked up"
          value={counts['Picked Up']}
          subtext="In transit to shelter"
        />
        <MetricCard
          label="Delivered"
          value={counts.Delivered}
          subtext="Completed runs"
          accent="fulfilled"
        />
      </div>

      {/* Prototype concurrency boundary note */}
      <div className="bg-white border border-[#E2E8F0] rounded-lg px-4 py-3 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
        <div className="flex items-start gap-2.5 text-xs text-[#526071] max-w-3xl">
          <Info className="w-4 h-4 text-[#2563EB] shrink-0 mt-0.5" />
          <p className="leading-relaxed">
            {isDemo
              ? 'Demo Mode prevents duplicate claims in local browser state. The included AWS Amplify Lambda uses atomic DynamoDB conditional updates to block concurrent multi-device claims once deployed.'
              : 'Task claims execute via AWS Lambda with atomic DynamoDB conditional writes so only one volunteer can claim a task across devices.'}
          </p>
        </div>

        {isDemo && (isVolunteer || isAdmin) && (
          <div className="flex items-center gap-2 shrink-0">
            <label
              htmlFor="active-volunteer-select"
              className="text-xs font-medium text-[#526071] whitespace-nowrap"
            >
              Active volunteer
            </label>
            <select
              id="active-volunteer-select"
              value={state.currentVolunteerName}
              onChange={(e) => setCurrentVolunteerName(e.target.value)}
              className="px-2.5 py-1.5 text-xs font-medium text-[#101C2C] bg-white border border-[#CBD5E1] rounded-md cursor-pointer"
            >
              {KNOWN_VOLUNTEERS.map((name) => (
                <option key={name} value={name}>
                  {name}
                </option>
              ))}
            </select>
          </div>
        )}
      </div>

      {/* Filter & search toolbar */}
      <div className="bg-white border border-[#E2E8F0] rounded-lg p-4 flex flex-col xl:flex-row xl:items-center xl:justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1 p-1 bg-[#F1F5F9] rounded-md w-fit">
          {(
            [
              { id: 'all', label: 'All' },
              { id: 'pending', label: 'Pending' },
              { id: 'Available', label: 'Available' },
              { id: 'Claimed', label: 'Claimed' },
              { id: 'Picked Up', label: 'Picked Up' },
              { id: 'completed', label: 'Completed' },
            ] as Array<{ id: TaskFilter; label: string }>
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setFilter(tab.id)}
              className={`px-3 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap ${
                filter === tab.id
                  ? 'bg-white text-[#101C2C] border border-[#E2E8F0]'
                  : 'text-[#526071] hover:text-[#101C2C] border border-transparent'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="relative w-full xl:w-72">
          <Search className="w-4 h-4 text-[#64748B] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search task ID, shelter, volunteer..."
            className="w-full pl-9 pr-3 py-1.5 text-sm text-[#101C2C] bg-white border border-[#CBD5E1] rounded-md placeholder:text-[#94A3B8]"
          />
        </div>
      </div>

      {/* Tasks table */}
      {filteredTasks.length === 0 ? (
        <EmptyState
          title="No pickup tasks match this view"
          description="Try switching to All tasks or approve a new allocation to generate pickup runs."
          actionLabel="Show all tasks"
          onAction={() => {
            setFilter('all');
            setSearch('');
          }}
        />
      ) : (
        <div className="bg-white border border-[#E2E8F0] rounded-lg overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-[#E2E8F0] bg-[#F8FAFC] text-left">
                  <th className="py-2.5 px-4 text-xs font-medium text-[#526071]">Task / Donation</th>
                  <th className="py-2.5 px-3 text-xs font-medium text-[#526071]">Pickup location</th>
                  <th className="py-2.5 px-3 text-xs font-medium text-[#526071]">Destination shelter</th>
                  <th className="py-2.5 px-3 text-xs font-medium text-[#526071] text-right">Qty</th>
                  <th className="py-2.5 px-3 text-xs font-medium text-[#526071]">Volunteer</th>
                  <th className="py-2.5 px-3 text-xs font-medium text-[#526071]">Status</th>
                  <th className="py-2.5 px-4 text-xs font-medium text-[#526071] text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E2E8F0]">
                {filteredTasks.map((task) => (
                  <tr key={task.id} className="hover:bg-[#F8FAFC] transition-colors">
                    <td className="py-3 px-4">
                      <button
                        type="button"
                        onClick={() => setDetailTask(task)}
                        className="font-mono text-xs font-semibold text-[#101C2C] hover:text-[#2563EB]"
                      >
                        {task.id}
                      </button>
                      <p className="text-xs text-[#64748B]">
                        <span className="font-mono">{task.donationId}</span> · {ITEM_TYPE_LABELS[task.itemType]}
                      </p>
                    </td>
                    <td className="py-3 px-3 text-xs text-[#526071] max-w-[200px]">
                      <p className="text-[#101C2C] truncate">{task.pickupLocation}</p>
                      <p className="text-[#64748B] truncate">{task.donorName}</p>
                    </td>
                    <td className="py-3 px-3 text-xs max-w-[200px]">
                      <p className="font-medium text-[#101C2C] truncate">{task.shelterName}</p>
                      <p className="text-[#64748B] truncate">{task.shelterAddress}</p>
                    </td>
                    <td className="py-3 px-3 text-right font-mono text-xs font-semibold text-[#101C2C] tabular-nums">
                      {task.quantity}
                    </td>
                    <td className="py-3 px-3 text-xs whitespace-nowrap">
                      {task.assignedVolunteer ? (
                        <div>
                          <p className="font-medium text-[#101C2C]">{task.assignedVolunteer}</p>
                          <p className="text-[11px] text-[#64748B] font-mono">
                            {task.volunteerPhone}
                          </p>
                        </div>
                      ) : (
                        <span className="text-[#64748B]">Unassigned</span>
                      )}
                    </td>
                    <td className="py-3 px-3">{statusTagForTask(task.status)}</td>
                    <td className="py-3 px-4 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-2.5 text-xs font-medium">
                        {canClaim && task.status === 'Available' && (
                          <button
                            type="button"
                            onClick={() =>
                              claimTask(
                                task.id,
                                authActor.name,
                                undefined,
                                task.version
                              )
                            }
                            className="px-2.5 py-1 text-xs font-medium text-white bg-[#2563EB] hover:bg-[#1D4ED8] rounded transition-colors"
                          >
                            Claim
                          </button>
                        )}
                        {isAdmin && task.status !== 'Delivered' && (
                          <button
                            type="button"
                            onClick={() => openAssignModal(task)}
                            className="text-[#526071] hover:text-[#101C2C]"
                          >
                            {task.assignedVolunteer ? 'Reassign' : 'Assign'}
                          </button>
                        )}
                        {canUpdateTaskStatus(authActor, task) && task.status === 'Claimed' && (
                          <>
                            <button
                              type="button"
                              onClick={() => changeTaskStatus(task.id, 'Picked Up')}
                              className="px-2.5 py-1 text-xs font-medium text-[#2563EB] bg-white border border-[#BFDBFE] rounded hover:bg-[#EFF6FF]"
                            >
                              Mark picked up
                            </button>
                            <button
                              type="button"
                              onClick={() => setReleaseTarget(task)}
                              className="text-[#DC2626] hover:underline"
                            >
                              Release
                            </button>
                          </>
                        )}
                        {canUpdateTaskStatus(authActor, task) && task.status === 'Picked Up' && (
                          <button
                            type="button"
                            onClick={() => changeTaskStatus(task.id, 'Delivered')}
                            className="px-2.5 py-1 text-xs font-medium text-[#15803D] bg-white border border-[#BBF7D0] rounded hover:bg-[#F0FDF4]"
                          >
                            Mark delivered
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => setDetailTask(task)}
                          className="text-[#526071] hover:text-[#101C2C]"
                        >
                          Details
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Assign volunteer modal */}
      <Modal
        open={Boolean(assignModalTask)}
        onClose={() => setAssignModalTask(null)}
        title={`Assign volunteer — ${assignModalTask?.id ?? ''}`}
        subtitle={
          assignModalTask
            ? `${assignModalTask.quantity} ${ITEM_TYPE_LABELS[assignModalTask.itemType].toLowerCase()} to ${assignModalTask.shelterName}`
            : undefined
        }
        maxWidthClass="max-w-md"
        footer={
          <>
            <button
              type="button"
              onClick={() => setAssignModalTask(null)}
              className="px-3.5 py-2 text-sm font-medium text-[#101C2C] bg-white border border-[#CBD5E1] rounded-md hover:bg-[#F5F7FA]"
            >
              Cancel
            </button>
            <button
              type="submit"
              form="assign-form"
              className="px-4 py-2 text-sm font-medium text-white bg-[#2563EB] hover:bg-[#1D4ED8] rounded-md"
            >
              Save assignment
            </button>
          </>
        }
      >
        <form id="assign-form" onSubmit={handleAssignSubmit} className="space-y-3">
          <div>
            <label className="block text-xs font-medium text-[#526071] mb-1" htmlFor="vol-name">
              Volunteer name
            </label>
            <input
              id="vol-name"
              list="known-volunteers"
              required
              value={volunteerInput}
              onChange={(e) => setVolunteerInput(e.target.value)}
              className="w-full px-3 py-2 text-sm text-[#101C2C] bg-white border border-[#CBD5E1] rounded-md"
            />
            <datalist id="known-volunteers">
              {KNOWN_VOLUNTEERS.map((name) => (
                <option key={name} value={name} />
              ))}
            </datalist>
          </div>
          <div>
            <label className="block text-xs font-medium text-[#526071] mb-1" htmlFor="vol-phone">
              Phone (optional)
            </label>
            <input
              id="vol-phone"
              value={phoneInput}
              onChange={(e) => setPhoneInput(e.target.value)}
              placeholder="+91 98100 00199"
              className="w-full px-3 py-2 text-sm text-[#101C2C] bg-white border border-[#CBD5E1] rounded-md"
            />
          </div>
        </form>
      </Modal>

      {/* Task detail modal */}
      <Modal
        open={Boolean(detailTask)}
        onClose={() => setDetailTask(null)}
        title={`Pickup task ${detailTask?.id ?? ''}`}
        subtitle={
          detailTask
            ? `${ITEM_TYPE_LABELS[detailTask.itemType]} · ${detailTask.quantity} units · Donation ${detailTask.donationId}`
            : undefined
        }
        maxWidthClass="max-w-lg"
        footer={
          <button
            type="button"
            onClick={() => setDetailTask(null)}
            className="px-3.5 py-2 text-sm font-medium text-[#101C2C] bg-white border border-[#CBD5E1] rounded-md hover:bg-[#F5F7FA]"
          >
            Close
          </button>
        }
      >
        {detailTask && (
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              {statusTagForTask(detailTask.status)}
              <span className="text-xs text-[#64748B] font-mono tabular-nums">
                Updated {formatDateTime(detailTask.updatedAt)}
              </span>
            </div>

            <dl className="divide-y divide-[#E2E8F0] border border-[#E2E8F0] rounded-md text-xs">
              <div className="px-3.5 py-2.5 flex justify-between gap-4">
                <dt className="text-[#64748B]">Pickup from</dt>
                <dd className="text-right text-[#101C2C]">
                  <p className="font-medium">{detailTask.donorName}</p>
                  <p className="text-[#526071]">{detailTask.pickupLocation}</p>
                </dd>
              </div>
              <div className="px-3.5 py-2.5 flex justify-between gap-4">
                <dt className="text-[#64748B]">Deliver to</dt>
                <dd className="text-right text-[#101C2C]">
                  <p className="font-medium">{detailTask.shelterName}</p>
                  <p className="text-[#526071]">{detailTask.shelterAddress}</p>
                </dd>
              </div>
              <div className="px-3.5 py-2.5 flex justify-between gap-4">
                <dt className="text-[#64748B]">Assigned volunteer</dt>
                <dd className="text-right text-[#101C2C]">
                  {detailTask.assignedVolunteer ? (
                    <>
                      <span className="font-medium">{detailTask.assignedVolunteer}</span>
                      {detailTask.volunteerPhone && (
                        <span className="block text-[#526071] font-mono">
                          {detailTask.volunteerPhone}
                        </span>
                      )}
                    </>
                  ) : (
                    <span className="text-[#64748B]">Unassigned</span>
                  )}
                </dd>
              </div>
              <div className="px-3.5 py-2.5 flex justify-between gap-4">
                <dt className="text-[#64748B]">Timeline</dt>
                <dd className="text-right text-[#526071] font-mono tabular-nums space-y-0.5">
                  <p>Created: {formatDateTime(detailTask.createdAt)}</p>
                  {detailTask.claimedAt && <p>Claimed: {formatDateTime(detailTask.claimedAt)}</p>}
                  {detailTask.pickedUpAt && <p>Picked up: {formatDateTime(detailTask.pickedUpAt)}</p>}
                  {detailTask.deliveredAt && <p>Delivered: {formatDateTime(detailTask.deliveredAt)}</p>}
                </dd>
              </div>
            </dl>

            {detailTask.notes && (
              <p className="text-xs text-[#526071] bg-[#F8FAFC] border border-[#E2E8F0] rounded-md px-3.5 py-2.5 leading-relaxed">
                {detailTask.notes}
              </p>
            )}
          </div>
        )}
      </Modal>

      <ConfirmDialog
        open={Boolean(releaseTarget)}
        onCancel={() => setReleaseTarget(null)}
        onConfirm={() => {
          if (releaseTarget) changeTaskStatus(releaseTarget.id, 'Available');
          setReleaseTarget(null);
        }}
        title={`Release claim on ${releaseTarget?.id ?? ''}?`}
        description="This clears the assigned volunteer and returns the pickup task to Available status so another volunteer can claim it."
        confirmLabel="Release task"
        destructive
      />
    </div>
  );
}
