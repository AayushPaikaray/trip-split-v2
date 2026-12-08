import { describe, expect, it } from "vitest";
import { applyModeFactor, estimateLegOffline, formatDistance, formatDuration } from "./estimate";
import { haversineKm } from "./haversine";
import { buildWeatherUrl, parseWeather, wmoInfo } from "./weather";

const delhi = { lat: 28.6139, lng: 77.209 };
const jaipur = { lat: 26.9124, lng: 75.7873 };

describe("haversine + estimates", () => {
  it("Delhi → Jaipur is about 236 km", () => {
    const d = haversineKm(delhi, jaipur);
    expect(d).toBeGreaterThan(230);
    expect(d).toBeLessThan(242);
    expect(haversineKm(delhi, delhi)).toBe(0);
  });
  it("offline estimates follow the table in 11.1", () => {
    const hav = haversineKm(delhi, jaipur);
    const train = estimateLegOffline(delhi, jaipur, "train");
    expect(train.distanceKm).toBeCloseTo(hav * 1.2, 6);
    expect(train.durationMin).toBeCloseTo(hav * 1.2, 6); // 60 km/h → 1 min per km
    expect(train.approx).toBe(true);
    const flight = estimateLegOffline(delhi, jaipur, "flight");
    expect(flight.distanceKm).toBeCloseTo(hav, 6);
    expect(flight.durationMin).toBeCloseTo((hav / 700) * 60 + 90, 6);
    const walk = estimateLegOffline(delhi, jaipur, "walk");
    expect(walk.durationMin).toBeCloseTo(((hav * 1.3) / 5) * 60, 6);
    const car = estimateLegOffline(delhi, jaipur, "car");
    expect(car.distanceKm).toBeCloseTo(hav * 1.3, 6);
    expect(car.durationMin).toBeCloseTo(((hav * 1.3) / 45) * 60, 6);
    expect(estimateLegOffline(delhi, jaipur, "bus").durationMin).toBeCloseTo(car.durationMin * 1.3, 6);
    expect(estimateLegOffline(delhi, jaipur, "bike").durationMin).toBeCloseTo(car.durationMin * 1.15, 6);
  });
  it("applyModeFactor scales OSRM durations", () => {
    expect(applyModeFactor(281000, 16200, "car")).toEqual({ distanceKm: 281, durationMin: 270, approx: false });
    expect(applyModeFactor(281000, 16200, "bus").durationMin).toBeCloseTo(351, 6);
    expect(applyModeFactor(281000, 16200, "bike").durationMin).toBeCloseTo(310.5, 6);
  });
  it("formatting", () => {
    expect(formatDuration(270)).toBe("4 h 30 m");
    expect(formatDuration(240)).toBe("4 h");
    expect(formatDuration(45)).toBe("45 m");
    expect(formatDuration(59.6)).toBe("1 h");
    expect(formatDistance(0.85)).toBe("850 m");
    expect(formatDistance(8.44)).toBe("8.4 km");
    expect(formatDistance(281.4)).toBe("281 km");
    expect(formatDistance(1234.5)).toBe("1,235 km");
  });
});

describe("weather", () => {
  it("maps WMO codes", () => {
    expect(wmoInfo(0)).toEqual({ label: "Clear sky", icon: "sun" });
    expect(wmoInfo(2).icon).toBe("cloud-sun");
    expect(wmoInfo(3).icon).toBe("cloud");
    expect(wmoInfo(45).icon).toBe("cloud-fog");
    expect(wmoInfo(53).icon).toBe("cloud-drizzle");
    expect(wmoInfo(63).icon).toBe("cloud-rain");
    expect(wmoInfo(81).icon).toBe("cloud-rain");
    expect(wmoInfo(73).icon).toBe("cloud-snow");
    expect(wmoInfo(95).icon).toBe("cloud-lightning");
    expect(wmoInfo(1234)).toEqual({ label: "Unknown", icon: "cloud" });
  });
  it("builds the Open-Meteo URL", () => {
    const u = new URL(buildWeatherUrl(26.9124, 75.7873, "2026-12-08"));
    expect(u.origin + u.pathname).toBe("https://api.open-meteo.com/v1/forecast");
    expect(Object.fromEntries(u.searchParams)).toEqual({
      latitude: "26.91", longitude: "75.79",
      daily: "weather_code,temperature_2m_max,temperature_2m_min",
      timezone: "auto", start_date: "2026-12-08", end_date: "2026-12-08",
    });
  });
  it("parses a daily response and rejects malformed ones", () => {
    const ok = { daily: { time: ["2026-12-08"], weather_code: [2], temperature_2m_max: [24.3], temperature_2m_min: [11.1] } };
    expect(parseWeather(ok)).toEqual({ code: 2, tMax: 24.3, tMin: 11.1 });
    expect(parseWeather(null)).toBeNull();
    expect(parseWeather({})).toBeNull();
    expect(parseWeather({ daily: { weather_code: [], temperature_2m_max: [], temperature_2m_min: [] } })).toBeNull();
    expect(parseWeather({ daily: { weather_code: [null], temperature_2m_max: [1], temperature_2m_min: [1] } })).toBeNull();
  });
});
