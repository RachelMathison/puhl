import createCache from "@emotion/cache";
import { CacheProvider } from "@emotion/react";
import { lazy, Suspense, useState, useEffect } from "react";
import { createRoot } from "react-dom/client";
import { FormProvider, useForm } from "react-hook-form";
import {
  createTheme,
  ThemeProvider,
  Dialog,
  DialogTitle,
  DialogActions,
  Alert,
  AppBar,
  Box,
  Button,
  Container,
  CssBaseline,
  LinearProgress,
  Tab,
  Tabs,
  Stack,
  TextField,
  Toolbar,
  Typography,
} from "@mui/material";
import { useSeasons, buildSeason, formValues, type Data } from "./seasons";
import { SeasonForm } from "./SeasonForm";

const Catalog = lazy(() => import("./Catalog"));
const LeagueSettings = lazy(() => import("./LeagueSettings"));
const theme = createTheme({
  components: { MuiTextField: { defaultProps: { size: "small" } } },
});
function App() {
  const { data, error, save, saveEntry } = useSeasons();
  if (!data)
    return (
      <Container component="main" sx={{ py: 3 }}>
        {error ? (
          <Alert severity="error">{error}</Alert>
        ) : (
          <Stack role="status" spacing={1}>
            <Typography>Loading seasons...</Typography>
            <LinearProgress />
          </Stack>
        )}
      </Container>
    );

  return <Editor data={data} save={save} saveEntry={saveEntry} />;
}
function Editor({
  data,
  save,
  saveEntry,
}: {
  data: Data;
  save: ReturnType<typeof useSeasons>["save"];
  saveEntry: ReturnType<typeof useSeasons>["saveEntry"];
}) {
  const [page, setPage] = useState(() => {
    const value = new URLSearchParams(location.search).get("page");
    return value === "catalog"
      ? "teams"
      : ["teams", "divisions", "calendars", "league"].includes(value ?? "")
        ? value!
        : "seasons";
  });
  useEffect(() => {
    document.title =
      data.league.code + " | " + page[0].toUpperCase() + page.slice(1);
  }, [data.league.code, page]);
  const [selected, select] = useState(data.active_season);
  const [message, notify] = useState("");

  const form = useForm({ defaultValues: formValues(data, selected) });
  const {
    formState: { isDirty: dirty, isSubmitting: busy },
  } = form;
  const [dialog, setDialog] = useState<{
    title: string;
    action: string;
    resolve: (ok: boolean) => void;
  }>();
  function ask(title: string, action: string) {
    return new Promise<boolean>((resolve) =>
      setDialog({ title, action, resolve }),
    );
  }
  function close(ok: boolean) {
    dialog?.resolve(ok);
    setDialog(undefined);
  }
  async function canLeave() {
    return !dirty || (await ask("Discard unsaved changes?", "Discard"));
  }
  async function open(key: string) {
    if (!(await canLeave())) return;
    form.reset(formValues(data, key));
    select(key);
    notify("");
  }
  const submit = form.handleSubmit(async (values, event) => {
    const activate =
      (event?.nativeEvent as SubmitEvent)?.submitter?.getAttribute("value") ===
      "activate";
    const key = values.key.trim();
    if (!selected && Object.hasOwn(data.seasons, key))
      return notify("This season key already exists.");
    try {
      const season = buildSeason(data, values);
      if (
        activate &&
        !(await ask(
          `Make ${season.name} the active season for ${data.league.name}?`,
          "Activate",
        ))
      )
        return;
      notify("");
      const updated = await save(key, season, activate);
      form.reset(formValues(updated, key));
      select(key);
      notify(activate ? "Season activated." : "Saved.");
    } catch (e) {
      notify((e as Error).message);
    }
  });
  return (
    <>
      <AppBar position="static">
        <Container>
          <Toolbar disableGutters sx={{ flexWrap: "wrap", gap: 1 }}>
            <Typography variant="h6" sx={{ mr: "auto" }}>
              {data.league.code} / Admin
            </Typography>
            <Typography variant="body2">{data.email}</Typography>
            {!import.meta.env.DEV && (
              <Button color="inherit" href="/cdn-cgi/access/logout">
                Sign out
              </Button>
            )}
          </Toolbar>
        </Container>
      </AppBar>
      <Container component="main" sx={{ py: 3 }}>
        <Stack spacing={3}>
          <Stack
            direction={{ xs: "column-reverse", sm: "row" }}
            spacing={2}
            sx={{
              justifyContent: "space-between",
              alignItems: { sm: "center" },
            }}
          >
            <Tabs
              variant="scrollable"
              allowScrollButtonsMobile
              sx={{ minWidth: 0 }}
              aria-label="Admin pages"
              value={page}
              onChange={async (_, next: string) => {
                if (busy || !(await canLeave())) return;
                form.reset(formValues(data, selected));
                notify("");
                const url = new URL(location.href);
                url.searchParams.set("page", next);
                history.replaceState(null, "", url);
                setPage(next);
              }}
            >
              {["League", "Divisions", "Teams", "Seasons", "Calendars"].map(
                (label) => (
                  <Tab
                    key={label}
                    value={label.toLowerCase()}
                    label={label}
                    disabled={busy}
                    sx={{ minWidth: 0, px: { xs: 1, sm: 2 } }}
                  />
                ),
              )}
            </Tabs>
            <TextField
              sx={{ minWidth: 200 }}
              select
              label="League"
              slotProps={{ select: { native: true } }}
              value={data.league.slug}
              disabled={busy}
              onChange={async (e) => {
                const url = new URL(location.href);
                url.searchParams.set("league", e.target.value);
                if (await canLeave()) location.assign(url.href);
              }}
            >
              {data.leagues.map((l) => (
                <option key={l.slug} value={l.slug}>
                  {l.name}
                </option>
              ))}
            </TextField>
          </Stack>
          {page !== "seasons" ? (
            <Suspense fallback={<LinearProgress />}>
              {page === "league" || page === "calendars" ? (
                <LeagueSettings
                  key={page}
                  calendars={page === "calendars"}
                  data={data}
                  save={saveEntry}
                />
              ) : (
                <Catalog
                  key={page}
                  teams={page === "teams"}
                  data={data}
                  save={saveEntry}
                />
              )}
            </Suspense>
          ) : (
            <>
              <Stack direction={{ xs: "column", sm: "row" }} spacing={2}>
                <TextField
                  select
                  label="Season"
                  sx={{ flex: 1 }}
                  slotProps={{
                    select: { native: true },
                    inputLabel: { shrink: true },
                  }}
                  value={selected}
                  disabled={busy}
                  onChange={(e) => open(e.target.value)}
                >
                  {!selected && <option value="">New season</option>}
                  {Object.entries(data.seasons).map(([key, s]) => (
                    <option key={key} value={key}>
                      {s.name} ·{" "}
                      {key === data.active_season
                        ? "Active"
                        : s.draft
                          ? "Draft"
                          : s.status === "archived"
                            ? "Archived"
                            : "Published"}
                    </option>
                  ))}
                </TextField>
                <Button
                  variant="outlined"
                  disabled={busy}
                  onClick={() => open("")}
                >
                  + New season
                </Button>
              </Stack>
              <FormProvider {...form}>
                <Box
                  component="form"
                  sx={{ minWidth: 0 }}
                  onChange={() => notify("")}
                  onSubmit={submit}
                >
                  <SeasonForm
                    data={data}
                    selected={selected}
                    message={message}
                  />
                </Box>
              </FormProvider>
            </>
          )}
        </Stack>
      </Container>
      <Dialog
        open={!!dialog}
        onClose={() => close(false)}
        aria-labelledby="confirmation"
      >
        <DialogTitle id="confirmation">{dialog?.title}</DialogTitle>
        <DialogActions>
          <Button onClick={() => close(false)}>Cancel</Button>
          <Button variant="contained" onClick={() => close(true)}>
            {dialog?.action}
          </Button>
        </DialogActions>
      </Dialog>
    </>
  );
}
const cache = createCache({
  key: "admin",
  nonce: document.querySelector<HTMLMetaElement>('meta[name="style-nonce"]')
    ?.content,
});
createRoot(document.getElementById("root")!).render(
  <CacheProvider value={cache}>
    <ThemeProvider theme={theme}>
      <CssBaseline />
      <App />
    </ThemeProvider>
  </CacheProvider>,
);
