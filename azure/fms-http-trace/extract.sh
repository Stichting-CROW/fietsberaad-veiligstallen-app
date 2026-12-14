#!/usr/bin/env bash
# Write one AppServiceHTTPLogs row per request for the window that started at setup,
# plus a Markdown report of the CsUriQuery method parameter per source IP.
# Writes under ../logfiles/fms-http-trace/, which is gitignored.
#
#   ./extract.sh acc
#   ./extract.sh acc all
#   ./extract.sh prd

source "$(dirname "$0")/lib.sh"

TARGET="$(require_target "${1:-}")"
SCOPE="${2:-window}"
case "$SCOPE" in
  window|all) ;;
  *)
    echo "Usage: $0 acc|prd [all]" >&2
    exit 2
    ;;
esac
STATE="$(state_file_for "$TARGET")"
if [[ ! -f "$STATE" ]]; then
  echo "No state file ${STATE}. Run ./setup.sh ${TARGET} first." >&2
  exit 1
fi

require_az_login

CUSTOMER_ID="$(read_state_field "$STATE" workspaceCustomerId)"
RESOURCE_ID="$(read_state_field "$STATE" resourceId)"
HOST="$(read_state_field "$STATE" host)"
STARTED_AT="$(read_state_field "$STATE" startedAt)"
STAMP="$(date -u +"%Y%m%dT%H%M%SZ")"
OUT="$(log_dir)/${TARGET}-${STAMP}.json"
if [[ "$SCOPE" == "all" ]]; then
  TIME_FILTER=""
  TIMESPAN=()
else
  TIME_FILTER="| where TimeGenerated >= datetime(${STARTED_AT})"
  TIMESPAN=(--timespan "${STARTED_AT}/$(date -u +"%Y-%m-%dT%H:%M:%SZ")")
fi

QUERY=$(cat <<EOF
AppServiceHTTPLogs
${TIME_FILTER}
| where _ResourceId =~ "${RESOURCE_ID}"
| where CsHost =~ "${HOST}" or CsHost endswith ".azurewebsites.net"
| extend stem = tolower(tostring(CsUriStem))
| extend q = tolower(tostring(CsUriQuery))
| extend methodParam = extract(@"method=([^&]+)", 1, q)
| extend operation = case(
    isnotempty(methodParam), methodParam,
    stem has "reportoccupationdata", "reportOccupationData",
    stem has "processtransactions", "processTransactions2",
    stem has "/cronjobs/", extract(@"cronjobs/([^/?]+)", 1, stem),
    "path")
| extend client = case(
    stem has "/cronjobs/" or stem has "processtransactions", "logic-app",
    operation in ("reportoccupationdata", "reportoccupation"), "lumiguide",
    CsMethod =~ "POST" and stem has "fmsservice.cfc" and isempty(methodParam), "soap-or-cfc-post",
    operation in (
      "uploadjsontransaction", "uploadjsontransactions", "syncsector",
      "addjsonsaldo", "addjsonsaldos", "savejsonbike", "savejsonbikes",
      "getjsonbikes", "getjsonsubscriptors"), "wilmar-shaped",
    operation startswith "get", "catalog",
    "other")
| project TimeGenerated, CsMethod, CsUriStem, CsUriQuery, CsHost, ScStatus, CIp, UserAgent, CsBytes, ScBytes, Result, client, operation
| order by TimeGenerated asc
EOF
)

az monitor log-analytics query \
  --workspace "$CUSTOMER_ID" \
  --analytics-query "$QUERY" \
  "${TIMESPAN[@]}" \
  -o json >"$OUT"

echo "Wrote ${OUT}"
SCOPE="$SCOPE" python3 - "$OUT" <<'PY'
import json, os, sys
from collections import defaultdict
from pathlib import Path
from urllib.parse import parse_qsl

rows = json.load(open(sys.argv[1]))
if isinstance(rows, dict):
    rows = rows.get("value") or rows.get("tables") or []
