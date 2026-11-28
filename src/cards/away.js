// @ts-check
import toEmoji from "emoji-name-map";
import { Card } from "../common/Card.js";
import { icons } from "../common/icons.js";
import {
  clampValue,
  encodeHTML,
  flexLayout,
  getCardColors,
  isValidHexColor,
  measureText,
  wrapTextMultiline,
} from "../common/utils.js";

const DEFAULT_WIDTH = 450;
const MIN_WIDTH = 360;
const COMPACT_DEFAULT_WIDTH = 420;
const COMPACT_MIN_WIDTH = 300;
const NO_BADGE_DEFAULT_WIDTH = 350;

const DEFAULT_STATUS_COLORS = {
  available: "#2ea043",
  away: "#d29922",
  busy: "#f85149",
};

const DEFAULT_LABELS = {
  available: "Available",
  away: "Away",
  busy: "Busy",
};

const DEFAULT_MESSAGES = {
  available: "Available & open to collaborate",
  away: "Currently away — responses may be delayed",
  busy: "Currently busy — limited availability",
};

const DAY_NAMES = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const DAY_MAP = {
  sun: 0,
  sunday: 0,
  mon: 1,
  monday: 1,
  tue: 2,
  tues: 2,
  tuesday: 2,
  wed: 3,
  wednesday: 3,
  thu: 4,
  thur: 4,
  thurs: 4,
  thursday: 4,
  fri: 5,
  friday: 5,
  sat: 6,
  saturday: 6,
};

/**
 * Resolve a GitHub status emoji (either `:shortcode:` or Unicode emoji).
 *
 * @param {string | null | undefined} rawEmoji Raw emoji string from GitHub.
 * @returns {string} Resolved Unicode emoji or empty string.
 */
const resolveEmoji = (rawEmoji) => {
  if (!rawEmoji || typeof rawEmoji !== "string") {
    return "";
  }
  const trimmed = rawEmoji.trim();
  if (!trimmed) {
    return "";
  }
  if (/^:[a-zA-Z0-9_+-]+:$/.test(trimmed)) {
    return toEmoji.get(trimmed) || "";
  }
  return trimmed;
};

/**
 * Parse a UTC/GMT offset timezone string like `UTC+5:30`, `UTC-8`, `GMT+2`.
 *
 * @param {string} tz Timezone string.
 * @returns {{ offsetMinutes: number, label: string } | null}
 */
const parseFixedOffsetTimezone = (tz) => {
  const match = /^(?:UTC|GMT)\s*([+-])\s*(\d{1,2})(?::?(\d{2}))?$/i.exec(
    tz.trim(),
  );
  if (!match) {
    return null;
  }
  const sign = match[1] === "-" ? -1 : 1;
  const hours = parseInt(match[2], 10);
  const minutes = match[3] ? parseInt(match[3], 10) : 0;
  if (hours > 14 || minutes >= 60) {
    return null;
  }
  const offsetMinutes = sign * (hours * 60 + minutes);
  const label = `UTC${match[1]}${hours}${minutes ? `:${String(minutes).padStart(2, "0")}` : ""}`;
  return { offsetMinutes, label };
};

/**
 * Get date/time components and formatted time for a given timezone.
 *
 * @param {Date} now Reference date.
 * @param {string} timezone IANA timezone or UTC offset string.
 * @param {"12h" | "24h"} timeFormat Clock format.
 * @returns {{
 *   year: number,
 *   month: number,
 *   day: number,
 *   weekdayIndex: number,
 *   hour: number,
 *   minute: number,
 *   formattedTime: string,
 *   tzLabel: string,
 * } | null}
 */
const getZonedDateParts = (now, timezone, timeFormat = "12h") => {
  if (!timezone || typeof timezone !== "string") {
    return null;
  }
  const tz = timezone.trim();
  if (!tz) {
    return null;
  }

  const fixed = parseFixedOffsetTimezone(tz);
  if (fixed) {
    const shifted = new Date(now.getTime() + fixed.offsetMinutes * 60 * 1000);
    const hour = shifted.getUTCHours();
    const minute = shifted.getUTCMinutes();
    const minuteStr = String(minute).padStart(2, "0");
    let timeStr;
    if (timeFormat === "24h") {
      timeStr = `${String(hour).padStart(2, "0")}:${minuteStr}`;
    } else {
      const period = hour >= 12 ? "PM" : "AM";
      const h12 = hour % 12 || 12;
      timeStr = `${h12}:${minuteStr} ${period}`;
    }
    return {
      year: shifted.getUTCFullYear(),
      month: shifted.getUTCMonth() + 1,
      day: shifted.getUTCDate(),
      weekdayIndex: shifted.getUTCDay(),
      hour,
      minute,
      formattedTime: `${timeStr} ${fixed.label}`,
      tzLabel: fixed.label,
    };
  }

  try {
    const partsFormatter = new Intl.DateTimeFormat("en-US", {
      timeZone: tz,
      year: "numeric",
      month: "numeric",
      day: "numeric",
      weekday: "short",
      hour: "numeric",
      minute: "numeric",
      hourCycle: "h23",
    });
    const parts = partsFormatter.formatToParts(now);
    const map = {};
    for (const part of parts) {
      map[part.type] = part.value;
    }

    const tzFormatter = new Intl.DateTimeFormat("en-US", {
      timeZone: tz,
      timeZoneName: "short",
      hour: "numeric",
    });
    const tzPart = tzFormatter
      .formatToParts(now)
      .find((p) => p.type === "timeZoneName");
    const tzLabel = tzPart ? tzPart.value : tz;

    const hour = parseInt(map.hour, 10) % 24;
    const minute = parseInt(map.minute, 10);
    const weekdayIndex = DAY_MAP[String(map.weekday || "").toLowerCase()] ?? 0;

    const displayFormatter = new Intl.DateTimeFormat("en-US", {
      timeZone: tz,
      hour: timeFormat === "24h" ? "2-digit" : "numeric",
      minute: "2-digit",
      hour12: timeFormat !== "24h",
    });
    const formattedTime = `${displayFormatter.format(now)} ${tzLabel}`;

    return {
      year: parseInt(map.year, 10),
      month: parseInt(map.month, 10),
      day: parseInt(map.day, 10),
      weekdayIndex,
      hour,
      minute,
      formattedTime,
      tzLabel,
    };
  } catch {
    return null;
  }
};

