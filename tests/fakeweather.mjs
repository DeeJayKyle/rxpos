// A stand-in for Open-Meteo (the weather service) in the browser tests (1 Dec 2026 audit). The weather checks used
// the real service, so they failed on any machine without that internet access and CI could only skip them: the
// weather card and the 6-hourly outside log were never really tested. The page now gets the same JSON shape
// Open-Meteo sends (src/weather.ts fetchWeather, searchPlaces), every time.
//   import { fakeWeather } from './fakeweather.mjs';  await fakeWeather(page);   (before the page loads)

const pad = (n) => String(n).padStart(2, '0');
const stamp = (d) => `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}T${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`;

/** A forecast like Open-Meteo's (timezone "GMT"): yesterday, today and tomorrow by the hour */
export function forecast(now = new Date()) {
  const start = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - 1);
  const time = [], temperature_2m = [], relative_humidity_2m = [], precipitation_probability = [];
  for (let i = 0; i < 72; i++) {
    time.push(stamp(new Date(start + i * 3600e3)));
    temperature_2m.push(Math.round((22 + 5 * Math.sin(((i % 24) - 9) * Math.PI / 12)) * 10) / 10);
    relative_humidity_2m.push(60 + (i % 24));
    precipitation_probability.push((i * 7) % 60);
  }
  const days = [0, 1, 2].map((k) => stamp(new Date(start + k * 864e5)).slice(0, 10));
  const cur = new Date(Math.floor(now.getTime() / 900e3) * 900e3);
  return {
    latitude: 0.35, longitude: 32.58, timezone: 'GMT', utc_offset_seconds: 0,
    current: { time: stamp(cur), temperature_2m: 24.6, relative_humidity_2m: 68, apparent_temperature: 25.1, weather_code: 2, wind_speed_10m: 9.4, precipitation: 0 },
    hourly: { time, temperature_2m, relative_humidity_2m, precipitation_probability },
    daily: { time: days, temperature_2m_max: [27.1, 27.4, 26.8], temperature_2m_min: [17.2, 17.5, 17.9], precipitation_probability_max: [40, 55, 30], uv_index_max: [9.1, 8.7, 9.4], weather_code: [2, 61, 3] },
  };
}

const PLACES = { results: [{ name: 'Kampala', admin1: 'Central Region', country: 'Uganda', latitude: 0.3476, longitude: 32.5825 }] };

/**
 * Answer the page's weather requests with the stand-in. Other requests go on as usual. If the test intercepts
 * requests itself, call it with `{ only: true }` and pass each request to the returned handler first (it returns true
 * when it answered).
 */
export async function fakeWeather(page, { only = false } = {}) {
  const answer = (req) => {
    const host = (() => { try { return new URL(req.url()).hostname; } catch { return ''; } })();
    if (host !== 'api.open-meteo.com' && host !== 'geocoding-api.open-meteo.com') return false;
    const headers = { 'Access-Control-Allow-Origin': '*' };
    if (req.method() === 'OPTIONS') req.respond({ status: 204, headers: { ...headers, 'Access-Control-Allow-Headers': '*' } });
    else req.respond({ status: 200, headers, contentType: 'application/json', body: JSON.stringify(host.startsWith('geocoding') ? PLACES : forecast()) });
    return true;
  };
  if (only) return answer;
  await page.setRequestInterception(true);
  page.on('request', (req) => { if (req.isInterceptResolutionHandled()) return; if (!answer(req)) req.continue(); });
  return answer;
}
