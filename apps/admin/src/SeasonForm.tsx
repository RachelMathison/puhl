import {
  Box,
  Button,
  Divider,
  Paper,
  Stack,
  TextField,
  Typography,
  type TextFieldProps,
} from "@mui/material";
import {
  useFormContext,
  useController,
  useWatch,
  type FieldPathByValue,
} from "react-hook-form";
import type { Season } from "../../../workers/season-types";
import { teamAssignments, type Data, type Values } from "./seasons";
const fields = {
  display: "grid",
  gap: 2,
  gridTemplateColumns: "repeat(auto-fit, minmax(min(190px, 100%), 1fr))",
};

function Field({
  name,
  ...props
}: TextFieldProps & { name: FieldPathByValue<Values, string> }) {
  const {
    field: { ref, ...field },
  } = useController<Values, typeof name>({ name });
  return <TextField {...props} {...field} inputRef={ref} />;
}

export function SeasonForm({
  data,
  selected,
  message,
}: {
  data: Data;
  selected: string;
  message: string;
}) {
  const {
    formState: { isDirty: dirty, isSubmitting: busy },
  } = useFormContext<Values>();
  const current = data.seasons[selected];
  const locked = current && !current.draft;
  const active = selected === data.active_season;
  return (
    <Paper
      variant="outlined"
      sx={{ p: { xs: 2, sm: 3 }, pb: { xs: 0, sm: 0 } }}
    >
      <Stack spacing={2}>
        <Box
          component="fieldset"
          disabled={busy}
          sx={{ border: 0, m: 0, p: 0, minWidth: 0 }}
        >
          <Stack spacing={2}>
            <Typography variant="h4" component="h2">
              {current?.name ?? "New season"}
            </Typography>
            <Typography color="text.secondary" variant="body2">
              {locked
                ? "Published names and team IDs are locked to preserve sync history."
                : "Save a draft to finish later. Activation publishes this season and switches the sync."}
            </Typography>
            <Box sx={fields}>
              <Field
                label="Season name"
                required
                name="name"
                placeholder="Fall 2027"
                slotProps={{ htmlInput: { readOnly: locked } }}
              />
              <Field
                label="Season key"
                required
                name="key"
                placeholder="fall_2027"
                slotProps={{
                  htmlInput: {
                    pattern: "[a-z][a-z0-9_\\-]{1,49}",
                    readOnly: !!selected,
                  },
                }}
              />
              <Field
                label="Subseason ID"
                name="sub"
                slotProps={{
                  htmlInput: { readOnly: locked, inputMode: "numeric" },
                }}
              />
              <Field
                label="Playoff ID (optional)"
                name="playoff"
                slotProps={{ htmlInput: { inputMode: "numeric" } }}
              />
              <Field
                label="Start date"
                type="date"
                name="start_date"
                slotProps={{
                  inputLabel: { shrink: true },
                }}
              />
              <Field
                label="End date"
                type="date"
                name="end_date"
                slotProps={{
                  inputLabel: { shrink: true },
                }}
              />
              <Field
                label="Regular season games"
                name="games"
                type="number"
                slotProps={{ htmlInput: { min: "1", max: "999" } }}
              />
            </Box>
            <Divider />
            <Typography variant="h6" component="h3">
              Division standings IDs
            </Typography>
            <Typography color="text.secondary" variant="body2">
              Leave unused divisions blank.
            </Typography>
            <Box sx={fields}>
              {data.divisions.map((g, i) => (
                <Field
                  key={g.id}
                  label={g.name}
                  name={`standings.${i}`}
                  slotProps={{ htmlInput: { inputMode: "numeric" } }}
                />
              ))}
            </Box>
            <Divider />
            <TeamAssignments data={data} current={current} />
          </Stack>
        </Box>
        <Stack
          component="footer"
          direction="row"
          sx={{
            position: "sticky",
            bottom: 0,
            zIndex: 1,
            bgcolor: "background.paper",
            py: 2,
            gap: 1,
            flexWrap: "wrap",
            alignItems: "center",
            borderTop: 1,
            borderColor: "divider",
          }}
        >
          <Typography variant="body2" sx={{ mr: "auto" }} role="status">
            {message || (dirty ? "Unsaved changes" : "")}
          </Typography>
          <Button
            disabled={busy}
            variant={active ? "contained" : "outlined"}
            type="submit"
          >
            {busy ? "Saving..." : locked ? "Save changes" : "Save draft"}
          </Button>
          {!active && (
            <Button
              disabled={busy}
              variant="contained"
              type="submit"
              value="activate"
            >
              Save & activate
            </Button>
          )}
        </Stack>
      </Stack>
    </Paper>
  );
}