/**
 * Parse working hours string such as `09:00-17:00`, `9-17`, or `22:00-06:00`.
 *
 * @param {string | undefined} raw Working hours string.
 * @returns {{ startMinutes: number, endMinutes: number, formatted: string } | null}
 */
const parseWorkingHours = (raw) => {
  if (!raw || typeof raw !== "string") {
    return null;
  }
  const match =
    /^\s*(\d{1,2})(?::(\d{2}))?\s*(?:-|–|to)\s*(\d{1,2})(?::(\d{2}))?\s*$/i.exec(
      raw,
    );
  if (!match) {
    return null;
  }
  const sh = parseInt(match[1], 10);
  const sm = match[2] ? parseInt(match[2], 10) : 0;
  const eh = parseInt(match[3], 10);
  const em = match[4] ? parseInt(match[4], 10) : 0;

  if (
    sh > 23 ||
    sm > 59 ||
    eh > 24 ||
    em > 59 ||
    (eh === 24 && em > 0)
  ) {
    return null;
  }

  const startMinutes = sh * 60 + sm;
  const endMinutes = eh * 60 + em;
  const pad = (n) => String(n).padStart(2, "0");
  const formatted = `${pad(sh)}:${pad(sm)}-${pad(eh)}:${pad(em)}`;

  return { startMinutes, endMinutes, formatted };
};

/**
 * Parse active days string such as `Mon-Fri`, `Mon,Wed,Fri`, `Weekdays`, `Daily`.
 *
 * @param {string | undefined} raw Active days string.
 * @returns {{ days: Set<number>, formatted: string } | null}
 */
const parseActiveDays = (raw) => {
  if (!raw || typeof raw !== "string") {
    return null;
  }
  const trimmed = raw.trim();
  if (!trimmed) {
    return null;
  }
  const lower = trimmed.toLowerCase();
  if (lower === "daily" || lower === "everyday" || lower === "all") {
    return { days: new Set([0, 1, 2, 3, 4, 5, 6]), formatted: "Daily" };
  }
  if (lower === "weekdays") {
    return { days: new Set([1, 2, 3, 4, 5]), formatted: "Mon-Fri" };
  }
  if (lower === "weekends") {
    return { days: new Set([0, 6]), formatted: "Sat-Sun" };
  }

  const days = new Set();
  const formattedParts = [];

  for (const token of trimmed.split(",")) {
    const part = token.trim();
    if (!part) continue;
    const rangeMatch = /^([a-z]+)\s*(?:-|–)\s*([a-z]+)$/i.exec(part);
    if (rangeMatch) {
      const start = DAY_MAP[rangeMatch[1].toLowerCase()];
      const end = DAY_MAP[rangeMatch[2].toLowerCase()];
      if (start === undefined || end === undefined) {
        return null;
      }
      let idx = start;
      while (true) {
        days.add(idx);
        if (idx === end) break;
        idx = (idx + 1) % 7;
      }
      formattedParts.push(`${DAY_NAMES[start]}-${DAY_NAMES[end]}`);
    } else {
      const dayIdx = DAY_MAP[part.toLowerCase()];
      if (dayIdx === undefined) {
        return null;
      }
      days.add(dayIdx);
      formattedParts.push(DAY_NAMES[dayIdx]);
    }
  }

  if (days.size === 0) {
    return null;
  }

  return { days, formatted: formattedParts.join(", ") };
};

/**
 * Evaluate timezone local time and schedule status.
 *
 * @param {object} params Schedule parameters.
 * @param {string=} params.timezone Timezone identifier.
 * @param {string=} params.working_hours Working hours range.
 * @param {string=} params.active_days Active days specification.
 * @param {"12h" | "24h"=} params.time_format Time format.
 * @param {Date} params.now Reference current date.
 * @returns {{
 *   localTime: string | null,
 *   scheduleText: string | null,
 *   isWithinSchedule: boolean | null,
 *   zonedParts: ReturnType<typeof getZonedDateParts>,
 * }}
 */
