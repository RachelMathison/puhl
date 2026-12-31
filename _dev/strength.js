const el = (id) => document.getElementById(id);
const esc = (s) =>
  String(s)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
const n = (x) => x.toFixed(1);
const sv = (x) => x.toFixed(3).replace(/^0/, "");
const signed = (x) =>
  '<span class="delta ' +
  (x >= 0.05 ? "plus" : x <= -0.05 ? "minus" : "") +
  '">' +
  (Math.abs(x) < 0.05 ? "0.0" : (x > 0 ? "+" : "") + n(x)) +
  "</span>";
const table = (headers, rows) =>
  '<div class="scroll"><table><thead><tr>' +
  headers.map((h) => '<th scope="col">' + h + "</th>").join("") +
  "</tr></thead><tbody>" +
  rows
    .map(
      (row) => "<tr>" + row.map((v) => "<td>" + v + "</td>").join("") + "</tr>",
    )
    .join("") +
  "</tbody></table></div>";
const label = (p) =>
  esc(p.name) +
  (p.gp
    ? ""
    : '<span class="tag">' +
      (p.other ? "Division change" : "Estimated") +
      "</span>");
function show(data) {
  const { season, prior, games, divisions } = data;
  el("subtitle").textContent =
    season + " · " + games + " regular-season games · Based on " + prior;
  const query = new URLSearchParams(location.search);
  let div =
    divisions.find(
      (d) =>
        d.key === query.get("division") ||
        d.teams.some((t) => t.id === query.get("team")),
    ) || divisions[0];
  let team = div.teams.find((t) => t.id === query.get("team")) || div.teams[0];
  const toggle = el("defense");
  toggle.checked = query.get("defense") !== "off";
  toggle.onchange = draw;
  const pct = (x) => (x == null ? "—" : n(x * 100) + "%");
  function draw() {
    const { save, workload, scale } = div;
    const enabled = toggle.checked;
    const delta = (t) => (enabled ? t.prevented : 0);
    const total = (t) => t.diff + delta(t);
    const teams = [...div.teams].sort((a, b) => total(b) - total(a));
    const adjusted = [...div.teams].sort(
      (a, b) => b.diff + b.prevented - a.diff - a.prevented,
    );
    const changed = adjusted.filter((t, i) => t !== div.teams[i]).length;
    el("impact").textContent =
      (changed ? changed + " teams change rank" : "No rank changes") +
      " · Largest shift " +
      Math.max(...teams.map((t) => Math.abs(t.prevented))).toFixed(2) +
      " goals";
    history.replaceState(
      null,
      "",
      "?" +
        new URLSearchParams({
          division: div.key,
          team: team.id,
          defense: enabled ? "on" : "off",
        }),
    );
    el("divisions").innerHTML = divisions
      .map(
        (d) =>
          '<button aria-pressed="' +
          (d === div) +
          '">' +
          esc(d.name) +
          "</button>",
      )
      .join("");
    el("divisions")
      .querySelectorAll("button")
      .forEach(
        (b, i) =>
          (b.onclick = () => {
            div = divisions[i];
            team = div.teams[0];
            draw();
            el("divisions").children[i].focus();
          }),
      );
    const rank = (field) =>
      1 + teams.filter((t) => t[field] > team[field] + 1e-8).length;
    const standings = teams.map((t, i) => [
      '<button class="team" data-team="' +
        i +
        '"><span class="rank">' +
        (i + 1) +
        '</span><img alt="" src="' +
        esc(t.logo) +
        '">' +
        esc(t.name) +
        "</button>",
      signed(total(t)),
      n(t.gf),
      n(t.ga - delta(t)),
      signed(t.gsaa),
      '<span class="bar"><i style="width:' +
        (100 * t.known) / t.players.length +
        '%"></i></span>' +
        t.known +
        " / " +
        t.players.length,
    ]);
    const goalies = teams
      .flatMap((t) =>
        t.players.filter((p) => p.goalie).map((p) => ({ ...p, team: t.name })),
      )
      .sort((a, b) => b.gsaa - a.gsaa);
    const skaters = team.players
      .filter((p) => !p.goalie)
      .sort((a, b) => b.goals - a.goals);
    el("view").innerHTML = `
<section><div class="pad"><h2>Division rankings</h2><p>Ranked by projected goal differential. Select a team for player projections. Coverage counts players with recorded history in this division and role.</p></div>
${table(["Team", "Goal diff.", "Goals for", "Goals against", "Goalie GSAA", "Coverage"], standings)}</section>
<section><div class="pad"><h2>Defensive impact</h2><p>Both scenarios over ${games} games. Positive values mean fewer goals allowed. The division averaged ${n(div.baseline)} shots against per game. Splits count skaters with both appearances and absences.</p></div>
${table(
  ["Team", "Splits", "Proj. SA/GP", "Goals prevented", "Diff. off", "Diff. on"],
  [...teams]
    .sort((a, b) => a.sa - b.sa)
    .map((t) => [
      esc(t.name),
      t.players.filter((p) => p.defense?.missed).length +
        " / " +
        t.players.filter((p) => !p.goalie).length,
      t.sa.toFixed(2),
      (t.prevented > 0 ? "+" : "") + t.prevented.toFixed(2),
      signed(t.diff),
      signed(t.diff + t.prevented),
    ]),
)}</section>
<section><div class="pad"><h2>Goaltending</h2><p>${esc(prior)} division save percentage <b>${sv(save)}</b> · ${n(workload)} shots per appearance. Positive GSAA means more saves than an average goalie over ${games} games.</p></div>
${table(
  ["Goalie", "Team", "Shots faced", "Past SV%", "Projected SV%", "Proj. GSAA"],
  goalies.map((p) => [
    label(p),
    esc(p.team),
    p.sa || "—",
    p.sa ? sv(p.sv / p.sa) : "—",
    sv(p.adjusted),
    signed(p.gsaa),
  ]),
)}</section>
<section id="detail"><div class="pad"><div class="line"><h2>Skater projections</h2><select aria-label="Team" id="choice">${teams.map((t, i) => '<option value="' + i + '" ' + (team === t ? "selected" : "") + ">" + esc(t.name) + "</option>").join("")}</select></div>
<p>Offense <b>#${rank("gf")}</b> · Defense <b>#${rank("suppression")}</b> · Goaltending <b>#${rank("gsaa")}</b> · Overall <b>#${teams.indexOf(team) + 1}</b> of ${teams.length} · ${team.players.length - team.known} of ${team.players.length} roster spots estimated from division averages.</p></div>
${table(
  [
    "Player",
    "Past GP",
    "Past G/GP",
    "Past A/GP",
    "Proj. G",
    "Proj. A",
    "Proj. PTS",
  ],
  skaters.map((p) => [
    label(p),
    p.gp || "—",
    p.gp ? (p.g / p.gp).toFixed(2) : "—",
    p.gp ? (p.a / p.gp).toFixed(2) : "—",
    n(p.goals * scale),
    n(p.assists * scale),
    n((p.goals + p.assists) * scale),
  ]),
)}</section>
<section><div class="pad"><h2>${esc(team.name)} · Skater defense</h2><p>${esc(prior)} shots against per game with and without each skater. Adjusted split compares opponent-adjusted shot suppression in those games. Positive values favor games played. These are whole-team results, so teammates and attendance can drive the difference.</p></div>
${table(
  [
    "Skater",
    "In / out",
    "SA in",
    "SA out",
    "Shot share",
    "Adj. split",
    "Confidence",
  ],
  [...skaters]
    .sort((a, b) => (b.defense?.estimate ?? 0) - (a.defense?.estimate ?? 0))
    .map((p) => {
      const d = p.defense;
      return [
        esc(p.name),
        d ? d.gp + " / " + d.missed : "—",
        d ? n(d.sa) : "—",
        d?.away != null ? n(d.away) : "—",
        pct(d?.share),
        d?.contrast != null ? signed(d.contrast) : "—",
        d?.confidence ?? "No history",
      ];
    }),
)}</section>
<section><div class="pad"><h2>${esc(prior)} · Team shot history</h2><p>All recorded regular-season games. Suppression compares shots allowed with the opponent’s average in its other games. These were different rosters.</p></div>
${table(
  [
    "Former team",
    "GP",
    "Shots for / GP",
    "Against / GP",
    "Shot share",
    "Suppressed / GP",
  ],
  div.clubs.map((t) => [
    esc(t.name),
    t.gp,
    n(t.sf),
    n(t.sa),
    pct(t.share),
    signed(t.adj),
  ]),
)}</section>
<details><summary>How the estimates work</summary><div class="pad"><p>We match players by career ID and use only ${esc(prior)} official regular-season totals for the same division and role. Missing game logs do not count as zero scoring games. The Novice sample is particularly short. A division change or no matching history gives a player the division average.</p>
<p>We add five average games to each skater’s totals before calculating rates for ${games} games. Goals and assists are scaled by ${scale.toFixed(2)} so the division’s scoring matches the prior season’s actual team goals per game. This accounts for full-attendance projections across the roster.</p>
<p>Goalie save percentages include five average appearances of extra shots and saves. Projected goals saved above average (GSAA) equals the adjusted save percentage minus the division rate, multiplied by ${games} games of average shots. Multiple goalies share the workload equally. Teams without a goalie receive an average estimate.</p>
<p>Goals against start at the division scoring average minus relative goalie GSAA. The defensive toggle adds the change in workload multiplied by the projected goalie’s goals per shot. We center the adjustments so goals for and against stay balanced. Shot share is descriptive only.</p>
<p>For each former team, only games with skater records count toward attendance. We weight the adjusted split by games in × games out ÷ games observed. We divide the weighted sum by total weight plus five to pull small samples toward zero. Confidence is moderate at weight 2.5 or above, otherwise low. No split means a neutral estimate. We average across all current skaters and compare with the division mean. These exploratory estimates cannot separate ice time, teammates or shot quality.</p></div></details>`;
    document.querySelectorAll("[data-team]").forEach((button, i) => {
      button.closest("tr").classList.toggle("selected", teams[i] === team);
      button.onclick = () => {
        team = teams[i];
        draw();
        el("detail").scrollIntoView();
        el("choice").focus({ preventScroll: true });
      };
    });
    el("choice").onchange = (e) => {
      team = teams[e.target.value];
      draw();
      el("choice").focus({ preventScroll: true });
    };
  }
  draw();
}
fetch("/data")
  .then((r) => {
    if (!r.ok) throw Error("Local data unavailable");
    return r.json();
  })
  .then(show)
  .catch((e) => {
    console.error(e);
    el("subtitle").textContent = "";
    el("status").textContent =
      "Unable to load projections. Check the local season settings, rosters and reports.";
  });
