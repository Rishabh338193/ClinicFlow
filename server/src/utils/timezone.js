export const DEFAULT_TIMEZONE = "Asia/Kolkata";

const WEEKDAY_MAP = {
  Sun: 0,
  Mon: 1,
  Tue: 2,
  Wed: 3,
  Thu: 4,
  Fri: 5,
  Sat: 6,
};

/**
 * Extracts calendar components of a UTC Date in the given IANA timezone.
 * @param {Date} date
 * @param {string} [timeZone="Asia/Kolkata"]
 */
export function getZonedParts(date, timeZone = DEFAULT_TIMEZONE) {
  const formatter = new Intl.DateTimeFormat("en-US", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    weekday: "short",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  });

  const parts = {};
  for (const part of formatter.formatToParts(date)) {
    parts[part.type] = part.value;
  }

  const hour = parts.hour === "24" ? "00" : parts.hour;
  return {
    year: Number(parts.year),
    month: Number(parts.month),
    day: Number(parts.day),
    hour: Number(hour),
    minute: Number(parts.minute),
    second: Number(parts.second),
    dateStr: `${parts.year}-${parts.month}-${parts.day}`,
    timeStr: `${hour}:${parts.minute}`,
    dayOfWeek: WEEKDAY_MAP[parts.weekday],
  };
}

/**
 * Computes the timezone offset in minutes (local - UTC) for a given instant.
 * @param {Date} date
 * @param {string} [timeZone="Asia/Kolkata"]
 */
function getTimezoneOffsetMinutes(date, timeZone = DEFAULT_TIMEZONE) {
  const zoned = getZonedParts(date, timeZone);
  const asUtcMs = Date.UTC(
    zoned.year,
    zoned.month - 1,
    zoned.day,
    zoned.hour,
    zoned.minute,
    zoned.second
  );
  return Math.round((asUtcMs - date.getTime()) / 60000);
}

/**
 * Converts a local clinic date ("YYYY-MM-DD") and time ("HH:mm") into a UTC Date.
 * @param {string} dateStr
 * @param {string} timeStr
 * @param {string} [timeZone="Asia/Kolkata"]
 * @returns {Date}
 */
export function localDateTimeToUtc(dateStr, timeStr, timeZone = DEFAULT_TIMEZONE) {
  const [year, month, day] = dateStr.split("-").map(Number);
  const [hour, minute] = timeStr.split(":").map(Number);
  const utcGuessMs = Date.UTC(year, month - 1, day, hour, minute, 0, 0);
  const offsetMinutes = getTimezoneOffsetMinutes(new Date(utcGuessMs), timeZone);
  const exactUtcMs = utcGuessMs - offsetMinutes * 60000;
  // Re-check offset in case of DST boundary
  const verifiedOffset = getTimezoneOffsetMinutes(new Date(exactUtcMs), timeZone);
  return new Date(utcGuessMs - verifiedOffset * 60000);
}

/**
 * Returns UTC bounds and weekday (0..6) for a clinic's local calendar date ("YYYY-MM-DD").
 * @param {string} dateStr
 * @param {string} [timeZone="Asia/Kolkata"]
 */
export function getClinicDayBoundsUtc(dateStr, timeZone = DEFAULT_TIMEZONE) {
  const dayStartUtc = localDateTimeToUtc(dateStr, "00:00", timeZone);
  const next = new Date(dateStr + "T00:00:00Z");
  next.setUTCDate(next.getUTCDate()+1);
  const dayEndUtc = localDateTimeToUtc(next.toISOString().slice(0,10), "00:00", timeZone);
  const parts = getZonedParts(new Date(dayStartUtc.getTime() + 12 * 60 * 60 * 1000), timeZone);
  return {
    dayStartUtc,
    dayEndUtc,
    dayOfWeek: parts.dayOfWeek,
  };
}

/**
 * Formats an appointment UTC timestamp into both UTC ISO and clinic local display strings.
 * @param {Date | string} utcDate
 * @param {string} [timeZone="Asia/Kolkata"]
 */
export function formatAppointmentTime(utcDate, timeZone = DEFAULT_TIMEZONE) {
  const d = utcDate instanceof Date ? utcDate : new Date(utcDate);
  const zoned = getZonedParts(d, timeZone);
  return {
    utc: d.toISOString(),
    timeZone,
    localDate: zoned.dateStr,
    localTime: zoned.timeStr,
  };
}

/**
 * Parses "HH:mm" into total minutes from midnight.
 * @param {string} timeStr
 */
export function timeToMinutes(timeStr) {
  const [h, m] = timeStr.split(":").map(Number);
  return h * 60 + m;
}

/**
 * Formats minutes from midnight into "HH:mm".
 * @param {number} totalMinutes
 */
export function minutesToTime(totalMinutes) {
  const h = Math.floor(totalMinutes / 60);
  const m = totalMinutes % 60;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}
