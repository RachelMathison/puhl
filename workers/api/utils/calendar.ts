import type { Game } from "../queries/games.ts";
function escapeIcs(value: unknown) {
  return String(value ?? "")
    .replace(/\\/g, "\\\\")
    .replace(/\r\n?|\n/g, "\\n")
    .replace(/[,;]/g, "\\$&");
}

export function calendar(rows: Game[]) {
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//PUHL//Game schedule//EN",
  ];
  const utc = (date: string) =>
    new Date(date).toISOString().replace(/[-:]/g, "").replace(".000", "");
  for (const g of rows) {
    lines.push(
      "BEGIN:VEVENT",
      "UID:game-" + g.id + "@puhl.portland.hockey",
      "DTSTAMP:" + utc(g.updated || g.start),
      "DTSTART:" + utc(g.start),
      "SUMMARY:" + escapeIcs(g.away + " at " + g.home),
      "LOCATION:" + escapeIcs(g.location),
      "URL:https://wicadulthockey.sportngin.com/game/show/" + g.id,
      "END:VEVENT",
    );
  }
  lines.push("END:VCALENDAR", "");
  return new Response(lines.join("\r\n"), {
    headers: { "Content-Type": "text/calendar; charset=utf-8" },
  });
}
