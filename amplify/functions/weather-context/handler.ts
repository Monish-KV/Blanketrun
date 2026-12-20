const ALLOWED_WEATHER_HOSTS = new Set([
  'api.openweathermap.org',
  'api.weatherapi.com',
  'api.open-meteo.com',
]);

/**
 * Server-side weather context proxy.
 * If WEATHER_API_KEY and an allowlisted HTTPS WEATHER_API_BASE_URL are unset,
 * returns isSimulated: true so the frontend never represents sample weather as live.
 */
export const handler = async (event: { arguments: { district: string } }) => {
  const apiKey = process.env.WEATHER_API_KEY?.trim();
  const baseUrl = process.env.WEATHER_API_BASE_URL?.trim();

  if (!apiKey || !baseUrl) {
    return {
      district: event.arguments.district,
      overnightLowC: 4,
      windChillC: 1,
      condition: 'Cold hazy conditions',
      humidityPct: 78,
      advisory: 'Cold advisory',
      sourceLabel: 'Simulated scenario (no live weather API configured)',
      observedDate: new Date().toISOString().slice(0, 10),
      isSimulated: true,
    };
  }

  let parsedUrl: URL;
  try {
    parsedUrl = new URL(baseUrl);
  } catch {
    throw new Error('CONFIGURATION_ERROR: WEATHER_API_BASE_URL is not a valid URL.');
  }
  if (parsedUrl.protocol !== 'https:' || !ALLOWED_WEATHER_HOSTS.has(parsedUrl.hostname)) {
    throw new Error('CONFIGURATION_ERROR: WEATHER_API_BASE_URL host is not in the allowlist.');
  }

  parsedUrl.searchParams.set('q', event.arguments.district);
  parsedUrl.searchParams.set('appid', apiKey);
  parsedUrl.searchParams.set('units', 'metric');

  const response = await fetch(parsedUrl.toString());
  if (!response.ok) {
    throw new Error(`Weather API responded with HTTP ${response.status}`);
  }
  const data = (await response.json()) as {
    main?: { temp_min?: number; feels_like?: number; humidity?: number };
    weather?: Array<{ description?: string }>;
  };

  const overnightLowC = Math.round(data.main?.temp_min ?? 5);
  const windChillC = Math.round(data.main?.feels_like ?? overnightLowC);
  const humidityPct = Math.round(data.main?.humidity ?? 70);
  const condition = data.weather?.[0]?.description ?? 'Observed conditions';
  const advisory =
    windChillC <= -1 || overnightLowC <= 2
      ? 'Severe cold'
      : windChillC <= 4 || overnightLowC <= 6
      ? 'Cold advisory'
      : overnightLowC <= 9
      ? 'Frost risk'
      : 'Seasonable cold';

  return {
    district: event.arguments.district,
    overnightLowC,
    windChillC,
    condition,
    humidityPct,
    advisory,
    sourceLabel: `Live backend weather (${parsedUrl.hostname})`,
    observedDate: new Date().toISOString().slice(0, 10),
    isSimulated: false,
  };
};
