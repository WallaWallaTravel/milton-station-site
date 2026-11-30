import { BUSINESS_TIME_ZONE } from "./config.js";

const WEEKDAY_FROM_MONDAY = { Mon: 0, Tue: 1, Wed: 2, Thu: 3, Fri: 4, Sat: 5, Sun: 6 };

export function zoneOffsetMs(date, timeZone = BUSINESS_TIME_ZONE) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", {
      timeZone,
      hourCycle: "h23",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    }).formatToParts(date).map((part) => [part.type, part.value]),
  );
  let hour = Number(parts.hour);
  if (hour === 24) hour = 0;
  const asUtc = Date.UTC(Number(parts.year), Number(parts.month) - 1, Number(parts.day), hour, Number(parts.minute), Number(parts.second));
  return asUtc - date.getTime();
}

export function zonedDayStart(year, month, day, timeZone = BUSINESS_TIME_ZONE) {
  const utcGuess = Date.UTC(year, month - 1, day, 0, 0, 0);
  let utc = utcGuess - zoneOffsetMs(new Date(utcGuess), timeZone);
  utc = utcGuess - zoneOffsetMs(new Date(utc), timeZone);
  return new Date(utc);
}

export function addDays(year, month, day, days) {
  const utc = new Date(Date.UTC(year, month - 1, day));
  utc.setUTCDate(utc.getUTCDate() + days);
  return { year: utc.getUTCFullYear(), month: utc.getUTCMonth() + 1, day: utc.getUTCDate() };
}

export function isoDate(parts) {
  const month = String(parts.month).padStart(2, "0");
  const day = String(parts.day).padStart(2, "0");
  return `${parts.year}-${month}-${day}`;
}

export function todayParts(now = new Date(), timeZone = BUSINESS_TIME_ZONE) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      weekday: "short",
    }).formatToParts(now).map((part) => [part.type, part.value]),
  );
  return {
    year: Number(parts.year),
    month: Number(parts.month),
    day: Number(parts.day),
    weekday: parts.weekday,
  };
}

export function pacificDateKey(value, timeZone = BUSINESS_TIME_ZONE) {
  const date = value instanceof Date ? value : new Date(value);
  return isoDate(todayParts(date, timeZone));
}

function bounds(start, endExclusive) {
  const inclusiveEnd = addDays(endExclusive.year, endExclusive.month, endExclusive.day, -1);
  return {
    start: zonedDayStart(start.year, start.month, start.day),
    end: zonedDayStart(endExclusive.year, endExclusive.month, endExclusive.day),
    startDate: isoDate(start),
    endDate: isoDate(inclusiveEnd),
  };
}

function nextMonth(year, month) {
  if (month === 12) return { year: year + 1, month: 1, day: 1 };
  return { year, month: month + 1, day: 1 };
}

export function rangeForPreset(preset, now = new Date()) {
  const today = todayParts(now);
  if (preset === "today") {
    return bounds(today, addDays(today.year, today.month, today.day, 1));
  }
  if (preset === "week") {
    const offset = WEEKDAY_FROM_MONDAY[today.weekday];
    const start = addDays(today.year, today.month, today.day, -offset);
    return bounds(start, addDays(start.year, start.month, start.day, 7));
  }
  if (preset === "month") {
    return bounds(
      { year: today.year, month: today.month, day: 1 },
      nextMonth(today.year, today.month),
    );
  }
  if (preset === "last-month") {
    const prev = today.month === 1
      ? { year: today.year - 1, month: 12, day: 1 }
      : { year: today.year, month: today.month - 1, day: 1 };
    return bounds(prev, { year: today.year, month: today.month, day: 1 });
  }
  return null;
}

export function rangeForDates(startIso, endIso) {
  const start = parseIsoDate(startIso);
  const end = parseIsoDate(endIso);
  if (!start || !end) return { error: "Choose a start and end date." };
  const startMs = Date.UTC(start.year, start.month - 1, start.day);
  const endMs = Date.UTC(end.year, end.month - 1, end.day);
  if (endMs < startMs) return { error: "The end date is before the start date." };
  const spanDays = Math.round((endMs - startMs) / 86400000) + 1;
  if (spanDays > 800) return { error: "Choose a range of two years or less." };
  return bounds(start, addDays(end.year, end.month, end.day, 1));
}

export function parseIsoDate(value) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value || "");
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const check = new Date(Date.UTC(year, month - 1, day));
  if (check.getUTCFullYear() !== year || check.getUTCMonth() !== month - 1 || check.getUTCDate() !== day) return null;
  return { year, month, day };
}

export function formatRangeLabel(range) {
  const start = formatUsLong(range.startDate);
  const end = formatUsLong(range.endDate);
  if (range.startDate === range.endDate) return start;
  return `${start} – ${end}`;
}

function formatUsLong(iso) {
  const parts = parseIsoDate(iso);
  if (!parts) return iso;
  const date = new Date(Date.UTC(parts.year, parts.month - 1, parts.day));
  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  }).format(date);
}
