import ICAL from "ical.js";
import type { Game } from "../queries/games.ts";
import { calendar } from "./calendar.ts";
import { fail } from "../http.ts";

// Keep the original timezone definitions, event URLs and times for unscored games.
export async function liveCalendar(tags: string, finals: Game[]) {
  try {
    const url = new URL("https://wicadulthockey.sportngin.com/ical_feed");
    url.searchParams.set("tags", tags);
    const response = await fetch(url, {
      cf: { cacheTtl: 0 },
      headers: { "Cache-Control": "no-cache" },
      signal: AbortSignal.timeout(15000),
    });
    if (!response.ok) throw new Error("Calendar HTTP " + response.status);
    const raw = await response.text();
    if (
      !/^BEGIN:VCALENDAR/i.test(raw.trim()) ||
      !/END:VCALENDAR$/i.test(raw.trim())
    )
      throw new Error("Incomplete calendar");
    const feed = new ICAL.Component(ICAL.parse(raw));
    const seen = new Set(finals.map((g) => String(g.id)));
    for (const event of [...feed.getAllSubcomponents("vevent")]) {
      const links = ["url", "description"]
        .map((key) => String(event.getFirstPropertyValue(key) ?? ""))
        .join(" ");
      const id = links.replace(/%2f/gi, "/").match(/\/game\/show\/(\d+)/i)?.[1];
      if (
        event.getFirstPropertyValue("status") === "CANCELLED" ||
        (id && seen.has(id))
      ) {
        feed.removeSubcomponent(event);
        continue;
      }
      if (id) seen.add(id);
    }
    const archive = new ICAL.Component(
      ICAL.parse(await calendar(finals).text()),
    );
    for (const event of [...archive.getAllSubcomponents("vevent")])
      feed.addSubcomponent(event);
    return new Response(feed.toString() + "\r\n", {
      headers: {
        "Content-Type": "text/calendar; charset=utf-8",
        "Cache-Control": "no-store",
      },
    });
  } catch (error) {
    console.error("Calendar feed failed", error);
    return fail(502, "Live calendar unavailable");
  }
}
