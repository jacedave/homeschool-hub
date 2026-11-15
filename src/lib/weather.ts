import type { WeatherData } from "./types";

export type Condition = "sunny" | "partly" | "cloudy" | "fog" | "rain" | "snow" | "storm";

export const CONDITION_LABEL: Record<Condition, string> = {
  sunny: "Sunny",
  partly: "Partly cloudy",
  cloudy: "Cloudy",
  fog: "Foggy",
  rain: "Rainy",
  snow: "Snowy",
  storm: "Stormy",
};

/** Weather codes from the forecast service, grouped into the few kinds of weather we show. */
function toCondition(code: number): Condition {
  if (code <= 1) return "sunny";
  if (code === 2) return "partly";
  if (code === 3) return "cloudy";
  if (code === 45 || code === 48) return "fog";
  if ((code >= 51 && code <= 67) || (code >= 80 && code <= 82)) return "rain";
  if ((code >= 71 && code <= 77) || code === 85 || code === 86) return "snow";
  if (code >= 95) return "storm";
  return "cloudy";
}

/** If two kinds of weather tie for most of the day, the more serious one is shown. */
const SEVERITY: Condition[] = ["sunny", "partly", "cloudy", "fog", "rain", "snow", "storm"];

/**
 * The kind of weather that covers most of the daytime (7am to 8pm) on a day. If hourly data isn't
 * available it falls back to the service's overall code for that day.
 */
export function dominantCondition(weather: WeatherData | null, day: string, dayIndex: number): Condition | null {
  const hourly = weather?.hourly;
  if (hourly?.time?.length) {
    const counts = new Map<Condition, number>();
    hourly.time.forEach((t, i) => {
      if (!t.startsWith(day)) return;
      const hour = Number(t.slice(11, 13));
      if (hour < 7 || hour > 20) return;
      const c = toCondition(hourly.weathercode[i]);
      counts.set(c, (counts.get(c) ?? 0) + 1);
    });
    if (counts.size) {
      return Array.from(counts.entries()).sort((a, b) => b[1] - a[1] || SEVERITY.indexOf(b[0]) - SEVERITY.indexOf(a[0]))[0][0];
    }
  }
  const code = weather?.daily?.weathercode?.[dayIndex];
  return code === undefined ? null : toCondition(code);
}
