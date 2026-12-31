export type Group = {
  standings_id: string;
  calendar_tags?: string;
  team_tags: Record<string, string>;
  team_ids: Record<string, string>;
};
export type Season = {
  name: string;
  subseason: string;
  start_date?: string;
  end_date?: string;
  champions?: Record<string, { team: string; game: string }>;
  status?: "active" | "published" | "archived" | "draft";
  regular_season_games?: number;
  playoff_subseason?: string;
  draft?: boolean;
  divisions: Record<string, Group>;
};
export type Config = { active_season: string; seasons: Record<string, Season> };
export type League = { id: number; code: string; name: string; slug: string };
export type State = Config & {
  revision: number;
  league: League;
  leagues: League[];
  divisions: { id: string; name: string; sort_order: number }[];
  teams: {
    id: string;
    name: string;
    database_name: string;
    sportsengine_name: string;
    abbreviation: string;
    active: boolean;
    defaultDivision: string;
    imagePath: string;
  }[];
};
export type TrainingCalendar = {
  id: string;
  name: string;
  icsUrl: string;
  siteUrl: string;
  enabled: boolean;
  sort_order: number;
};
export type AdminState = Omit<State, "teams" | "league"> & {
  league: League & { logoPath: string };
  teams: (State["teams"][number] & {
    shortName: string;
    statsAliases: string[];
  })[];
  calendars: TrainingCalendar[];
};
export type CatalogEntry =
  AdminState["teams"][number] | State["divisions"][number];
export type AdminEntry =
  | CatalogEntry
  | TrainingCalendar
  | Pick<AdminState["league"], "slug" | "name" | "logoPath">;
