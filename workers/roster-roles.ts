// Preserve roster_name for matching the original scoresheets.
export function rosterRoles(name: string, sourcePosition = "") {
  const suffix =
    name.match(/(?:\s*-?\s*\([GCA]\))+\s*$/i)?.[0].toUpperCase() || "";
  const goalie =
    /^(G|goalie|goaltender)$/i.test(sourcePosition.trim()) ||
    suffix.includes("(G)");
  const captain = suffix.match(/\(([CA])\)/)?.[1];
  return {
    position: goalie ? "goalie" : "skater",
    captainRole: captain === "C" || captain === "A" ? captain : null,
  } as const;
}
