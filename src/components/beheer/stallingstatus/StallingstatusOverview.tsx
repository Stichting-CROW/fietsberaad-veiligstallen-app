import React, { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/router";
import {
  Alert,
  Box,
  Button,
  FormControl,
  FormControlLabel,
  InputLabel,
  MenuItem,
  Paper,
  Select,
  Switch,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableRow,
  TextField,
  Typography,
} from "@mui/material";
import { LoadingSpinner } from "../common/LoadingSpinner";
import type { StallingstatusOverview } from "~/types/stallingstatus";
import { StatusChip, formatRecent } from "./format";

const StallingstatusOverviewComponent: React.FC = () => {
  const router = useRouter();
  const [data, setData] = useState<StallingstatusOverview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [exploitantId, setExploitantId] = useState("");
  const [onlyV4, setOnlyV4] = useState(true);
  const [search, setSearch] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const query = exploitantId ? `?exploitantId=${encodeURIComponent(exploitantId)}` : "";
      const response = await fetch(`/api/protected/operator-dashboard/overview${query}`);
      const body = await response.json();
      if (!response.ok) throw new Error((body as { error?: string }).error ?? response.statusText);
      setData(body as StallingstatusOverview);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Onbekende fout");
    } finally {
      setLoading(false);
    }
  }, [exploitantId]);

  useEffect(() => {
    void load();
  }, [load]);

  const rows = useMemo(() => {
    const term = search.trim().toLowerCase();
    return (data?.stallingen ?? []).filter((row) => {
      if (onlyV4 && !row.hasV4Traffic && row.status === "in orde") return false;
      if (!term) return true;
      return [row.title, row.plaats, row.stallingsId, row.exploitant].some((v) => v.toLowerCase().includes(term));
    });
  }, [data, onlyV4, search]);

  const hidden = (data?.stallingen.length ?? 0) - rows.length;

  return (
    <Box sx={{ p: 3, display: "flex", flexDirection: "column", gap: 2 }}>
      <Typography variant="h4">Stallingstatus</Typography>
      <Typography>
        Per stalling of de berichten van de exploitant goed binnenkomen en verwerkt worden. De aantallen per uur zijn
        berichten die in het afgelopen uur zijn ontvangen.
      </Typography>

      <Paper variant="outlined" sx={{ p: 2, display: "flex", gap: 2, flexWrap: "wrap", alignItems: "center" }}>
        {data && data.exploitanten.length > 0 && (
          <FormControl size="small" sx={{ minWidth: 220 }}>
            <InputLabel id="stallingstatus-exploitant">Exploitant</InputLabel>
            <Select
              labelId="stallingstatus-exploitant"
              label="Exploitant"
              value={exploitantId}
              onChange={(e) => setExploitantId(e.target.value)}
            >
              <MenuItem value="">alle</MenuItem>
              {data.exploitanten.map((e) => (
                <MenuItem key={e.id} value={e.id}>
                  {e.name}
                </MenuItem>
              ))}
            </Select>
          </FormControl>
        )}
        <TextField size="small" label="Zoeken" value={search} onChange={(e) => setSearch(e.target.value)} />
        <FormControlLabel
          control={<Switch checked={onlyV4} onChange={(e) => setOnlyV4(e.target.checked)} />}
          label="Alleen met v4-verkeer of een probleem"
        />
        <Box sx={{ flexGrow: 1 }} />
        <Typography variant="body2" color="text.secondary">
          {rows.length} stallingen{hidden > 0 ? `, ${hidden} verborgen` : ""}
        </Typography>
        <Button variant="outlined" onClick={() => void load()} disabled={loading}>
          Vernieuwen
        </Button>
      </Paper>

      {error && <Alert severity="error">{error}</Alert>}
      {loading && !data ? (
        <LoadingSpinner />
      ) : (
        <Table size="small">
          <TableHead>
            <TableRow>
              <TableCell>Status</TableCell>
              <TableCell>Stalling</TableCell>
              <TableCell>Plaats</TableCell>
              <TableCell>StallingsID</TableCell>
              <TableCell>Exploitant</TableCell>
              <TableCell>Laatste bericht</TableCell>
              <TableCell align="right">Stalling</TableCell>
              <TableCell align="right">Saldo</TableCell>
              <TableCell align="right">Overig</TableCell>
            </TableRow>
          </TableHead>
          <TableBody>
            {rows.map((row) => (
              <TableRow
                key={row.stallingsId}
                hover
                sx={{ cursor: "pointer" }}
                onClick={() => void router.push(`/beheer/stallingstatus/${encodeURIComponent(row.stallingsId)}`)}
              >
                <TableCell>
                  <StatusChip status={row.status} reasons={row.reasons} />
                </TableCell>
                <TableCell>{row.title}</TableCell>
                <TableCell>{row.plaats}</TableCell>
                <TableCell>{row.stallingsId}</TableCell>
                <TableCell>{row.exploitant}</TableCell>
                <TableCell>{formatRecent(row.lastMessageAt)}</TableCell>
                <TableCell align="right">{row.lastHour.stalling}</TableCell>
                <TableCell align="right">{row.lastHour.saldo}</TableCell>
                <TableCell align="right">{row.lastHour.overig}</TableCell>
              </TableRow>
            ))}
            {rows.length === 0 && (
              <TableRow>
                <TableCell colSpan={9}>
                  <Typography variant="body2" color="text.secondary">
                    Geen stallingen gevonden.
                  </Typography>
                </TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
      )}
    </Box>
  );
};

export default StallingstatusOverviewComponent;
