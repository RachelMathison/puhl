import type { getIdentities } from "../queries/stats.ts";
type PlayerLine = Record<string, unknown> & {
  profileUrl?: string;
  sePlayerId?: string;
  position?: string;
};
export type PlayerStats = { skaters: PlayerLine[]; goalies: PlayerLine[] };
export function appendPlayerStats(
  players: PlayerStats,
  report: PlayerStats,
  teamId: string,
  identities: Awaited<ReturnType<typeof getIdentities>>,
) {
  for (const player of [...report.skaters, ...report.goalies]) {
    const registration = player.profileUrl?.match(
      /\/roster_players\/(\d+)/,
    )?.[1];
    if (registration)
      Object.assign(player, identities.get(teamId + ":" + registration));
  }
  // SportsEngine adds a separate scoring line when a goalie earns a point.
  // Match within this team and phase, never across a player's career.
  const goalies = new Map(
    report.goalies.filter((g) => g.sePlayerId).map((g) => [g.sePlayerId, g]),
  );
  for (const line of report.skaters) {
    const goalie = goalies.get(line.sePlayerId);
    if (goalie) {
      for (const field of [
        "g",
        "a",
        "pts",
        "pim",
        "ppg",
        "ppa",
        "sh",
        "sha",
        "pen",
        "gw",
      ])
        goalie[field] = line[field];
    } else if (line.position === "goalie") {
      // A scoring-only row cannot establish goalie appearances.
      report.goalies.push({ ...line, gp: null, avgPts: null });
    } else players.skaters.push(line);
  }
  for (const goalie of report.goalies) {
    for (const field of ["g", "a", "pts", "pim"]) goalie[field] ??= 0;
  }
  players.goalies.push(...report.goalies);
}
