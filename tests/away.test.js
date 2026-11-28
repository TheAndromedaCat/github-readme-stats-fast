import assert from "node:assert/strict";
import { describe, it } from "node:test";
import awayHandler from "../api/away.js";
import {
  evaluateSchedule,
  formatLastActive,
  formatReturnInfo,
  parseActiveDays,
  parseWorkingHours,
  renderAwayCard,
  resolveAwayState,
  resolveEmoji,
} from "../src/cards/away.js";
import { extractLastActive, fetchAwayStatus } from "../src/fetchers/away.js";

const FIXED_NOW = new Date("2026-11-27T18:00:00Z"); // Friday, Nov 27, 2026 18:00 UTC

describe("Away Status helpers", () => {
  it("resolves GitHub emoji shortcodes and Unicode emojis", () => {
    assert.equal(resolveEmoji(":palm_tree:"), "🌴");
    assert.equal(resolveEmoji(":airplane:"), "✈️");
    assert.equal(resolveEmoji("🚀"), "🚀");
    assert.equal(resolveEmoji(":nonexistent_custom_emoji:"), "");
    assert.equal(resolveEmoji(null), "");
  });

  it("parses working hours including overnight ranges", () => {
    assert.deepEqual(parseWorkingHours("09:00-17:00"), {
      startMinutes: 540,
      endMinutes: 1020,
      formatted: "09:00-17:00",
    });
    assert.deepEqual(parseWorkingHours("9-17:30"), {
      startMinutes: 540,
      endMinutes: 1050,
      formatted: "09:00-17:30",
    });
    assert.deepEqual(parseWorkingHours("22:00-06:00"), {
      startMinutes: 1320,
      endMinutes: 360,
      formatted: "22:00-06:00",
    });
    assert.equal(parseWorkingHours("25:00-17:00"), null);
    assert.equal(parseWorkingHours("invalid"), null);
  });

  it("parses active days ranges and lists", () => {
    const monFri = parseActiveDays("Mon-Fri");
    assert.deepEqual([...monFri.days], [1, 2, 3, 4, 5]);
    assert.equal(monFri.formatted, "Mon-Fri");

    const custom = parseActiveDays("Mon,Wed,Fri");
    assert.deepEqual([...custom.days], [1, 3, 5]);
    assert.equal(custom.formatted, "Mon, Wed, Fri");

    const wrap = parseActiveDays("Fri-Mon");
    assert.deepEqual([...wrap.days], [5, 6, 0, 1]);

    const weekdays = parseActiveDays("weekdays");
    assert.deepEqual([...weekdays.days], [1, 2, 3, 4, 5]);
  });

  it("evaluates timezone and schedule accurately (IANA & UTC offsets)", () => {
    // Friday 18:00 UTC = Friday 10:00 AM PST (America/Los_Angeles)
    const inHours = evaluateSchedule({
      timezone: "America/Los_Angeles",
      working_hours: "09:00-17:00",
      active_days: "Mon-Fri",
      time_format: "12h",
      now: FIXED_NOW,
    });
    assert.equal(inHours.isWithinSchedule, true);
    assert.match(inHours.localTime, /10:00\s*AM/);
    assert.equal(inHours.scheduleText, "Mon-Fri · 09:00-17:00");

    // Friday 18:00 UTC = Saturday 03:00 AM JST (Asia/Tokyo) -> outside Mon-Fri 09-17
    const outHours = evaluateSchedule({
      timezone: "Asia/Tokyo",
      working_hours: "09:00-17:00",
      active_days: "Mon-Fri",
      time_format: "24h",
      now: FIXED_NOW,
    });
    assert.equal(outHours.isWithinSchedule, false);
    assert.match(outHours.localTime, /03:00/);

    // Fixed UTC offset
    const offsetEval = evaluateSchedule({
      timezone: "UTC+5:30",
      working_hours: "22:00-06:00",
      active_days: "Mon-Fri",
      time_format: "24h",
      now: FIXED_NOW, // 23:30 UTC+5:30 on Friday
    });
    assert.equal(offsetEval.isWithinSchedule, true);
    assert.equal(offsetEval.localTime, "23:30 UTC+5:30");
  });

  it("formats return dates and countdowns", () => {
    assert.equal(
      formatReturnInfo("2026-12-05", { now: FIXED_NOW, format: "both" }),
      "Dec 5 (in 8d)",
    );
    assert.equal(
      formatReturnInfo("2026-12-05", { now: FIXED_NOW, format: "date" }),
      "Dec 5",
    );
    assert.equal(
      formatReturnInfo("2026-12-05", { now: FIXED_NOW, format: "countdown" }),
      "In 8 days",
    );
    assert.equal(
      formatReturnInfo("2026-11-28", { now: FIXED_NOW, format: "countdown" }),
      "Tomorrow",
    );
    assert.equal(
      formatReturnInfo("2026-11-27T21:30:00Z", {
        now: FIXED_NOW,
        format: "countdown",
      }),
      "In 3h 30m",
    );
    // Past date returns null
    assert.equal(
      formatReturnInfo("2026-11-20", { now: FIXED_NOW, format: "both" }),
      null,
    );
  });

  it("formats last active timestamps and date-only values", () => {
    assert.equal(
      formatLastActive("2026-11-27T17:58:00Z", "timestamp", FIXED_NOW),
      "Just now",
    );
    assert.equal(
      formatLastActive("2026-11-27T17:30:00Z", "timestamp", FIXED_NOW),
      "30m ago",
    );
    assert.equal(
      formatLastActive("2026-11-27T15:00:00Z", "timestamp", FIXED_NOW),
      "3h ago",
    );
    assert.equal(
      formatLastActive("2026-11-26T12:00:00Z", "timestamp", FIXED_NOW),
      "Yesterday",
    );
    assert.equal(
      formatLastActive("2026-11-24", "date", FIXED_NOW),
      "3d ago",
    );
    assert.equal(
      formatLastActive("2026-11-27", "date", FIXED_NOW),
      "Today",
    );
  });
});