const evaluateSchedule = ({
  timezone,
  working_hours,
  active_days,
  time_format = "12h",
  now,
}) => {
  const effectiveTz = timezone || (working_hours || active_days ? "UTC" : "");
  const zonedParts = effectiveTz
    ? getZonedDateParts(now, effectiveTz, time_format)
    : null;
  const parsedHours = parseWorkingHours(working_hours);
  const parsedDays = parseActiveDays(active_days);

  const localTime = timezone && zonedParts ? zonedParts.formattedTime : null;

  const scheduleSegments = [];
  if (parsedDays) {
    scheduleSegments.push(parsedDays.formatted);
  }
  if (parsedHours) {
    scheduleSegments.push(parsedHours.formatted);
  }
  const scheduleText =
    scheduleSegments.length > 0 ? scheduleSegments.join(" · ") : null;

  let isWithinSchedule = null;
  if (zonedParts && (parsedHours || parsedDays)) {
    const allowedDays = parsedDays
      ? parsedDays.days
      : new Set([0, 1, 2, 3, 4, 5, 6]);
    const currentMinutes = zonedParts.hour * 60 + zonedParts.minute;
    const todayAllowed = allowedDays.has(zonedParts.weekdayIndex);

    if (!parsedHours) {
      isWithinSchedule = todayAllowed;
    } else if (parsedHours.startMinutes <= parsedHours.endMinutes) {
      isWithinSchedule =
        todayAllowed &&
        currentMinutes >= parsedHours.startMinutes &&
        currentMinutes < parsedHours.endMinutes;
    } else {
      // Overnight shift (e.g. 22:00-06:00)
      const yesterdayIdx = (zonedParts.weekdayIndex + 6) % 7;
      const yesterdayAllowed = allowedDays.has(yesterdayIdx);
      isWithinSchedule =
        (todayAllowed && currentMinutes >= parsedHours.startMinutes) ||
        (yesterdayAllowed && currentMinutes < parsedHours.endMinutes);
    }
  }

  return { localTime, scheduleText, isWithinSchedule, zonedParts };
};

/**
 * Format a return date and/or countdown relative to `now`.
 *
 * @param {string | null | undefined} returnDateInput ISO date (`YYYY-MM-DD`) or ISO datetime string.
 * @param {object} options Formatting options.
 * @param {Date} options.now Reference current date.
 * @param {"both" | "date" | "countdown"=} options.format Output format.
 * @param {string=} options.timezone Optional timezone for date display.
 * @returns {string | null} Formatted return text, or null if invalid or in the past.
 */
const formatReturnInfo = (
  returnDateInput,
  { now, format = "both", timezone } = { now: new Date() },
) => {
  if (!returnDateInput || typeof returnDateInput !== "string") {
    return null;
  }
  const trimmed = returnDateInput.trim();
  if (!trimmed) {
    return null;
  }

  const dateOnlyMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(trimmed);
  if (dateOnlyMatch) {
    const targetYear = parseInt(dateOnlyMatch[1], 10);
    const targetMonth = parseInt(dateOnlyMatch[2], 10);
    const targetDay = parseInt(dateOnlyMatch[3], 10);
    const targetUtc = Date.UTC(targetYear, targetMonth - 1, targetDay);
    if (Number.isNaN(targetUtc)) {
      return null;
    }

    const zonedNow = timezone ? getZonedDateParts(now, timezone) : null;
    const nowYear = zonedNow ? zonedNow.year : now.getUTCFullYear();
    const nowMonth = zonedNow ? zonedNow.month : now.getUTCMonth() + 1;
    const nowDay = zonedNow ? zonedNow.day : now.getUTCDate();
    const todayUtc = Date.UTC(nowYear, nowMonth - 1, nowDay);

    const diffDays = Math.round((targetUtc - todayUtc) / (1000 * 60 * 60 * 24));
    if (diffDays < 0) {
      return null;
    }

    const dateObj = new Date(targetUtc);
    const dateLabel = dateObj.toLocaleDateString("en-US", {
      month: "short",
      day: "numeric",
      ...(targetYear !== nowYear ? { year: "numeric" } : {}),
      timeZone: "UTC",
    });

    const countdownLong =
      diffDays === 0
        ? "Today"
        : diffDays === 1
          ? "Tomorrow"
          : `In ${diffDays} days`;
    const countdownShort =
      diffDays === 0 ? "today" : diffDays === 1 ? "tomorrow" : `in ${diffDays}d`;

    if (format === "date") {
      return dateLabel;
    }
    if (format === "countdown") {
      return countdownLong;
    }
    return `${dateLabel} (${countdownShort})`;
  }

  const targetDate = new Date(trimmed);
  if (Number.isNaN(targetDate.getTime())) {
    return null;
  }

  const diffMs = targetDate.getTime() - now.getTime();
  if (diffMs <= 0) {
    return null;
  }

  const diffMinutes = Math.round(diffMs / (1000 * 60));
  const diffHours = Math.floor(diffMinutes / 60);
  const diffDays = Math.ceil(diffMs / (1000 * 60 * 60 * 24));

  let countdownLong;
  let countdownShort;
  if (diffMinutes < 60) {
    const mins = Math.max(1, diffMinutes);
    countdownLong = `In ${mins}m`;
    countdownShort = `in ${mins}m`;
  } else if (diffHours < 24) {
    const remMins = diffMinutes % 60;
    countdownLong =
      remMins > 0 ? `In ${diffHours}h ${remMins}m` : `In ${diffHours}h`;
    countdownShort = `in ${diffHours}h`;
  } else if (diffDays === 1) {
    countdownLong = "Tomorrow";
    countdownShort = "tomorrow";
  } else {
    countdownLong = `In ${diffDays} days`;
    countdownShort = `in ${diffDays}d`;
  }

  const displayTz = timezone && !parseFixedOffsetTimezone(timezone) ? timezone : "UTC";
  let dateLabel;
  try {
    const sameYear = targetDate.getUTCFullYear() === now.getUTCFullYear();
    dateLabel = targetDate.toLocaleDateString("en-US", {
      month: "short",
      day: "numeric",
      ...(sameYear ? {} : { year: "numeric" }),
      timeZone: displayTz,
    });
  } catch {
    dateLabel = targetDate.toISOString().slice(0, 10);
  }

  if (format === "date") {
    return dateLabel;
  }
  if (format === "countdown") {
    return countdownLong;
  }
  return `${dateLabel} (${countdownShort})`;
};

