export { seasons, activeKey } from "./seasons.generated.ts";
import { seasons, activeKey } from "./seasons.generated.ts";
export const activeSeason = seasons[activeKey];
export const divisionTags: Record<
  string,
  Record<string, string>
> = Object.fromEntries(
  Object.values(seasons).map((s) => [s.subseason, s.tags]),
);
