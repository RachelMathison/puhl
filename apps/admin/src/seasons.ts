import { useEffect, useState } from "react";
import type {
  AdminEntry,
  AdminState,
  Season,
  State,
} from "../../../workers/season-types";
export type Data = AdminState & { email: string };
async function request(path = "", init?: RequestInit): Promise<Data> {
  const url = new URL(
    import.meta.env.VITE_ADMIN_API_BASE + "/seasons" + path,
    location.origin,
  );
  const slug = new URLSearchParams(location.search).get("league");
  if (slug) url.searchParams.set("league", slug);
  const response = await fetch(url, init);
  if (!response.headers.get("content-type")?.includes("application/json"))
    throw Error("Session unavailable. Reload to sign in again.");
  const data = await response.json();
  if (!response.ok) throw Error(data.error || "Could not load configuration");
  return data;
}

export function useSeasons() {
  const [data, setData] = useState<Data>();
  const [error, setError] = useState("");
  useEffect(() => {
    const controller = new AbortController();
    request("", { signal: controller.signal })
      .then(setData)
      .catch((e) => {
        if (!controller.signal.aborted) setError(e.message);
      });
    return () => controller.abort();
  }, []);
  async function save(key: string, season: Season, activate: boolean) {
    if (!data) throw Error("Seasons have not loaded.");
    const result = await request("/" + encodeURIComponent(key), {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ revision: data.revision, season, activate }),
    });
    const updated = { ...data, ...result };
    setData(updated);
    return updated;
  }
  async function saveEntry(entry: AdminEntry, original?: string) {
    if (!data) throw Error("League has not loaded.");
    const kind =
      "logoPath" in entry
        ? "league"
        : "icsUrl" in entry
          ? "calendars"
          : "active" in entry
            ? "teams"
            : "divisions";
    const result = await request(
      "/catalog/" +
        kind +
        (original === undefined ? "" : "/" + encodeURIComponent(original)),
      {
        method: original === undefined ? "POST" : "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ revision: data.revision, entry }),
      },
    );
    setData({ ...data, ...result });
  }
  return { data, error, save, saveEntry };
}

export function teamAssignments(data: State, season?: Season) {
  const groups = Object.entries(season?.divisions ?? {});
  return data.teams.map(({ id, active, defaultDivision }) => {
    const [division, group] = groups.find(([, g]) =>
      Object.hasOwn(g.team_ids, id),
    ) ?? ["", undefined];
    return {
      division: !season && active ? defaultDivision : division,
      teamId: group?.team_ids[id] ?? "",
      tag: group?.team_tags[id] ?? "",
    };
  });
}

export function formValues(data: State, key: string) {
  const season = data.seasons[key];
  return {
    key,
    name: season?.name ?? "",
    sub: season?.subseason ?? "",
    playoff: season?.playoff_subseason ?? "",
    start_date: season?.start_date ?? "",
    end_date: season?.end_date ?? "",
    games: String(season?.regular_season_games ?? ""),
    standings: data.divisions.map(
      ({ id }) => season?.divisions[id]?.standings_id ?? "",
    ),
    teams: teamAssignments(data, season),
  };
}
export type Values = ReturnType<typeof formValues>;

export function buildSeason(data: State, values: Values): Season {
  const season: Season = {
    name: values.name.trim(),
    subseason: values.sub.trim(),
    playoff_subseason: values.playoff.trim(),
    start_date: values.start_date.trim(),
    end_date: values.end_date.trim(),
    regular_season_games: Number(values.games) || undefined,
    divisions: {},
  };
  data.divisions.forEach(({ id }, i) => {
    const standings_id = values.standings[i].trim();
    if (standings_id || values.teams.some((t) => t.division === id))
      season.divisions[id] = { standings_id, team_ids: {}, team_tags: {} };
  });
  values.teams.forEach(({ division, teamId, tag }, i) => {
    if (!division) return;
    const { id, name } = data.teams[i];
    if (!teamId.trim())
      throw Error(name + ": enter a team ID or choose Sitting out.");
    const group = season.divisions[division];
    group.team_ids[id] = teamId.trim();
    group.team_tags[id] = tag.trim();
  });
  return season;
}