if not rows:
    print("No rows yet. Ingestion often lags 5-15 minutes.")
    sys.exit(0)
print(f"{len(rows)} requests. Query strings are in the JSON file.")
print(f"{'time':<24} {'status':<6} {'method':<6} {'client':<18} path")
for row in rows:
    print(
        f"{str(row.get('TimeGenerated', '')):<24} "
        f"{str(row.get('ScStatus', '')):<6} "
        f"{str(row.get('CsMethod', '')):<6} "
        f"{str(row.get('client', '')):<18} "
        f"{row.get('CsUriStem', '')}"
    )

def query_method(raw):
    text = str(raw or "").lstrip("?")
    for key, value in parse_qsl(text, keep_blank_values=True):
        if key.lower() == "method" and value:
            return value
    return "(none)"

def cell(value):
    return str(value).replace("|", "\\|").replace("\n", " ")

def empty_bucket():
    return {"calls": 0, "http": set(), "statuses": set(), "results": set(), "paths": set()}

by_ip = defaultdict(lambda: {"calls": 0, "agents": set(), "methods": {}})
for row in rows:
    ip = str(row.get("CIp") or "")
    method = query_method(row.get("CsUriQuery"))
    ip_row = by_ip[ip]
    ip_row["calls"] += 1
    if row.get("UserAgent"):
        ip_row["agents"].add(str(row["UserAgent"]))
    bucket = ip_row["methods"].get(method)
    if bucket is None:
        bucket = empty_bucket()
        ip_row["methods"][method] = bucket
    bucket["calls"] += 1
    if row.get("CsMethod"):
        bucket["http"].add(str(row["CsMethod"]))
    if row.get("ScStatus") not in (None, ""):
        bucket["statuses"].add(str(row["ScStatus"]))
    if row.get("Result"):
        bucket["results"].add(str(row["Result"]))
    if row.get("CsUriStem"):
        bucket["paths"].add(str(row["CsUriStem"]))

stamps = sorted(str(row.get("TimeGenerated") or "") for row in rows)
scope = "all retained rows, no time filter" if os.environ.get("SCOPE") == "all" else "since setup"
lines = [
    "# FMS HTTP trace by source IP",
    "",
    f"Scope: {scope}. Requests: {len(rows)}. First: {stamps[0]}. Last: {stamps[-1]}.",
    "",
    "The method column is the `method` parameter from `CsUriQuery`. "
    "`(none)` means that parameter was absent. HTTP verb, status, and path stay beside it.",
    "",
]
for ip, ip_row in sorted(by_ip.items(), key=lambda item: (-item[1]["calls"], item[0])):
    agents = ", ".join(sorted(ip_row["agents"])) or "-"
    lines.append(f"## {ip}")
    lines.append("")
    noun = "request" if ip_row["calls"] == 1 else "requests"
    lines.append(f"{ip_row['calls']} {noun}. User-Agent: {agents}.")
    lines.append("")
    lines.append("| method | calls | HTTP | status | result | paths |")
    lines.append("| --- | ---: | --- | --- | --- | --- |")
    methods = sorted(ip_row["methods"].items(), key=lambda item: (-item[1]["calls"], item[0]))
    for method, bucket in methods:
        lines.append(
            "| {method} | {calls} | {http} | {status} | {result} | {paths} |".format(
                method=cell(method),
                calls=bucket["calls"],
                http=cell(", ".join(sorted(bucket["http"])) or "-"),
                status=cell(", ".join(sorted(bucket["statuses"], key=lambda s: int(s) if s.isdigit() else s)) or "-"),
                result=cell(", ".join(sorted(bucket["results"])) or "-"),
                paths=cell(", ".join(sorted(bucket["paths"])) or "-"),
            )
        )
    lines.append("")

report = Path(sys.argv[1]).with_suffix(".md")
report.write_text("\n".join(lines), encoding="utf-8")
print(f"Wrote {report}")
PY