/**
 * Format a last-active timestamp or date string into a concise relative string.
 *
 * @param {string | null | undefined} lastActive ISO timestamp or `YYYY-MM-DD` date.
 * @param {"timestamp" | "date" | null | undefined} precision Timestamp vs date precision.
 * @param {Date} now Reference current date.
 * @returns {string | null}
 */
const formatLastActive = (lastActive, precision, now) => {
  if (!lastActive || typeof lastActive !== "string") {
    return null;
  }

  const isDateOnly =
    precision === "date" || /^\d{4}-\d{2}-\d{2}$/.test(lastActive.trim());

  if (isDateOnly) {
    const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(lastActive.trim());
    if (!match) return null;
    const targetUtc = Date.UTC(
      parseInt(match[1], 10),
      parseInt(match[2], 10) - 1,
      parseInt(match[3], 10),
    );
    const todayUtc = Date.UTC(
      now.getUTCFullYear(),
      now.getUTCMonth(),
      now.getUTCDate(),
    );
    const diffDays = Math.round((todayUtc - targetUtc) / (1000 * 60 * 60 * 24));
    if (diffDays <= 0) return "Today";
    if (diffDays === 1) return "Yesterday";
    if (diffDays < 14) return `${diffDays}d ago`;
    if (diffDays < 60) return `${Math.floor(diffDays / 7)}w ago`;
    return new Date(targetUtc).toLocaleDateString("en-US", {
      month: "short",
      day: "numeric",
      ...(parseInt(match[1], 10) !== now.getUTCFullYear()
        ? { year: "numeric" }
        : {}),
      timeZone: "UTC",
    });
  }

  const date = new Date(lastActive);
  if (Number.isNaN(date.getTime())) {
    return null;
  }
  const diffMs = now.getTime() - date.getTime();
  if (diffMs < 0) {
    return "Just now";
  }

  const diffMins = Math.floor(diffMs / (1000 * 60));
  if (diffMins < 5) return "Just now";
  if (diffMins < 60) return `${diffMins}m ago`;

  const diffHours = Math.floor(diffMins / 60);
  if (diffHours < 24) return `${diffHours}h ago`;

  const diffDays = Math.floor(diffHours / 24);
  if (diffDays === 1) return "Yesterday";
  if (diffDays < 14) return `${diffDays}d ago`;
  if (diffDays < 60) return `${Math.floor(diffDays / 7)}w ago`;

  return date.toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    ...(date.getUTCFullYear() !== now.getUTCFullYear()
      ? { year: "numeric" }
      : {}),
    timeZone: "UTC",
  });
};

/**
 * Resolve hex color override safely.
 *
 * @param {string | undefined} hex Hex color without leading `#`.
 * @param {string} fallback Fallback hex color with leading `#`.
 * @returns {string}
 */
const resolveHexColor = (hex, fallback) => {
  if (hex && isValidHexColor(hex)) {
    return `#${hex}`;
  }
  return fallback;
};

/**
 * @typedef {import('../fetchers/types').AwayStatusData} AwayStatusData
 * @typedef {import('./types').AwayCardOptions} AwayCardOptions
 */

/**
 * Resolve final status state, labels, colors, messages, and metadata from GitHub data and options.
 *
 * @param {AwayStatusData} awayData Fetched GitHub status & activity data.
 * @param {Partial<AwayCardOptions>} options Card options.
 * @returns {{
 *   state: "available" | "away" | "busy",
 *   statusLabel: string,
 *   statusColor: string,
 *   statusEmoji: string,
 *   statusMessage: string,
 *   returnText: string | null,
 *   localTime: string | null,
 *   scheduleText: string | null,
 *   isWithinSchedule: boolean | null,
 *   lastActiveText: string | null,
 *   now: Date,
 * }}
 */
