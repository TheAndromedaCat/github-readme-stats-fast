type ThemeNames = keyof typeof import("../../themes/index.js");
type RankIcon = "default" | "github" | "percentile";

export type CommonOptions = {
  title_color: string;
  icon_color: string;
  text_color: string;
  bg_color: string;
  theme: ThemeNames;
  border_radius: number;
  border_color: string;
  locale: string;
  hide_border: boolean;
};

export type StatCardOptions = CommonOptions & {
  hide: string[];
  show_icons: boolean;
  hide_title: boolean;
  card_width: number;
  hide_rank: boolean;
  include_all_commits: boolean;
  line_height: number | string;
  custom_title: string;
  disable_animations: boolean;
  number_format: string;
  ring_color: string;
  text_bold: boolean;
  rank_icon: RankIcon;
  show: string[];
};

export type RepoCardOptions = CommonOptions & {
  show_owner: boolean;
  description_lines_count: number;
};

export type TopLangOptions = CommonOptions & {
  hide_title: boolean;
  card_width: number;
  hide: string[];
  layout: "compact" | "normal" | "donut" | "donut-vertical" | "pie";
  custom_title: string;
  langs_count: number;
  disable_animations: boolean;
  hide_progress: boolean;
};

export type WakaTimeOptions = CommonOptions & {
  hide_title: boolean;
  hide: string[];
  line_height: string;
  hide_progress: boolean;
  custom_title: string;
  layout: "compact" | "normal";
  langs_count: number;
  display_format: "time" | "percent";
  disable_animations: boolean;
};

export type GistCardOptions = CommonOptions & {
  show_owner: boolean;
};

export type AwayCardOptions = CommonOptions & {
  hide: string[];
  show: string[];
  hide_title: boolean;
  hide_badge: boolean;
  show_icons: boolean;
  show_emoji: boolean;
  card_width: number;
  custom_title: string;
  disable_animations: boolean;
  ring_color: string;
  layout: "default" | "compact";
  status: "available" | "away" | "busy";
  busy_as_away: boolean;
  away_label: string;
  available_label: string;
  busy_label: string;
  message: string;
  away_message: string;
  available_message: string;
  busy_message: string;
  away_keywords: string[];
  available_color: string;
  away_color: string;
  busy_color: string;
  status_color: string;
  timezone: string;
  time_format: "12h" | "24h";
  working_hours: string;
  active_days: string;
  auto_schedule: boolean;
  return_date: string;
  return_format: "both" | "date" | "countdown";
  now: Date | string | number;
};
