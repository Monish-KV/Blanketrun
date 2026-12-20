import { useEffect, useMemo, useState } from 'react';
import { ChevronDown, ChevronUp, Info } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { PriorityCategory } from '../types/domain';
import { priorityToTone } from '../utils/formatters';
import { WARMTH_GAP_WEIGHTS } from '../services/warmthGapEngine';
import { StatusTag } from '../components/ui/StatusTag';
import { MetricCard } from '../components/ui/MetricCard';
import { EmptyState } from '../components/ui/EmptyState';

export function WarmthGapView() {
  const { warmthGaps, selectedShelterId, setSelectedShelterId, setActiveSection } = useApp();

  const [priorityFilter, setPriorityFilter] = useState<'all' | PriorityCategory>('all');
  const [sortBy, setSortBy] = useState<
    'score_desc' | 'score_asc' | 'shortage' | 'unprotected'
  >('score_desc');
  const [expandedId, setExpandedId] = useState<string | null>(
    warmthGaps[0]?.shelterId ?? null
  );

  useEffect(() => {
    if (selectedShelterId) {
      setExpandedId(selectedShelterId);
      setSelectedShelterId(null);
    }
  }, [selectedShelterId, setSelectedShelterId]);

  const counts = useMemo(() => {
    return {
      Critical: warmthGaps.filter((g) => g.priority === 'Critical').length,
      High: warmthGaps.filter((g) => g.priority === 'High').length,
      Moderate: warmthGaps.filter((g) => g.priority === 'Moderate').length,
      Low: warmthGaps.filter((g) => g.priority === 'Low').length,
    };
  }, [warmthGaps]);

  const filtered = useMemo(() => {
    return warmthGaps
      .filter((g) => priorityFilter === 'all' || g.priority === priorityFilter)
      .sort((a, b) => {
        if (sortBy === 'score_asc') return a.score - b.score;
        if (sortBy === 'shortage') return b.totalShortage - a.totalShortage;
        if (sortBy === 'unprotected') {
          return b.estimatedUnprotectedResidents - a.estimatedUnprotectedResidents;
        }
        return b.score - a.score;
      });
  }, [warmthGaps, priorityFilter, sortBy]);

  return (
    <div className="space-y-5">
      {/* Summary KPI strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <MetricCard
          label="Critical priority (75–100)"
          value={counts.Critical}
          subtext="Immediate allocation focus"
          accent={counts.Critical > 0 ? 'critical' : 'default'}
        />
        <MetricCard
          label="High priority (55–74)"
          value={counts.High}
          subtext="Strong deficit or exposure"
          accent={counts.High > 0 ? 'moderate' : 'default'}
        />
        <MetricCard
          label="Moderate priority (35–54)"
          value={counts.Moderate}
          subtext="Monitor & supplement"
        />
        <MetricCard
          label="Low priority (0–34)"
          value={counts.Low}
          subtext="Adequately covered"
          accent="fulfilled"
        />
      </div>

      {/* Transparent model methodology & disclaimers */}
      <section className="bg-white border border-[#E2E8F0] rounded-lg p-5">
        <div className="flex flex-col lg:flex-row lg:items-start lg:justify-between gap-4">
          <div className="space-y-1.5 max-w-3xl">
            <h2 className="text-sm font-semibold text-[#101C2C]">
              Scoring methodology
            </h2>
            <p className="text-xs text-[#526071] leading-relaxed">
              The Warmth Gap Score is a transparent weighted rule-based index from 0 to 100 that ranks relative operational urgency across shelters. It recalculates automatically whenever shelter inventory, requests, population, or urgency values change. It is not a scientifically validated health or temperature measurement.
            </p>
          </div>
          <div className="inline-flex items-start gap-2 px-3 py-2 bg-[#F8FAFC] border border-[#E2E8F0] rounded-md text-xs text-[#526071] max-w-sm shrink-0">
            <Info className="w-4 h-4 text-[#2563EB] shrink-0 mt-0.5" />
            <span>
              Weather values shown below are <strong className="font-semibold text-[#101C2C]">simulated scenario inputs</strong> for demonstration, not live meteorological forecasts.
            </span>
          </div>
        </div>

        <div className="mt-4 grid grid-cols-2 lg:grid-cols-4 gap-3 pt-4 border-t border-[#E2E8F0]">
          <div>
            <p className="text-xs font-medium text-[#101C2C]">Unprotected residents</p>
            <p className="font-mono text-lg font-semibold text-[#101C2C] tabular-nums mt-0.5">
              {Math.round(WARMTH_GAP_WEIGHTS.unprotectedRatio * 100)}%
            </p>
            <p className="text-xs text-[#64748B]">Residents lacking 1 blanket + 1 jacket</p>
          </div>
          <div>
            <p className="text-xs font-medium text-[#101C2C]">Supply deficit severity</p>
            <p className="font-mono text-lg font-semibold text-[#101C2C] tabular-nums mt-0.5">
              {Math.round(WARMTH_GAP_WEIGHTS.supplyDeficit * 100)}%
            </p>
            <p className="text-xs text-[#64748B]">Shortage vs. requested blankets & jackets</p>
          </div>
          <div>
            <p className="text-xs font-medium text-[#101C2C]">Shelter-reported urgency</p>
            <p className="font-mono text-lg font-semibold text-[#101C2C] tabular-nums mt-0.5">
              {Math.round(WARMTH_GAP_WEIGHTS.shelterUrgency * 100)}%
            </p>
            <p className="text-xs text-[#64748B]">Critical 100 · High 75 · Moderate 45 · Low 15</p>
          </div>
          <div>
            <p className="text-xs font-medium text-[#101C2C]">Simulated weather exposure</p>
            <p className="font-mono text-lg font-semibold text-[#101C2C] tabular-nums mt-0.5">
              {Math.round(WARMTH_GAP_WEIGHTS.weatherExposure * 100)}%
            </p>
            <p className="text-xs text-[#64748B]">Overnight low & wind-chill stress index</p>
          </div>
        </div>
      </section>

      {/* Filter & sort bar */}
      <div className="bg-white border border-[#E2E8F0] rounded-lg px-4 py-3 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1 p-1 bg-[#F1F5F9] rounded-md w-fit">
          {(['all', 'Critical', 'High', 'Moderate', 'Low'] as const).map((tier) => {
            const active = priorityFilter === tier;
            return (
              <button
                key={tier}
                type="button"
                onClick={() => setPriorityFilter(tier)}
                className={`px-3 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap ${
                  active
                    ? 'bg-white text-[#101C2C] border border-[#E2E8F0]'
                    : 'text-[#526071] hover:text-[#101C2C] border border-transparent'
                }`}
              >
                {tier === 'all' ? 'All priorities' : tier}
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-3">
          <select
            aria-label="Sort Warmth Gap scores"
            value={sortBy}
            onChange={(e) =>
              setSortBy(
                e.target.value as 'score_desc' | 'score_asc' | 'shortage' | 'unprotected'
              )
            }
            className="px-3 py-1.5 text-xs font-medium text-[#101C2C] bg-white border border-[#CBD5E1] rounded-md cursor-pointer"
          >
            <option value="score_desc">Sort: Highest score first</option>
            <option value="score_asc">Sort: Lowest score first</option>
            <option value="shortage">Sort: Largest shortage</option>
            <option value="unprotected">Sort: Most unprotected residents</option>
          </select>
          <button
            type="button"
            onClick={() => setActiveSection('allocation')}
            className="px-3.5 py-1.5 text-xs font-medium text-white bg-[#2563EB] hover:bg-[#1D4ED8] rounded-md transition-colors whitespace-nowrap shrink-0"
          >
            Open allocation plan
          </button>
        </div>
      </div>

      {/* Expandable shelter scoring list */}
      {filtered.length === 0 ? (
        <EmptyState
          title="No shelters in this priority tier"
          description="Select All priorities to inspect every shelter's Warmth Gap Score."
          actionLabel="Show all"
          onAction={() => setPriorityFilter('all')}
        />
      ) : (
        <div className="space-y-2.5">
          {filtered.map((result) => {
            const isExpanded = expandedId === result.shelterId;
            const barColor =
              result.priority === 'Critical'
                ? 'bg-[#DC2626]'
                : result.priority === 'High' || result.priority === 'Moderate'
                ? 'bg-[#D97706]'
                : 'bg-[#16A34A]';

            return (
              <article
                key={result.shelterId}
                className="bg-white border border-[#E2E8F0] rounded-lg overflow-hidden"
              >
                <button
                  type="button"
                  onClick={() => setExpandedId(isExpanded ? null : result.shelterId)}
                  className="w-full px-5 py-4 text-left hover:bg-[#F8FAFC] transition-colors flex flex-col lg:flex-row lg:items-center gap-4"
                >
                  <div className="flex-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2.5">
                      <h3 className="text-sm font-semibold text-[#101C2C]">
                        {result.shelterName}
                      </h3>
                      <StatusTag
                        label={result.priority}
                        tone={priorityToTone(result.priority)}
                      />
                    </div>
                    <p className="mt-1 text-xs text-[#64748B]">
                      {result.district} · At-risk: {result.residentsRequiringProtection} · Usable supplies: {result.availableUsableSupplies} · Remaining shortage: {result.totalShortage}
                    </p>
                  </div>

                  <div className="flex items-center gap-5 shrink-0">
                    <div className="hidden sm:block text-right">
                      <p className="text-[11px] text-[#64748B]">Weather (simulated)</p>
                      <p className="text-xs font-mono text-[#101C2C] tabular-nums">
                        {result.weather.overnightLowC}°C / WC {result.weather.windChillC}°C
                      </p>
                    </div>

                    <div className="w-28 sm:w-36">
                      <div className="flex items-center justify-between text-xs mb-1">
                        <span className="text-[#64748B]">Gap score</span>
                        <span className="font-mono font-semibold text-[#101C2C] tabular-nums">
                          {result.score}/100
                        </span>
                      </div>
                      <div className="h-2 bg-[#F1F5F9] rounded-sm overflow-hidden">
                        <div
                          className={`h-full ${barColor} rounded-sm`}
                          style={{ width: `${result.score}%` }}
                        />
                      </div>
                    </div>

                    {isExpanded ? (
                      <ChevronUp className="w-4 h-4 text-[#64748B] shrink-0" />
                    ) : (
                      <ChevronDown className="w-4 h-4 text-[#64748B] shrink-0" />
                    )}
                  </div>
                </button>

                {isExpanded && (
                  <div className="px-5 py-4 border-t border-[#E2E8F0] bg-[#F8FAFC] space-y-4">
                    <p className="text-sm text-[#101C2C] leading-relaxed">
                      {result.explanation}
                    </p>

                    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3">
                      <ComponentCard
                        label="Unprotected residents (35%)"
                        rawScore={result.breakdown.unprotectedRatioScore}
                        weighted={
                          result.breakdown.unprotectedRatioScore *
                          WARMTH_GAP_WEIGHTS.unprotectedRatio
                        }
                        detail={`${result.estimatedUnprotectedResidents} of ${result.residentsRequiringProtection} lack full pairing`}
                      />
                      <ComponentCard
                        label="Supply deficit (30%)"
                        rawScore={result.breakdown.supplyDeficitScore}
                        weighted={
                          result.breakdown.supplyDeficitScore *
                          WARMTH_GAP_WEIGHTS.supplyDeficit
                        }
                        detail={`${result.blanketShortage} blankets · ${result.jacketShortage} jackets short`}
                      />
                      <ComponentCard
                        label="Shelter urgency (20%)"
                        rawScore={result.breakdown.urgencyScore}
                        weighted={
                          result.breakdown.urgencyScore *
                          WARMTH_GAP_WEIGHTS.shelterUrgency
                        }
                        detail="Self-reported shelter status"
                      />
                      <ComponentCard
                        label="Weather exposure (15%)"
                        rawScore={result.breakdown.weatherScore}
                        weighted={
                          result.breakdown.weatherScore *
                          WARMTH_GAP_WEIGHTS.weatherExposure
                        }
                        detail={`${result.weather.advisory} · ${result.weather.condition} (simulated)`}
                      />
                    </div>

                    <div className="pt-2 border-t border-[#E2E8F0] grid grid-cols-1 lg:grid-cols-2 gap-4">
                      <div>
                        <h4 className="text-xs font-semibold text-[#101C2C] mb-1.5">
                          Score explanation factors
                        </h4>
                        <ul className="space-y-1 text-xs text-[#526071] list-disc list-inside">
                          {result.factors.map((factor, idx) => (
                            <li key={idx}>{factor}</li>
                          ))}
                        </ul>
                      </div>
                      <div className="bg-white border border-[#E2E8F0] rounded-md p-3 text-xs space-y-1">
                        <div className="flex items-center justify-between">
                          <span className="font-semibold text-[#101C2C]">
                            Simulated weather context
                          </span>
                          <span className="text-[#64748B]">{result.weather.sourceLabel}</span>
                        </div>
                        <p className="text-[#526071] font-mono tabular-nums">
                          Overnight low: {result.weather.overnightLowC}°C · Wind chill: {result.weather.windChillC}°C · Humidity: {result.weather.humidityPct}%
                        </p>
                        <p className="text-[#64748B]">
                          Advisory level: {result.weather.advisory} · Scenario date: {result.weather.observedDate}
                        </p>
                      </div>
                    </div>
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}

function ComponentCard({
  label,
  rawScore,
  weighted,
  detail,
}: {
  label: string;
  rawScore: number;
  weighted: number;
  detail: string;
}) {
  return (
    <div className="bg-white border border-[#E2E8F0] rounded-md p-3">
      <p className="text-xs font-medium text-[#526071]">{label}</p>
      <div className="mt-1.5 flex items-baseline justify-between gap-2">
        <span className="font-mono text-base font-semibold text-[#101C2C] tabular-nums">
          {rawScore}/100
        </span>
        <span className="font-mono text-xs text-[#64748B] tabular-nums">
          +{weighted.toFixed(1)} pts
        </span>
      </div>
      <div className="mt-2 h-1.5 bg-[#F1F5F9] rounded-sm overflow-hidden">
        <div
          className="h-full bg-[#2563EB] rounded-sm"
          style={{ width: `${rawScore}%` }}
        />
      </div>
      <p className="mt-1.5 text-[11px] text-[#64748B]">{detail}</p>
    </div>
  );
}
