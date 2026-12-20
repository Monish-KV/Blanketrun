import {
  PriorityCategory,
  Shelter,
  UrgencyLevel,
  WarmthGapResult,
  WeatherContext,
} from '../types/domain';
import { computeShelterShortages } from '../utils/formatters';

/**
 * Warmth Gap Engine — Transparent weighted rule-based scoring model (0–100).
 *
 * Weights:
 *  - Unprotected resident ratio: 35%
 *  - Supply deficit severity (blankets & jackets vs requested): 30%
 *  - Shelter-reported urgency: 20%
 *  - Simulated weather exposure: 15%
 *
 * Note: Represents relative operational priority for winter relief logistics,
 * not a scientifically validated medical or meteorological measurement.
 */
export const WARMTH_GAP_WEIGHTS = {
  unprotectedRatio: 0.35,
  supplyDeficit: 0.30,
  shelterUrgency: 0.20,
  weatherExposure: 0.15,
} as const;

const URGENCY_POINTS: Record<UrgencyLevel, number> = {
  critical: 100,
  high: 75,
  moderate: 45,
  low: 15,
};

function computeWeatherPoints(weather: WeatherContext): number {
  // Operational cold stress index using simulated overnight low & wind chill
  const tempSeverity = Math.max(0, Math.min(100, ((6 - weather.overnightLowC) / 18) * 100));
  const windChillSeverity = Math.max(0, Math.min(100, ((4 - weather.windChillC) / 22) * 100));
  const blended = tempSeverity * 0.45 + windChillSeverity * 0.55;
  return Math.round(Math.max(0, Math.min(100, blended)));
}

export function classifyPriority(score: number): PriorityCategory {
  if (score >= 75) return 'Critical';
  if (score >= 55) return 'High';
  if (score >= 35) return 'Moderate';
  return 'Low';
}

export function calculateWarmthGapForShelter(shelter: Shelter): WarmthGapResult {
  const { blanketShortage, jacketShortage, totalShortage } = computeShelterShortages(shelter);
  const availableUsableSupplies = shelter.usableBlankets + shelter.usableJackets;
  const totalRequested = shelter.requestedBlankets + shelter.requestedJackets;

  // 1. Unprotected resident ratio: assume a resident needs at least 1 blanket + 1 jacket baseline
  const coveredResidents = Math.min(
    shelter.residentsRequiringProtection,
    Math.min(shelter.usableBlankets, shelter.usableJackets)
  );
  const estimatedUnprotectedResidents = Math.max(
    0,
    shelter.residentsRequiringProtection - coveredResidents
  );
  const unprotectedRatioRaw =
    shelter.residentsRequiringProtection > 0
      ? estimatedUnprotectedResidents / shelter.residentsRequiringProtection
      : 0;
  const unprotectedRatioScore = Math.round(Math.min(100, unprotectedRatioRaw * 100));

  // 2. Supply deficit severity: combined shortage relative to requested total
  const supplyDeficitRaw = totalRequested > 0 ? totalShortage / totalRequested : 0;
  const supplyDeficitScore = Math.round(Math.min(100, supplyDeficitRaw * 100));

  // 3. Shelter-reported urgency
  const urgencyScore = URGENCY_POINTS[shelter.urgency];

  // 4. Simulated weather exposure
  const weatherScore = computeWeatherPoints(shelter.weather);

  const weightedTotal =
    unprotectedRatioScore * WARMTH_GAP_WEIGHTS.unprotectedRatio +
    supplyDeficitScore * WARMTH_GAP_WEIGHTS.supplyDeficit +
    urgencyScore * WARMTH_GAP_WEIGHTS.shelterUrgency +
    weatherScore * WARMTH_GAP_WEIGHTS.weatherExposure;

  const score = Math.round(Math.max(0, Math.min(100, weightedTotal)));
  const priority = classifyPriority(score);

  const factors: string[] = [];
  if (estimatedUnprotectedResidents > 0) {
    factors.push(
      `${estimatedUnprotectedResidents} of ${shelter.residentsRequiringProtection} at-risk residents lack a full blanket-and-jacket pairing (${Math.round(
        unprotectedRatioRaw * 100
      )}%).`
    );
  } else {
    factors.push(
      `Baseline blanket-and-jacket pairing is currently covered for all ${shelter.residentsRequiringProtection} at-risk residents.`
    );
  }

  if (totalShortage > 0) {
    factors.push(
      `Remaining deficit of ${blanketShortage} blankets and ${jacketShortage} jackets (${Math.round(
        supplyDeficitRaw * 100
      )}% of requested stock).`
    );
  } else {
    factors.push('No outstanding blanket or jacket deficit relative to current requests.');
  }

  factors.push(
    `Shelter self-reported urgency is ${shelter.urgency} (${urgencyScore}/100 component).`
  );
  factors.push(
    `Simulated weather context (${shelter.weather.overnightLowC}°C low, ${shelter.weather.windChillC}°C wind chill) adds ${weatherScore}/100 exposure weight.`
  );

  const explanation =
    totalShortage === 0
      ? `${shelter.name} scores ${score}/100 (${priority}) because requested blanket and jacket totals are currently met; urgency and simulated weather account for residual operational monitoring.`
      : `${shelter.name} scores ${score}/100 (${priority}), driven by ${Math.round(
          unprotectedRatioRaw * 100
        )}% unprotected coverage gap, a ${totalShortage}-unit supply deficit, ${shelter.urgency} shelter urgency, and simulated ${shelter.weather.windChillC}°C wind chill.`;

  return {
    shelterId: shelter.id,
    shelterName: shelter.name,
    district: shelter.district,
    score,
    priority,
    residentsRequiringProtection: shelter.residentsRequiringProtection,
    estimatedUnprotectedResidents,
    availableUsableSupplies,
    blanketShortage,
    jacketShortage,
    totalShortage,
    weather: shelter.weather,
    breakdown: {
      unprotectedRatioScore,
      unprotectedRatioRaw,
      supplyDeficitScore,
      supplyDeficitRaw,
      urgencyScore,
      weatherScore,
    },
    explanation,
    factors,
  };
}

export function calculateAllWarmthGaps(shelters: Shelter[]): WarmthGapResult[] {
  return shelters
    .map(calculateWarmthGapForShelter)
    .sort((a, b) => b.score - a.score || b.totalShortage - a.totalShortage);
}