const resolveAwayState = (awayData, options = {}) => {
  const {
    status: manualStatus,
    busy_as_away = true,
    away_label = DEFAULT_LABELS.away,
    available_label = DEFAULT_LABELS.available,
    busy_label = DEFAULT_LABELS.busy,
    message: customMessage,
    away_message = DEFAULT_MESSAGES.away,
    available_message = DEFAULT_MESSAGES.available,
    busy_message = DEFAULT_MESSAGES.busy,
    away_keywords = [],
    available_color,
    away_color,
    busy_color,
    status_color,
    timezone,
    time_format = "12h",
    working_hours,
    active_days,
    auto_schedule = false,
    return_date,
    return_format = "both",
    show_emoji = true,
    now: nowOverride,
  } = options;

  const now = nowOverride ? new Date(nowOverride) : new Date();

  const rawStatus = awayData?.status || null;
  const isStatusExpired =
    rawStatus?.expiresAt &&
    !Number.isNaN(new Date(rawStatus.expiresAt).getTime()) &&
    new Date(rawStatus.expiresAt).getTime() <= now.getTime();
  const activeGitHubStatus = isStatusExpired ? null : rawStatus;

  const scheduleEval = evaluateSchedule({
    timezone,
    working_hours,
    active_days,
    time_format: time_format === "24h" ? "24h" : "12h",
    now,
  });

  // Determine status state
  /** @type {"available" | "away" | "busy"} */
  let state = "available";
  const normalizedManual =
    typeof manualStatus === "string" ? manualStatus.toLowerCase().trim() : "";

  if (
    normalizedManual === "available" ||
    normalizedManual === "away" ||
    normalizedManual === "busy"
  ) {
    state = normalizedManual;
  } else if (activeGitHubStatus?.indicatesLimitedAvailability) {
    state = busy_as_away ? "away" : "busy";
  } else if (
    activeGitHubStatus?.message &&
    Array.isArray(away_keywords) &&
    away_keywords.length > 0
  ) {
    const lowerMsg = activeGitHubStatus.message.toLowerCase();
    const matched = away_keywords.some((kw) => {
      const cleaned = String(kw || "").trim().toLowerCase();
      return cleaned && lowerMsg.includes(cleaned);
    });
    if (matched) {
      state = "away";
    }
  }

  if (
    !normalizedManual &&
    state === "available" &&
    auto_schedule &&
    scheduleEval.isWithinSchedule === false
  ) {
    state = "away";
  }

  const labelMap = {
    available: awayData ? available_label : DEFAULT_LABELS.available,
    away: away_label,
    busy: busy_label,
  };
  const statusLabel = labelMap[state] || DEFAULT_LABELS[state];

  const colorMap = {
    available: resolveHexColor(
      status_color || available_color,
      DEFAULT_STATUS_COLORS.available,
    ),
    away: resolveHexColor(
      status_color || away_color,
      DEFAULT_STATUS_COLORS.away,
    ),
    busy: resolveHexColor(
      status_color || busy_color,
      DEFAULT_STATUS_COLORS.busy,
    ),
  };
  const statusColor = colorMap[state];

  const statusEmoji = show_emoji
    ? resolveEmoji(activeGitHubStatus?.emoji)
    : "";

  const fallbackMessageMap = {
    available: available_message,
    away: away_message,
    busy: busy_message,
  };
  const statusMessage =
    customMessage !== undefined && customMessage !== ""
      ? customMessage
      : activeGitHubStatus?.message || fallbackMessageMap[state];

  const effectiveReturnInput =
    return_date ||
    (state !== "available" ? activeGitHubStatus?.expiresAt : null);
  const returnText = formatReturnInfo(effectiveReturnInput, {
    now,
    format:
      return_format === "date" || return_format === "countdown"
        ? return_format
        : "both",
    timezone,
  });

  const lastActiveText = formatLastActive(
    awayData?.lastActive,
    awayData?.lastActivePrecision,
    now,
  );

  return {
    state,
    statusLabel,
    statusColor,
    statusEmoji,
    statusMessage,
    returnText,
    localTime: scheduleEval.localTime,
    scheduleText: scheduleEval.scheduleText,
    isWithinSchedule: scheduleEval.isWithinSchedule,
    lastActiveText,
    now,
  };
};

/**
 * Build CSS styles for the Away Status card.
 *
 * @param {object} params Style options.
 * @param {string} params.textColor Main text color.
 * @param {string} params.iconColor Icon color.
 * @param {string} params.statusColor Active status accent color.
 * @param {boolean} params.show_icons Whether icons are shown.
 * @returns {string}
 */