function TeamAssignments({ data, current }: { data: Data; current?: Season }) {
  const locked = current && !current.draft;
  const { setValue, control } = useFormContext<Values>();
  const assignments = useWatch({ control, name: "teams" });
  const order = new Map(data.divisions.map(({ id }, i) => [id, i]));
  // Keep field paths tied to the original team order as rows move.
  const sortedTeams = data.teams
    .map((team, index) => {
      const division = assignments[index].division;
      return { team, index, division, rank: order.get(division) ?? order.size };
    })
    .filter(({ team, division }) => team.active || division)
    .sort((a, b) => a.rank - b.rank || a.team.name.localeCompare(b.team.name));
  return (
    <>
      <Typography variant="h6" component="h3">
        Team assignments
      </Typography>
      {!current && Object.keys(data.seasons).length > 0 && (
        <TextField
          select
          label="Copy divisions from"
          slotProps={{
            select: { native: true },
            inputLabel: { shrink: true },
          }}
          value=""
          onChange={(e) => {
            teamAssignments(data, data.seasons[e.target.value]).forEach(
              ({ division }, i) =>
                setValue(
                  `teams.${i}.division`,
                  data.teams[i].active ? division : "",
                  {
                    shouldDirty: true,
                  },
                ),
            );
          }}
        >
          <option value="" disabled>
            Choose a season
          </option>
          {Object.entries(data.seasons).map(([k, s]) => (
            <option key={k} value={k}>
              {s.name}
            </option>
          ))}
        </TextField>
      )}
      <Typography color="text.secondary" variant="body2">
        {locked
          ? "Division changes apply only to this season. Completed games stay in their original division. Enter a standings ID for any new division."
          : "Changes apply only to this season. Copying divisions replaces the selections without copying team IDs or tags."}
      </Typography>
      {sortedTeams.length === 0 && (
        <Typography color="text.secondary" variant="body2">
          No active teams are available.
        </Typography>
      )}
      {sortedTeams.map(({ team: t, index: i, division: code }) => {
        const champion = Object.values(current?.champions ?? {}).some(
          (w) => w.team === t.id,
        );
        return (
          <Stack component="section" spacing={1.5} key={t.id}>
            <Typography variant="subtitle2">
              {t.name}
              {!t.active && " (inactive)"}
            </Typography>
            <Box sx={fields}>
              <Field
                select
                label="Division"
                slotProps={{
                  select: { native: true },
                  inputLabel: { shrink: true },
                }}
                name={`teams.${i}.division`}
                disabled={!!locked && (!code || !t.active || champion)}
                helperText={
                  locked && champion ? "Recorded division champion" : undefined
                }
              >
                {(!locked || !code) && <option value="">Sitting out</option>}
                {data.divisions
                  .filter((g) => t.active || g.id === code)
                  .map((g) => (
                    <option value={g.id} key={g.id}>
                      {g.name}
                    </option>
                  ))}
              </Field>
              <Field
                label="Team ID"
                disabled={!code}

                name={`teams.${i}.teamId`}
                slotProps={{
                  htmlInput: {
                    readOnly: !!locked,
                    inputMode: "numeric",
                  },
                }}
              />
              <Field
                label="Calendar tag"
                disabled={!code}
                name={`teams.${i}.tag`}
                slotProps={{ htmlInput: { inputMode: "numeric" } }}
              />
            </Box>
          </Stack>
        );
      })}
    </>
  );
}