describe("resolveAwayState", () => {
  const baseUser = {
    name: "Andromeda Cat",
    login: "TheAndromedaCat",
    status: {
      emoji: ":palm_tree:",
      message: "On vacation in Kyoto",
      indicatesLimitedAvailability: true,
      expiresAt: "2026-12-05T00:00:00Z",
      updatedAt: "2026-11-26T10:00:00Z",
    },
    lastActive: "2026-11-27T16:00:00Z",
    lastActivePrecision: "timestamp",
  };

  it("detects away state from GitHub indicatesLimitedAvailability flag", () => {
    const res = resolveAwayState(baseUser, { now: FIXED_NOW });
    assert.equal(res.state, "away");
    assert.equal(res.statusLabel, "Away");
    assert.equal(res.statusEmoji, "🌴");
    assert.equal(res.statusMessage, "On vacation in Kyoto");
    assert.equal(res.returnText, "Dec 5 (in 8d)");
    assert.equal(res.lastActiveText, "2h ago");
  });

  it("maps indicatesLimitedAvailability to busy when busy_as_away=false", () => {
    const res = resolveAwayState(baseUser, {
      busy_as_away: false,
      now: FIXED_NOW,
    });
    assert.equal(res.state, "busy");
    assert.equal(res.statusLabel, "Busy");
  });

  it("treats expired GitHub status as available", () => {
    const expiredUser = {
      ...baseUser,
      status: {
        ...baseUser.status,
        expiresAt: "2026-11-20T00:00:00Z",
      },
    };
    const res = resolveAwayState(expiredUser, { now: FIXED_NOW });
    assert.equal(res.state, "available");
    assert.equal(res.returnText, null);
    assert.equal(res.statusEmoji, "");
  });

  it("supports away_keywords detection on non-busy GitHub status", () => {
    const keywordUser = {
      ...baseUser,
      status: {
        emoji: ":airplane:",
        message: "OOO traveling this week",
        indicatesLimitedAvailability: false,
        expiresAt: null,
        updatedAt: null,
      },
    };
    const res = resolveAwayState(keywordUser, {
      away_keywords: ["vacation", "ooo", "afk"],
      now: FIXED_NOW,
    });
    assert.equal(res.state, "away");
  });

  it("supports auto_schedule when outside working hours", () => {
    const availableUser = {
      ...baseUser,
      status: null,
    };
    const res = resolveAwayState(availableUser, {
      timezone: "Asia/Tokyo",
      working_hours: "09:00-17:00",
      active_days: "Mon-Fri",
      auto_schedule: true,
      now: FIXED_NOW,
    });
    assert.equal(res.state, "away");
  });

  it("allows manual status and message overrides", () => {
    const res = resolveAwayState(baseUser, {
      status: "available",
      available_label: "Online",
      message: "Back early!",
      available_color: "00ff88",
      now: FIXED_NOW,
    });
    assert.equal(res.state, "available");
    assert.equal(res.statusLabel, "Online");
    assert.equal(res.statusMessage, "Back early!");
    assert.equal(res.statusColor, "#00ff88");
  });
});