const getStyles = ({ textColor, iconColor, statusColor, show_icons }) => {
  return `
    .status-pill-text {
      font: 700 13px 'Segoe UI', Ubuntu, "Helvetica Neue", Sans-Serif;
      fill: ${statusColor};
    }
    .message {
      font: 400 13.5px 'Segoe UI', Ubuntu, "Helvetica Neue", Sans-Serif;
      fill: ${textColor};
      opacity: 0.92;
    }
    .detail-label {
      font: 600 12.5px 'Segoe UI', Ubuntu, "Helvetica Neue", Sans-Serif;
      fill: ${textColor};
      opacity: 0.72;
    }
    .detail-value {
      font: 600 12.5px 'Segoe UI', Ubuntu, "Helvetica Neue", Sans-Serif;
      fill: ${textColor};
    }
    .compact-meta {
      font: 400 12px 'Segoe UI', Ubuntu, "Helvetica Neue", Sans-Serif;
      fill: ${textColor};
      opacity: 0.78;
    }
    .badge-emoji {
      font: 400 28px 'Segoe UI Emoji', 'Apple Color Emoji', 'Noto Color Emoji', Sans-Serif;
    }
    .stagger {
      opacity: 0;
      animation: fadeInAnimation 0.35s ease-in-out forwards;
    }
    .icon {
      fill: ${iconColor};
      display: ${show_icons ? "block" : "none"};
    }
    .status-dot {
      fill: ${statusColor};
    }
    .status-pulse {
      fill: ${statusColor};
      opacity: 0.35;
      transform-box: fill-box;
      transform-origin: center;
      animation: pulseRing 2.2s ease-out infinite;
    }
    .status-ring-rim {
      stroke: ${statusColor};
      fill: none;
      stroke-width: 5;
      opacity: 0.2;
    }
    .status-ring {
      stroke: ${statusColor};
      fill: none;
      stroke-width: 5;
      stroke-linecap: round;
      stroke-dasharray: 226.2;
      stroke-dashoffset: 0;
      opacity: 0.88;
      transform-box: fill-box;
      transform-origin: center;
      transform: rotate(-90deg);
      animation: statusRingDraw 0.9s ease-out forwards;
    }
    .status-emblem-icon {
      fill: ${statusColor};
      animation: fadeInAnimation 0.5s ease-in-out forwards;
    }
    @keyframes pulseRing {
      0% { transform: scale(1); opacity: 0.55; }
      70% { transform: scale(2.1); opacity: 0; }
      100% { transform: scale(2.1); opacity: 0; }
    }
    @keyframes statusRingDraw {
      from { stroke-dashoffset: 226.2; }
      to { stroke-dashoffset: 0; }
    }
  `;
};

/**
 * Create a single detail row SVG node.
 *
 * @param {object} params Row parameters.
 * @param {string} params.icon SVG path content.
 * @param {string} params.label Row label.
 * @param {string} params.value Row value.
 * @param {string} params.id Test id.
 * @param {number} params.index Animation stagger index.
 * @param {boolean} params.showIcons Whether to display leading icon.
 * @returns {string}
 */
const createDetailRow = ({ icon, label, value, id, index, showIcons }) => {
  const staggerDelay = (index + 2) * 120;
  const labelX = showIcons ? 24 : 0;
  const iconSvg = showIcons
    ? `
      <svg data-testid="detail-icon-${id}" class="icon" x="0" y="0" viewBox="0 0 16 16" version="1.1" width="14" height="14">
        ${icon}
      </svg>
    `
    : "";

  return `
    <g class="stagger" style="animation-delay: ${staggerDelay}ms" transform="translate(25, 0)" data-testid="detail-${id}">
      ${iconSvg}
      <text x="${labelX}" y="11.5">
        <tspan class="detail-label">${encodeHTML(label)}: </tspan>
        <tspan class="detail-value" data-testid="${id}">${encodeHTML(value)}</tspan>
      </text>
    </g>
  `;
};

/**
 * Renders the Away Status SVG card.
 *
 * @param {AwayStatusData} awayData User status & activity data.
 * @param {Partial<AwayCardOptions>} options Card customization options.
 * @returns {string} Rendered SVG string.
 */
