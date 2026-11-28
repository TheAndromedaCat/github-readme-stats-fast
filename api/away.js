import { renderAwayCard } from "../src/cards/away.js";
import { blacklist } from "../src/common/blacklist.js";
import { microCache } from "../src/common/microCache.js";
import { normalizeParams } from "../src/common/normalizeparam.js";
import { svgCacheGetOrSet } from "../src/common/svgCache.js";
import {
  clampValue,
  CONSTANTS,
  parseArray,
  parseBoolean,
  renderError,
} from "../src/common/utils.js";
import { fetchAwayStatus } from "../src/fetchers/away.js";

const AWAY_DEFAULT_CACHE_SECONDS = CONSTANTS.FIVE_MINUTES;

export default async (req, res) => {
  const {
    username,
    hide,
    show,
    hide_title,
    hide_border,
    hide_badge,
    show_icons,
    show_emoji,
    card_width,
    custom_title,
    title_color,
    text_color,
    icon_color,
    bg_color,
    border_color,
    ring_color,
    theme,
    border_radius,
    disable_animations,
    layout,
    status,
    busy_as_away,
    away_label,
    available_label,
    busy_label,
    message,
    away_message,
    available_message,
    busy_message,
    away_keywords,
    available_color,
    away_color,
    busy_color,
    status_color,
    timezone,
    time_format,
    working_hours,
    active_days,
    auto_schedule,
    return_date,
    return_format,
    cache_seconds,
  } = req.query;

  res.setHeader("Content-Type", "image/svg+xml");

  if (username && blacklist.includes(username)) {
    return res.send(
      renderError("Something went wrong", "This username is blacklisted", {
        title_color,
        text_color,
        bg_color,
        border_color,
        theme,
      }),
    );
  }

  try {
    let awayData;
    const hasManualStatus =
      typeof status === "string" &&
      ["available", "away", "busy"].includes(status.toLowerCase().trim());

    if (username) {
      awayData = await microCache(`away:${username}`, () =>
        fetchAwayStatus(username),
      );
    } else if (hasManualStatus) {
      // Allow static preview/override mode without GitHub lookup when status is explicitly provided
      awayData = {
        name: "",
        login: "",
        status: null,
        lastActive: null,
        lastActivePrecision: null,
      };
    } else {
      // Trigger standard MissingParamError via fetchAwayStatus
      awayData = await fetchAwayStatus(username);
    }

    let cacheSeconds = clampValue(
      parseInt(cache_seconds || AWAY_DEFAULT_CACHE_SECONDS, 10),
      CONSTANTS.ONE_MINUTE,
      CONSTANTS.ONE_DAY,
    );
    cacheSeconds = process.env.CACHE_SECONDS
      ? parseInt(process.env.CACHE_SECONDS, 10) || cacheSeconds
      : cacheSeconds;

    res.setHeader(
      "Cache-Control",
      `max-age=${cacheSeconds}, s-maxage=${cacheSeconds}, stale-while-revalidate=${CONSTANTS.FIVE_MINUTES}`,
    );

    const normalizedParams = normalizeParams({
      hide,
      show,
      hide_title,
      hide_border,
      hide_badge,
      show_icons,
      show_emoji,
      card_width,
      custom_title,
      title_color,
      text_color,
      icon_color,
      bg_color,
      border_color,
      ring_color,
      theme,
      border_radius,
      disable_animations,
      layout,
      status,
      busy_as_away,
      away_label,
      available_label,
      busy_label,
      message,
      away_message,
      available_message,
      busy_message,
      away_keywords,
      available_color,
      away_color,
      busy_color,
      status_color,
      timezone,
      time_format,
      working_hours,
      active_days,
      auto_schedule,
      return_date,
      return_format,
    });

    // Bucket SVG cache by current minute when time-sensitive features are enabled
    const isTimeSensitive = Boolean(
      timezone || working_hours || active_days || return_date || awayData?.status?.expiresAt,
    );
    const timeBucket = isTimeSensitive
      ? `:${Math.floor(Date.now() / 60000)}`
      : "";
    const svgKey = `away-svg:${username || "static"}${timeBucket}:${JSON.stringify(normalizedParams)}`;

    const parsedShowIcons = parseBoolean(show_icons);
    const parsedShowEmoji = parseBoolean(show_emoji);
    const parsedBusyAsAway = parseBoolean(busy_as_away);

    const svg = await svgCacheGetOrSet(svgKey, () =>
      renderAwayCard(awayData, {
        hide: parseArray(hide),
        show: parseArray(show),
        hide_title: parseBoolean(hide_title),
        hide_border: parseBoolean(hide_border),
        hide_badge: parseBoolean(hide_badge),
        show_icons: parsedShowIcons === undefined ? true : parsedShowIcons,
        show_emoji: parsedShowEmoji === undefined ? true : parsedShowEmoji,
        card_width: card_width ? parseInt(card_width, 10) : undefined,
        custom_title,
        title_color,
        text_color,
        icon_color,
        bg_color,
        border_color,
        ring_color,
        theme,
        border_radius,
        disable_animations: parseBoolean(disable_animations),
        layout,
        status,
        busy_as_away: parsedBusyAsAway === undefined ? true : parsedBusyAsAway,
        away_label,
        available_label,
        busy_label,
        message,
        away_message,
        available_message,
        busy_message,
        away_keywords: parseArray(away_keywords),
        available_color,
        away_color,
        busy_color,
        status_color,
        timezone,
        time_format,
        working_hours,
        active_days,
        auto_schedule: parseBoolean(auto_schedule),
        return_date,
        return_format,
      }),
    );

    return res.send(svg);
  } catch (err) {
    res.setHeader(
      "Cache-Control",
      `max-age=${CONSTANTS.ERROR_CACHE_SECONDS / 2}, s-maxage=${
        CONSTANTS.ERROR_CACHE_SECONDS
      }, stale-while-revalidate=${CONSTANTS.ONE_DAY}`,
    );
    return res.send(
      renderError(err.message, err.secondaryMessage, {
        title_color,
        text_color,
        bg_color,
        border_color,
        theme,
      }),
    );
  }
};
