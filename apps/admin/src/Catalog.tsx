import { useState } from "react";
import {
  Alert,
  Box,
  Button,
  Chip,
  Dialog,
  DialogTitle,
  DialogContent,
  DialogActions,
  FormControlLabel,
  Paper,
  Stack,
  Switch,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  TextField,
  Typography,
} from "@mui/material";
import type { CatalogEntry } from "../../../workers/season-types";
import type { Data, useSeasons } from "./seasons";

type Props = { data: Data; save: ReturnType<typeof useSeasons>["saveEntry"] };
export function generateKey(name: string) {
  return name
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/['’]/g, "")
    .replace(/[^a-z0-9]+/g, "_")
    .slice(0, 50)
    .replace(/^_+|_+$/g, "");
}

export function TeamLogo({ path, name }: { path: string; name: string }) {
  const [failed, setFailed] = useState(false);
  if (!path || failed)
    return (
      <Typography
        variant="caption"
        color={failed ? "error" : "text.secondary"}
        title={path}
      >
        {failed ? "Load failed" : "No logo"}
      </Typography>
    );
  return (
    <Box
      component="img"
      width={48}
      height={48}
      sx={{ display: "block", objectFit: "contain" }}
      alt={name + " logo"}
      title={path}
      src={import.meta.env.VITE_SITE_BASE + "/" + path.replace(/^\/+/, "")}
      onError={() => setFailed(true)}
    />
  );
}

export default function Catalog({
  data,
  save,
  teams,
}: Props & { teams: boolean }) {
  const [search, setSearch] = useState("");
  const [editing, setEditing] = useState<CatalogEntry | null>();
  const [message, setMessage] = useState("");
  const kind = teams ? "team" : "division";
  const rows: CatalogEntry[] = teams ? data.teams : data.divisions;
  const filtered = rows.filter((row) =>
    Object.values(row).some((value) =>
      String(value).toLowerCase().includes(search.trim().toLowerCase()),
    ),
  );
  return (
    <Stack spacing={2} sx={{ minWidth: 0 }}>
      <Typography variant="h4" component="h1">
        {teams ? "Teams" : "Divisions"}
      </Typography>
      <Typography variant="body2" color="text.secondary">
        {teams
          ? "Default divisions prefill new seasons. Change individual assignments in Seasons."
          : "Lower display orders appear first. Renaming a division applies across seasons."}
      </Typography>
      <Stack direction={{ xs: "column", sm: "row" }} spacing={2}>
        <TextField
          sx={{ flex: 1 }}
          label={teams ? "Search teams" : "Search divisions"}
          type="search"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
        <Button variant="contained" onClick={() => setEditing(null)}>
          Add {kind}
        </Button>
      </Stack>
      {message && (
        <Alert severity="success" onClose={() => setMessage("")}>
          {message}
        </Alert>
      )}
      <TableContainer component={Paper} variant="outlined">
        <Table size="small" aria-label={teams ? "Teams" : "Divisions"}>
          <TableHead>
            <TableRow>
              {teams && <TableCell>Logo</TableCell>}
              <TableCell>Name</TableCell>
              <TableCell>Key</TableCell>
              {teams && <TableCell>Default division</TableCell>}
              <TableCell>{teams ? "Status" : "Display order"}</TableCell>
              <TableCell align="right">Actions</TableCell>
            </TableRow>
          </TableHead>
          <TableBody>
            {filtered.map((row) => (
              <TableRow key={row.id}>
                {"imagePath" in row && (
                  <TableCell>
                    <TeamLogo
                      key={row.imagePath}
                      path={row.imagePath}
                      name={row.name}
                    />
                  </TableCell>
                )}
                <TableCell component="th" scope="row">
                  {row.name}
                  {"abbreviation" in row && (
                    <Typography
                      variant="caption"
                      sx={{ display: "block" }}
                      color="text.secondary"
                    >
                      {[row.abbreviation, row.shortName]
                        .filter(Boolean)
                        .join(" · ")}
                    </Typography>
                  )}
                </TableCell>
                <TableCell>{row.id}</TableCell>
                {"defaultDivision" in row && (
                  <TableCell>
                    {data.divisions.find((d) => d.id === row.defaultDivision)
                      ?.name ?? "Sitting out"}
                  </TableCell>
                )}
                <TableCell>
                  {"active" in row ? (
                    <Chip
                      size="small"
                      label={row.active ? "Active" : "Inactive"}
                      color={row.active ? "success" : "default"}
                    />
                  ) : (
                    row.sort_order
                  )}
                </TableCell>
                <TableCell align="right">
                  <Button
                    aria-label={"Edit " + row.name}
                    onClick={() => setEditing(row)}
                  >
                    Edit
                  </Button>
                </TableCell>
              </TableRow>
            ))}
            {!filtered.length && (
              <TableRow>
                <TableCell colSpan={teams ? 6 : 4}>No {kind}s found.</TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
      </TableContainer>
      {editing !== undefined && (
        <EntryDialog
          divisions={data.divisions}
          teams={teams}
          row={editing}
          nextOrder={(data.divisions.at(-1)?.sort_order ?? 0) + 1}
          close={() => setEditing(undefined)}
          save={async (entry, original) => {
            await save(entry, original);
            setMessage(entry.name + " saved.");
            setSearch("");
            setEditing(undefined);
          }}
        />
      )}
    </Stack>
  );
}

function EntryDialog({
  row,
  teams,
  nextOrder,
  divisions,
  save,
  close,
}: {
  row: CatalogEntry | null;
  teams: boolean;
  nextOrder: number;
  divisions: Data["divisions"];
  save: Props["save"];
  close: () => void;
}) {
  const team = row && "active" in row ? row : undefined;
  const [aliases, setAliases] = useState(team?.statsAliases ?? []);
  const [pending, setPending] = useState("");
  function addAlias() {
    if (pending.trim()) {
      setAliases([...aliases, pending.trim()]);
      setPending("");
    }
  }
  const [name, setName] = useState(row?.name ?? "");
  const [key, setKey] = useState(row?.id);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const kind = teams ? "team" : "division";
  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const values = new FormData(event.currentTarget);
    const field = (k: string) => String(values.get(k) ?? "").trim();
    const base = { name: name.trim(), id: row?.id ?? field("id") };
    const entry = teams
      ? {
          ...base,
          database_name: field("database_name") || base.name,
          sportsengine_name: field("sportsengine_name") || base.name,
          shortName: field("shortName"),
          statsAliases: pending.trim() ? [...aliases, pending.trim()] : aliases,
          abbreviation: field("abbreviation"),
          imagePath: field("imagePath"),
          defaultDivision: field("defaultDivision"),
          active: values.has("active"),
        }
      : { ...base, sort_order: Number(field("sort_order")) };
    setBusy(true);
    try {
      await save(entry, row?.id);
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  }
  return (
    <Dialog
      open
      fullWidth
      maxWidth="sm"
      onClose={() => {
        if (!busy) close();
      }}
      aria-labelledby="entry-title"
    >
      <Box component="form" onSubmit={submit}>
        <DialogTitle id="entry-title">
          {row ? "Edit" : "Add"} {kind}
        </DialogTitle>
        <DialogContent dividers>
          <Stack
            spacing={2}
            component="fieldset"
            disabled={busy}
            sx={{ border: 0, m: 0, p: 0, minWidth: 0 }}
          >
            {error && <Alert severity="error">{error}</Alert>}
            <TextField
              autoFocus
              required
              label={teams ? "Display name" : "Division name"}
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
            {row ? (
              <Typography variant="body2" color="text.secondary">
                {teams ? "Team key" : "Division key"} ·{" "}
                <strong>{row.id}</strong> (permanent)
              </Typography>
            ) : (
              <TextField
                required
                label={teams ? "Team key" : "Division key"}
                name="id"
                value={key ?? generateKey(name)}
                onChange={(e) => setKey(e.target.value)}
                helperText="Generated from the name. You can change it until you save."
              />
            )}
            {teams ? (
              <>
                <TextField
                  label="Short name"
                  name="shortName"
                  defaultValue={team?.shortName}
                  helperText="Optional compact display name."
                />
                <TextField
                  label="Database name"
                  name="database_name"
                  defaultValue={team?.database_name}
                  helperText="Leave blank to use the display name."
                />
                <TextField
                  label="SportsEngine name"
                  name="sportsengine_name"
                  defaultValue={team?.sportsengine_name}
                  helperText="Leave blank to use the display name."
                />
                <TextField
                  label="Abbreviation"
                  name="abbreviation"
                  defaultValue={team?.abbreviation}
                />
                <TextField
                  label="Logo path"
                  name="imagePath"
                  defaultValue={team?.imagePath}
                  placeholder="/assets/images/teams/eagles.png"
                />
                <TextField
                  select
                  name="defaultDivision"
                  label="Default division"
                  defaultValue={team?.defaultDivision ?? ""}
                  slotProps={{
                    select: { native: true },
                    inputLabel: { shrink: true },
                  }}
                  helperText="Applies to new seasons only."
                >
                  <option value="">Sitting out</option>
                  {divisions.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.name}
                    </option>
                  ))}
                </TextField>
                <FormControlLabel
                  control={
                    <Switch
                      name="active"
                      defaultChecked={team?.active ?? true}
                    />
                  }
                  label="Active"
                />
                <Typography variant="body2" color="text.secondary">
                  Inactive teams keep existing assignments and are hidden from
                  new season choices.
                </Typography>
                <Paper
                  variant="outlined"
                  component="section"
                  aria-labelledby="stats-aliases-title"
                  sx={{ p: 2 }}
                >
                  <Stack spacing={1.5}>
                    <Typography
                      id="stats-aliases-title"
                      component="h3"
                      variant="subtitle1"
                    >
                      Stats aliases
                    </Typography>
                    <Stack direction="row" spacing={1}>
                      <TextField
                        fullWidth
                        label="SportsEngine alias"
                        value={pending}
                        onChange={(e) => setPending(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") {
                            e.preventDefault();
                            addAlias();
                          }
                        }}
                        helperText="Press Enter or Add to create a tag."
                      />
                      <Button
                        sx={{ alignSelf: "flex-start" }}
                        disabled={!pending.trim()}
                        onClick={addAlias}
                      >
                        Add
                      </Button>
                    </Stack>
                    {aliases.length > 0 && (
                      <Stack direction="row" sx={{ gap: 1, flexWrap: "wrap" }}>
                        {aliases.map((alias, index) => (
                          <Chip
                            key={index}
                            label={alias}
                            onDelete={() =>
                              setAliases(aliases.filter((_, i) => i !== index))
                            }
                          />
                        ))}
                      </Stack>
                    )}
                  </Stack>
                </Paper>
              </>
            ) : (
              <TextField
                required
                type="number"
                name="sort_order"
                label="Display order"
                defaultValue={
                  row && "sort_order" in row ? row.sort_order : nextOrder
                }
              />
            )}
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button disabled={busy} onClick={close}>
            Cancel
          </Button>
          <Button disabled={busy} type="submit" variant="contained">
            Save {kind}
          </Button>
        </DialogActions>
      </Box>
    </Dialog>
  );
}