const renderAwayCard = (awayData, options = {}) => {
  const {
    hide = [],
    show = [],
    hide_title = false,
    hide_border = false,
    hide_badge = false,
    show_icons = true,
    show_emoji = true,
    card_width,
    custom_title,
    title_color,
    text_color,
    icon_color,
    bg_color,
    border_color,
    ring_color,
    theme = "default",
    border_radius,
    disable_animations = false,
    layout = "default",
  } = options;

  const { titleColor, iconColor, textColor, bgColor, borderColor } =
    getCardColors({
      title_color,
      text_color,
      icon_color,
      bg_color,
      border_color,
      ring_color,
      theme,
    });

  const resolved = resolveAwayState(awayData, options);
  const displayName = awayData?.name || awayData?.login || "";
  const apostrophe = /s$/i.test(displayName.trim()) ? "" : "s";
  const defaultTitle = displayName
    ? `${displayName}'${apostrophe} Status`
    : "Availability Status";

  const hideSet = new Set(hide.map((h) => String(h).toLowerCase().trim()));
  const showSet = new Set(show.map((s) => String(s).toLowerCase().trim()));

  const showMessage = !hideSet.has("message") && Boolean(resolved.statusMessage);
  const showReturn =
    !hideSet.has("return_date") &&
    !hideSet.has("return") &&
    Boolean(resolved.returnText);
  const showTime =
    !hideSet.has("time") &&
    Boolean(resolved.localTime) &&
    (Boolean(options.timezone) || showSet.has("time"));
  const showSchedule =
    !hideSet.has("schedule") &&
    Boolean(resolved.scheduleText) &&
    (Boolean(options.working_hours || options.active_days) ||
      showSet.has("schedule"));
  const showLastActive =
    !hideSet.has("last_active") && Boolean(resolved.lastActiveText);

  const isCompact = String(layout).toLowerCase() === "compact";
  const cssStyles = getStyles({
    textColor,
    iconColor,
    statusColor: resolved.statusColor,
    show_icons,
  });

  // Status pill dimensions
  const pillLabelText = resolved.statusLabel;
  const pillTextWidth = measureText(pillLabelText, 13);
  const pillWidth = Math.ceil(Math.max(66, pillTextWidth + 38));
  const pillHeight = 24;

  const statusPill = `
    <g data-testid="status-pill">
      <rect
        x="0"
        y="0"
        rx="12"
        width="${pillWidth}"
        height="${pillHeight}"
        fill="${resolved.statusColor}"
        fill-opacity="0.14"
        stroke="${resolved.statusColor}"
        stroke-opacity="0.45"
        stroke-width="1"
      />
      <circle class="status-pulse" cx="14" cy="12" r="4.5" />
      <circle class="status-dot" cx="14" cy="12" r="4.5" />
      <text
        x="26"
        y="16.5"
        class="status-pill-text"
        data-testid="status-label"
      >${encodeHTML(pillLabelText)}</text>
    </g>
  `;

  if (isCompact) {
    const minW = COMPACT_MIN_WIDTH;
    const defaultW = COMPACT_DEFAULT_WIDTH;
    const width = clampValue(
      card_width && !Number.isNaN(Number(card_width))
        ? Number(card_width)
        : defaultW,
      minW,
      800,
    );

    const metaParts = [];
    if (showReturn) metaParts.push(`Back ${resolved.returnText}`);
    if (showTime) metaParts.push(resolved.localTime);
    if (showSchedule) metaParts.push(resolved.scheduleText);
    if (showLastActive) metaParts.push(`Active ${resolved.lastActiveText}`);

    const inlineMaxChars = Math.max(
      18,
      Math.floor((width - 50 - pillWidth - 14) / 7.2),
    );
    const emojiPrefix =
      show_emoji && resolved.statusEmoji ? `${resolved.statusEmoji} ` : "";
    const fullInlineMsg = showMessage
      ? `${emojiPrefix}${resolved.statusMessage}`
      : "";
    const truncatedInlineMsg =
      fullInlineMsg.length > inlineMaxChars
        ? `${fullInlineMsg.slice(0, inlineMaxChars - 1).trimEnd()}…`
        : fullInlineMsg;

    const metaLine = metaParts.join(" · ");
    const hasMeta = metaLine.length > 0;
    const height = 102 + (hasMeta ? 24 : 0);

    const card = new Card({
      customTitle: custom_title,
      defaultTitle,
      width,
      height,
      border_radius,
      colors: {
        titleColor,
        textColor,
        iconColor,
        bgColor,
        borderColor,
      },
    });

    card.setHideBorder(hide_border);
    card.setHideTitle(hide_title);
    card.setCSS(cssStyles);
    if (disable_animations) {
      card.disableAnimations();
    }

    card.setAccessibilityLabel({
      title: `${card.title} - ${encodeHTML(resolved.statusLabel)}`,
      desc: encodeHTML(
        [resolved.statusMessage, ...metaParts].filter(Boolean).join(", "),
      ),
    });

    const body = `
      <g transform="translate(25, 4)">
        ${statusPill}
        ${
          truncatedInlineMsg
            ? `<text x="${pillWidth + 12}" y="16.5" class="message" data-testid="status-message">${encodeHTML(truncatedInlineMsg)}</text>`
            : ""
        }
        ${
          hasMeta
            ? `<text x="0" y="44" class="compact-meta" data-testid="compact-meta">${encodeHTML(metaLine)}</text>`
            : ""
        }
      </g>
    `;

    return card.render(body);
  }

  // Default (full) layout
  const showBadge = !hide_badge;
  const minWidth = showBadge ? MIN_WIDTH : 280;
  const defaultWidth = showBadge ? DEFAULT_WIDTH : NO_BADGE_DEFAULT_WIDTH;
  const width = clampValue(
    card_width && !Number.isNaN(Number(card_width))
      ? Number(card_width)
      : defaultWidth,
    minWidth,
    800,
  );

  // Build configurable detail rows
  const detailRows = [];
  if (showReturn) {
    detailRows.push(
      createDetailRow({
        icon: icons.calendar,
        label: "Return",
        value: resolved.returnText,
        id: "return-date",
        index: detailRows.length,
        showIcons: show_icons,
      }),
    );
  }
  if (showTime) {
    detailRows.push(
      createDetailRow({
        icon: icons.clock,
        label: "Local Time",
        value: resolved.localTime,
        id: "local-time",
        index: detailRows.length,
        showIcons: show_icons,
      }),
    );
  }
  if (showSchedule) {
    const scheduleSuffix =
      resolved.isWithinSchedule === true
        ? ""
        : resolved.isWithinSchedule === false
          ? " (off hours)"
          : "";
    detailRows.push(
      createDetailRow({
        icon: icons.schedule,
        label: "Hours",
        value: `${resolved.scheduleText}${scheduleSuffix}`,
        id: "schedule",
        index: detailRows.length,
        showIcons: show_icons,
      }),
    );
  }
  if (showLastActive) {
    detailRows.push(
      createDetailRow({
        icon: icons.activity,
        label: "Last Active",
        value: resolved.lastActiveText,
        id: "last-active",
        index: detailRows.length,
        showIcons: show_icons,
      }),
    );
  }

  // Wrap message lines to fit left column without colliding with the right badge
  const leftColumnWidth = showBadge ? width - 150 : width - 50;
  const charsPerLine = Math.max(24, Math.floor(leftColumnWidth / 7.2));
  const messageWithEmoji =
    !showBadge && show_emoji && resolved.statusEmoji
      ? `${resolved.statusEmoji} ${resolved.statusMessage}`
      : resolved.statusMessage;
  const messageLines = showMessage
    ? wrapTextMultiline(messageWithEmoji, charsPerLine, 2)
    : [];

  const rowGap = 24;
  let currentY = pillHeight + 14;
  const messageBlockY = currentY;
  if (messageLines.length > 0) {
    currentY += messageLines.length * 18 + 10;
  }
  const detailsY = currentY;
  const detailsHeight = detailRows.length > 0 ? detailRows.length * rowGap : 0;
  const bodyContentHeight = detailsY + detailsHeight;

  const minBodyHeight = showBadge ? 105 : 60;
  const baseBodyHeight = Math.max(bodyContentHeight, minBodyHeight);
  const totalHeight = 55 + baseBodyHeight + 16;

  const card = new Card({
    customTitle: custom_title,
    defaultTitle,
    width,
    height: totalHeight,
    border_radius,
    colors: {
      titleColor,
      textColor,
      iconColor,
      bgColor,
      borderColor,
    },
  });

  card.setHideBorder(hide_border);
  card.setHideTitle(hide_title);
  card.setCSS(cssStyles);
  if (disable_animations) {
    card.disableAnimations();
  }

  const descParts = [
    `Status: ${resolved.statusLabel}`,
    showMessage ? resolved.statusMessage : null,
    showReturn ? `Return: ${resolved.returnText}` : null,
    showTime ? `Local Time: ${resolved.localTime}` : null,
    showSchedule ? `Hours: ${resolved.scheduleText}` : null,
    showLastActive ? `Last Active: ${resolved.lastActiveText}` : null,
  ].filter(Boolean);

  card.setAccessibilityLabel({
    title: `${card.title} - ${encodeHTML(resolved.statusLabel)}`,
    desc: encodeHTML(descParts.join(", ")),
  });

  const badgeX = width - 72;
  const badgeY = Math.max(46, baseBodyHeight / 2 - 4);
  const badgeIconSvg = icons[resolved.state] || icons.available;

  const badgeCenter =
    show_emoji && resolved.statusEmoji
      ? `<text x="0" y="9" text-anchor="middle" class="badge-emoji" data-testid="status-emoji">${encodeHTML(resolved.statusEmoji)}</text>`
      : `<svg x="-14" y="-14" width="28" height="28" viewBox="0 0 16 16" class="status-emblem-icon" data-testid="status-icon">${badgeIconSvg}</svg>`;

  const rightBadge = showBadge
    ? `
      <g data-testid="status-badge" transform="translate(${badgeX}, ${badgeY})">
        <circle class="status-ring-rim" cx="0" cy="0" r="36" />
        <circle class="status-ring" cx="0" cy="0" r="36" />
        ${badgeCenter}
      </g>
    `
    : "";

  const messageNode =
    messageLines.length > 0
      ? `
        <g class="stagger" style="animation-delay: 150ms" transform="translate(25, ${messageBlockY})">
          <text class="message" data-testid="status-message">
            ${messageLines
              .map(
                (line, idx) =>
                  `<tspan x="0" dy="${idx === 0 ? "12" : "18"}">${line}</tspan>`,
              )
              .join("")}
          </text>
        </g>
      `
      : "";

  const detailsNode =
    detailRows.length > 0
      ? `
        <g transform="translate(0, ${detailsY})">
          ${flexLayout({
            items: detailRows,
            gap: rowGap,
            direction: "column",
          }).join("")}
        </g>
      `
      : "";

  return card.render(`
    ${rightBadge}
    <g transform="translate(25, 0)">
      ${statusPill}
    </g>
    ${messageNode}
    ${detailsNode}
  `);
};

export {
  renderAwayCard,
  resolveAwayState,
  resolveEmoji,
  evaluateSchedule,
  parseWorkingHours,
  parseActiveDays,
  formatReturnInfo,
  formatLastActive,
};
export default renderAwayCard;
