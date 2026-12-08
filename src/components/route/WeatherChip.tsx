"use client";

import { useQuery } from "@tanstack/react-query";
import {
  Cloud,
  CloudDrizzle,
  CloudFog,
  CloudLightning,
  CloudRain,
  CloudSnow,
  CloudSun,
  Sun,
  type LucideIcon,
} from "lucide-react";
import { buildWeatherUrl, parseWeather, wmoInfo, type WeatherIcon } from "@/lib/geo/weather";
import { shortDate } from "@/lib/format";
import { addDays, localDateOf, todayInTz } from "@/lib/trip/dates";
import type { Stop } from "@/lib/types";

const ICONS: Record<WeatherIcon, LucideIcon> = {
  sun: Sun,
  "cloud-sun": CloudSun,
  cloud: Cloud,
  "cloud-fog": CloudFog,
  "cloud-drizzle": CloudDrizzle,
  "cloud-rain": CloudRain,
  "cloud-snow": CloudSnow,
  "cloud-lightning": CloudLightning,
};

/** Forecast for the stop's arrival day (or today when it's out of range). Renders nothing on failure. */
export function WeatherChip({ stop, timeZone }: { stop: Stop; timeZone: string }) {
  const today = todayInTz(timeZone);
  const arrive = stop.arrive_at ? localDateOf(stop.arrive_at, timeZone) : null;
  const inRange = arrive !== null && arrive >= today && arrive <= addDays(today, 15);
  const date = inRange ? arrive! : today;
  const enabled = stop.lat != null && stop.lng != null;

  const q = useQuery({
    queryKey: ["weather", stop.lat?.toFixed(2), stop.lng?.toFixed(2), date],
    queryFn: async () => {
      const res = await fetch(buildWeatherUrl(stop.lat!, stop.lng!, date));
      if (!res.ok) throw new Error("weather");
      return parseWeather(await res.json());
    },
    enabled,
    staleTime: 60 * 60 * 1000,
    retry: 0,
  });

  if (!q.data) return null;
  const info = wmoInfo(q.data.code);
  const Icon = ICONS[info.icon];
  return (
    <span
      className="inline-flex items-center gap-1 rounded-full bg-muted px-2 py-0.5 text-xs text-muted-foreground"
      title={`${info.label} · ${inRange ? shortDate(date) : "today"}`}
    >
      <Icon className="size-3.5" />
      <span className="money">
        {Math.round(q.data.tMax)}° / {Math.round(q.data.tMin)}°
      </span>
      {!inRange && <span>now</span>}
    </span>
  );
}
