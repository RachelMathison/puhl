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
  Link,
  Paper,
  Stack,
  Switch,
  TextField,
  Typography,
} from "@mui/material";
import type { TrainingCalendar } from "../../../workers/season-types";
import type { Data, useSeasons } from "./seasons";
import { generateKey, TeamLogo } from "./Catalog";

type Props = {
  data: Data;
  save: ReturnType<typeof useSeasons>["saveEntry"];
  calendars: boolean;
};

export default function LeagueSettings({ data, save, calendars }: Props) {
  const [edit, setEdit] = useState<TrainingCalendar | null>();
  const [message, setMessage] = useState("");
  const { league } = data;
  return (
    <Stack spacing={2}>
      <Stack
        direction="row"
        sx={{
          alignItems: "center",
          justifyContent: "space-between",
          gap: 2,
          flexWrap: "wrap",
        }}
      >
        <Typography variant="h4" component="h1">
          {calendars ? "Training calendars" : "League settings"}
        </Typography>
        <Button variant="contained" onClick={() => setEdit(null)}>
          {calendars ? "Add calendar" : "Edit league"}
        </Button>
      </Stack>
      {message && (
        <Alert severity="success" onClose={() => setMessage("")}>
          {message}
        </Alert>
      )}
      {calendars ? (
        <>
          {!data.calendars.length && (
            <Typography>No training calendars for this league.</Typography>
          )}
          {data.calendars.map((row) => (
            <Paper variant="outlined" key={row.id} sx={{ p: 2 }}>
              <Stack
                direction="row"
                sx={{
                  gap: 2,
                  alignItems: "center",
                  justifyContent: "space-between",
                }}
              >
                <Stack spacing={1}>
                  <Typography variant="h6">{row.name}</Typography>
                  <Stack
                    direction="row"
                    sx={{ gap: 2, flexWrap: "wrap", alignItems: "center" }}
                  >
                    <Chip
                      size="small"
                      label={row.enabled ? "Enabled" : "Disabled"}
                      color={row.enabled ? "success" : "default"}
                    />
                    <Typography variant="body2">
                      Order {row.sort_order}
                    </Typography>
                    <Link
                      href={row.icsUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      ICS feed
                    </Link>
                    <Link
                      href={row.siteUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      Rink website
                    </Link>
                  </Stack>
                </Stack>
                <Button
                  aria-label={"Edit " + row.name}
                  onClick={() => setEdit(row)}
                >
                  Edit
                </Button>
              </Stack>
            </Paper>
          ))}
        </>
      ) : (
        <Paper variant="outlined" sx={{ p: 3 }}>
          <Stack direction="row" spacing={2} sx={{ alignItems: "center" }}>
            <TeamLogo
              key={league.logoPath}
              name={league.name}
              path={league.logoPath}
            />
            <Box sx={{ overflowWrap: "anywhere" }}>
              <Typography variant="h6">
                {league.name} ({league.code})
              </Typography>
              <Typography color="text.secondary">
                {league.logoPath || "No default logo"}
              </Typography>
            </Box>
          </Stack>
        </Paper>
      )}
      {edit !== undefined && (
        <SettingsDialog
          row={edit}
          data={data}
          calendars={calendars}
          close={() => setEdit(undefined)}
          save={async (entry, key) => {
            await save(entry, key);
            setMessage(entry.name + " saved.");
            setEdit(undefined);
          }}
        />
      )}
    </Stack>
  );
}

function SettingsDialog({
  row,
  data,
  calendars,
  save,
  close,
}: Props & { row: TrainingCalendar | null; close: () => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [name, setName] = useState(
    calendars ? (row?.name ?? "") : data.league.name,
  );
  const [key, setKey] = useState(row?.id);
  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const field = (k: string) => String(form.get(k) ?? "").trim();
    setBusy(true);
    try {
      if (calendars)
        await save(
          {
            id: row?.id ?? field("id"),
            name: name.trim(),
            icsUrl: field("icsUrl"),
            siteUrl: field("siteUrl"),
            enabled: form.has("enabled"),
            sort_order: Number(field("order")),
          },
          row?.id,
        );
      else
        await save(
          {
            slug: data.league.slug,
            name: name.trim(),
            logoPath: field("logoPath"),
          },
          data.league.slug,
        );
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  }
  return (
    <Dialog
      fullWidth
      maxWidth="sm"
      open
      onClose={() => {
        if (!busy) close();
      }}
      aria-labelledby="settings-title"
    >
      <Box component="form" onSubmit={submit}>
        <DialogTitle id="settings-title">
          {calendars ? (row ? "Edit calendar" : "Add calendar") : "Edit league"}
        </DialogTitle>
        <DialogContent dividers>
          <Stack
            component="fieldset"
            disabled={busy}
            spacing={2}
            sx={{ border: 0, p: 0, m: 0, minWidth: 0 }}
          >
            {error && <Alert severity="error">{error}</Alert>}
            <TextField
              autoFocus
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              label={calendars ? "Rink name" : "League name"}
            />
            {calendars ? (
              <>
                {row ? (
                  <Typography variant="body2">
                    Calendar key · {row.id} (permanent)
                  </Typography>
                ) : (
                  <TextField
                    required
                    name="id"
                    label="Calendar key"
                    value={key ?? generateKey(name)}
                    onChange={(e) => setKey(e.target.value)}
                    helperText="Permanent after creation."
                  />
                )}
                <TextField
                  required
                  type="url"
                  label="ICS feed URL"
                  name="icsUrl"
                  defaultValue={row?.icsUrl}
                />
                <TextField
                  required
                  type="url"
                  label="Rink website URL"
                  name="siteUrl"
                  defaultValue={row?.siteUrl}
                />
                <TextField
                  required
                  type="number"
                  label="Display order"
                  name="order"
                  defaultValue={
                    row?.sort_order ??
                    (data.calendars.at(-1)?.sort_order ?? 0) + 1
                  }
                />
                <FormControlLabel
                  control={
                    <Switch
                      name="enabled"
                      defaultChecked={row?.enabled ?? true}
                    />
                  }
                  label="Enabled"
                />
              </>
            ) : (
              <>
                <Typography variant="body2">
                  League code · {data.league.code} ({data.league.slug})
                </Typography>
                <TextField
                  label="Default logo path"
                  name="logoPath"
                  defaultValue={data.league.logoPath}
                  placeholder="/assets/images/site/puhl_logo.png"
                />
              </>
            )}
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button disabled={busy} onClick={close}>
            Cancel
          </Button>
          <Button type="submit" variant="contained" disabled={busy}>
            Save {calendars ? "calendar" : "league"}
          </Button>
        </DialogActions>
      </Box>
    </Dialog>
  );
}
