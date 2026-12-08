import type { ISODate } from "@/lib/types";

export type WeatherIcon =
  | "sun"
  | "cloud-sun"
  | "cloud"
  | "cloud-fog"
  | "cloud-drizzle"
  | "cloud-rain"
  | "cloud-snow"
  | "cloud-lightning";

export interface WeatherInfo {
  label: string;
  icon: WeatherIcon;
}

export interface DayWeather {
  code: number;
  tMax: number;
  tMin: number;
}

const WMO: Record<number, WeatherInfo> = {
  0: { label: "Clear sky", icon: "sun" },
  1: { label: "Mainly clear", icon: "cloud-sun" },
  2: { label: "Partly cloudy", icon: "cloud-sun" },
  3: { label: "Overcast", icon: "cloud" },
  45: { label: "Fog", icon: "cloud-fog" },
  48: { label: "Rime fog", icon: "cloud-fog" },
  51: { label: "Light drizzle", icon: "cloud-drizzle" },
  53: { label: "Drizzle", icon: "cloud-drizzle" },
  55: { label: "Heavy drizzle", icon: "cloud-drizzle" },
  56: { label: "Freezing drizzle", icon: "cloud-drizzle" },
  57: { label: "Freezing drizzle", icon: "cloud-drizzle" },
  61: { label: "Light rain", icon: "cloud-rain" },
  63: { label: "Rain", icon: "cloud-rain" },
  65: { label: "Heavy rain", icon: "cloud-rain" },
  66: { label: "Freezing rain", icon: "cloud-rain" },
  67: { label: "Freezing rain", icon: "cloud-rain" },
  71: { label: "Light snow", icon: "cloud-snow" },
  73: { label: "Snow", icon: "cloud-snow" },
  75: { label: "Heavy snow", icon: "cloud-snow" },
  77: { label: "Snow grains", icon: "cloud-snow" },
  80: { label: "Light showers", icon: "cloud-rain" },
  81: { label: "Showers", icon: "cloud-rain" },
  82: { label: "Heavy showers", icon: "cloud-rain" },
  85: { label: "Snow showers", icon: "cloud-snow" },
  86: { label: "Heavy snow showers", icon: "cloud-snow" },
  95: { label: "Thunderstorm", icon: "cloud-lightning" },
  96: { label: "Thunderstorm with hail", icon: "cloud-lightning" },
  99: { label: "Thunderstorm with hail", icon: "cloud-lightning" },
};

export function wmoInfo(code: number): WeatherInfo {
  return WMO[code] ?? { label: "Unknown", icon: "cloud" };
}

export function buildWeatherUrl(lat: number, lng: number, date: ISODate): string {
  const params = new URLSearchParams({
    latitude: lat.toFixed(2),
    longitude: lng.toFixed(2),
    daily: "weather_code,temperature_2m_max,temperature_2m_min",
    timezone: "auto",
    start_date: date,
    end_date: date,
  });
  return `https://api.open-meteo.com/v1/forecast?${params.toString()}`;
}

/** First day of an Open-Meteo daily response, or null when malformed. */
export function parseWeather(json: unknown): DayWeather | null {
  if (typeof json !== "object" || json === null) return null;
  const daily = (json as { daily?: unknown }).daily;
  if (typeof daily !== "object" || daily === null) return null;
  const d = daily as Record<string, unknown>;
  const first = (v: unknown): number | null =>
    Array.isArray(v) && typeof v[0] === "number" && Number.isFinite(v[0]) ? v[0] : null;
  const code = first(d.weather_code);
  const tMax = first(d.temperature_2m_max);
  const tMin = first(d.temperature_2m_min);
  if (code === null || tMax === null || tMin === null) return null;
  return { code, tMax, tMin };
}