describe("renderAwayCard SVG output", () => {
  const sampleData = {
    name: "Andromeda",
    login: "TheAndromedaCat",
    status: {
      emoji: ":palm_tree:",
      message: "Away recharging batteries",
      indicatesLimitedAvailability: true,
      expiresAt: "2026-12-05T18:00:00Z",
      updatedAt: "2026-11-27T10:00:00Z",
    },
    lastActive: "2026-11-27T15:00:00Z",
    lastActivePrecision: "timestamp",
  };

  it("renders default layout with all configurable details", () => {
    const svg = renderAwayCard(sampleData, {
      theme: "radical",
      timezone: "America/Los_Angeles",
      working_hours: "09:00-17:00",
      active_days: "Mon-Fri",
      now: FIXED_NOW,
    });
    assert.match(svg, /<svg[\s\S]*<\/svg>/);
    assert.match(svg, /Andromeda's Status/);
    assert.match(svg, /data-testid="status-label"[^>]*>Away</);
    assert.match(svg, /Away recharging batteries/);
    assert.match(svg, /data-testid="return-date"[^>]*>Dec 5 \(in 8d\)</);
    assert.match(svg, /data-testid="local-time"/);
    assert.match(svg, /data-testid="schedule"[^>]*>Mon-Fri/);
    assert.match(svg, /data-testid="last-active"[^>]*>3h ago</);
    assert.match(svg, /data-testid="status-badge"/);
    assert.match(svg, /🌴/);
  });

  it("renders compact layout cleanly", () => {
    const svg = renderAwayCard(sampleData, {
      layout: "compact",
      theme: "tokyonight",
      timezone: "UTC",
      now: FIXED_NOW,
    });
    assert.match(svg, /data-testid="status-pill"/);
    assert.match(svg, /data-testid="compact-meta"/);
    assert.doesNotMatch(svg, /data-testid="status-badge"/);
  });

  it("respects hide, hide_badge, hide_title, hide_border, and disable_animations", () => {
    const svg = renderAwayCard(sampleData, {
      hide: ["message", "return_date", "last_active"],
      hide_badge: true,
      hide_title: true,
      hide_border: true,
      disable_animations: true,
      now: FIXED_NOW,
    });
    assert.doesNotMatch(svg, /data-testid="status-message"/);
    assert.doesNotMatch(svg, /data-testid="return-date"/);
    assert.doesNotMatch(svg, /data-testid="last-active"/);
    assert.doesNotMatch(svg, /data-testid="status-badge"/);
    assert.doesNotMatch(svg, /data-testid="card-title"/);
    assert.match(svg, /stroke-opacity="0"/);
    assert.match(svg, /animation-duration: 0s !important/);
  });

  it("escapes HTML special characters in user strings to prevent injection", () => {
    const svg = renderAwayCard(
      {
        ...sampleData,
        name: "Alice <script>",
        status: {
          emoji: null,
          message: "Back <soon> & ready",
          indicatesLimitedAvailability: false,
          expiresAt: null,
          updatedAt: null,
        },
      },
      { now: FIXED_NOW },
    );
    assert.doesNotMatch(svg, /<script>/);
    assert.match(svg, /&#60;script&#62;/);
    assert.match(svg, /&#60;soon&#62;/);
    assert.doesNotMatch(svg, /&(?!(?:#\d+|#x[0-9a-fA-F]+|[a-zA-Z]+);)/);
  });
});

describe("fetchAwayStatus & extractLastActive", () => {
  it("extracts most recent activity between pushedAt and contribution calendar", () => {
    const res1 = extractLastActive({
      repositories: { nodes: [{ pushedAt: "2026-11-27T14:00:00Z" }] },
      contributionsCollection: {
        contributionCalendar: {
          weeks: [
            {
              contributionDays: [
                { date: "2026-11-26", contributionCount: 2 },
                { date: "2026-11-27", contributionCount: 4 },
              ],
            },
          ],
        },
      },
    });
    assert.equal(res1.lastActive, "2026-11-27T14:00:00Z");
    assert.equal(res1.lastActivePrecision, "timestamp");

    const res2 = extractLastActive({
      repositories: { nodes: [{ pushedAt: "2026-11-20T14:00:00Z" }] },
      contributionsCollection: {
        contributionCalendar: {
          weeks: [
            {
              contributionDays: [{ date: "2026-11-26", contributionCount: 1 }],
            },
          ],
        },
      },
    });
    assert.equal(res2.lastActive, "2026-11-26");
    assert.equal(res2.lastActivePrecision, "date");
  });

  it("fetches and normalizes user status via mocked GraphQL fetcher", async () => {
    process.env.NODE_ENV = "test";
    const mockFetcher = async () => ({
      data: {
        data: {
          user: {
            name: "Octo Cat",
            login: "octocat",
            status: {
              emoji: ":house:",
              message: "WFH",
              indicatesLimitedAvailability: false,
              expiresAt: null,
              updatedAt: "2026-11-27T09:00:00Z",
            },
            contributionsCollection: {
              contributionCalendar: {
                weeks: [
                  {
                    contributionDays: [
                      { date: "2026-11-27", contributionCount: 3 },
                    ],
                  },
                ],
              },
            },
            repositories: {
              nodes: [{ pushedAt: "2026-11-27T12:00:00Z" }],
            },
          },
        },
      },
    });

    const data = await fetchAwayStatus("octocat", mockFetcher);
    assert.equal(data.name, "Octo Cat");
    assert.equal(data.login, "octocat");
    assert.equal(data.status.emoji, ":house:");
    assert.equal(data.status.indicatesLimitedAvailability, false);
    assert.equal(data.lastActive, "2026-11-27T12:00:00Z");
  });

  it("throws MissingParamError when username is omitted", async () => {
    await assert.rejects(() => fetchAwayStatus(""), /Missing params "username"/);
  });
});

describe("/api/away endpoint handler", () => {
  const createMockRes = () => {
    const headers = {};
    let body = "";
    return {
      headers,
      get body() {
        return body;
      },
      setHeader(k, v) {
        headers[k] = v;
      },
      send(payload) {
        body = payload;
        return payload;
      },
    };
  };

  it("renders SVG in static override mode when status is passed without username", async () => {
    const res = createMockRes();
    await awayHandler(
      {
        query: {
          status: "away",
          custom_title: "My Availability",
          message: "Out hiking!",
          theme: "dracula",
          cache_seconds: "120",
        },
      },
      res,
    );
    assert.equal(res.headers["Content-Type"], "image/svg+xml");
    assert.match(res.headers["Cache-Control"], /max-age=120/);
    assert.match(res.body, /My Availability/);
    assert.match(res.body, /Out hiking!/);
    assert.match(res.body, /Away/);
  });

  it("returns an error SVG when neither username nor status is provided", async () => {
    const res = createMockRes();
    await awayHandler({ query: {} }, res);
    assert.equal(res.headers["Content-Type"], "image/svg+xml");
    assert.match(res.body, /Something went wrong!/);
    assert.match(res.body, /Missing params/);
  });
});
