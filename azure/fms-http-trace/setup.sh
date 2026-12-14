#!/usr/bin/env bash
# Turn on platform HTTP logs for the FMS webservice.
# Does not change app settings, docker logging, or restart the site.
#
#   ../az-login.sh
#   ./setup.sh acc
#   ./setup.sh prd

source "$(dirname "$0")/lib.sh"

TARGET="$(require_target "${1:-}")"
APP="$(app_name_for "$TARGET")"
HOST="$(host_for "$TARGET")"
SETTING="$(setting_name_for "$TARGET")"
DEDICATED_WORKSPACE="$(workspace_name_for "$TARGET")"
STATE="$(state_file_for "$TARGET")"

require_az_login
resolve_app "$APP"

RG="$(app_field resourceGroup)"
RESOURCE_ID="$(app_field id)"
LOCATION="$(app_field location)"
STATE_BEFORE="$(app_field state)"
assert_running "$STATE_BEFORE"

NAMES_BEFORE="$(app_setting_names "$RG" "$APP")"
EXISTING="$(http_log_settings "$RESOURCE_ID")"
ALREADY="$(python3 -c '
import json, sys
rows = json.load(sys.stdin)
hit = [row["name"] for row in rows if row.get("categories")]
print(hit[0] if hit else "")
' <<<"$EXISTING")"

WORKSPACE_CREATED="false"
if [[ -n "$ALREADY" ]]; then
  echo "AppServiceHTTPLogs is already enabled by diagnostic setting ${ALREADY}. Not adding another stream."
  SETTING="$ALREADY"
  WORKSPACE_ID="$(python3 -c '
import json, sys
name = sys.argv[1]
rows = json.load(sys.stdin)
for row in rows:
    if row["name"] == name:
        print(row.get("workspaceId") or "")
        break
' "$ALREADY" <<<"$EXISTING")"
  CREATED_SETTING="false"
else
  mapfile -t WORKSPACES < <(az monitor log-analytics workspace list -g "$RG" --query "[].name" -o tsv | sed '/^$/d')
  if [[ ${#WORKSPACES[@]} -eq 0 ]]; then
    echo "No Log Analytics workspace in ${RG}. Creating ${DEDICATED_WORKSPACE}."
    az monitor log-analytics workspace create \
      -g "$RG" \
      -n "$DEDICATED_WORKSPACE" \
      -l "$LOCATION" \
      --retention-time 30 \
      --query name -o tsv >/dev/null
    WORKSPACE_NAME="$DEDICATED_WORKSPACE"
    WORKSPACE_CREATED="true"
  elif [[ ${#WORKSPACES[@]} -eq 1 ]]; then
    WORKSPACE_NAME="${WORKSPACES[0]}"
    echo "Reusing Log Analytics workspace ${WORKSPACE_NAME}."
  else
    FOUND="false"
    for name in "${WORKSPACES[@]}"; do
      if [[ "$name" == "$DEDICATED_WORKSPACE" ]]; then
        FOUND="true"
      fi
    done
    if [[ "$FOUND" == "true" ]]; then
      WORKSPACE_NAME="$DEDICATED_WORKSPACE"
      echo "Reusing dedicated workspace ${WORKSPACE_NAME}."
    else
      echo "Several Log Analytics workspaces exist in ${RG}. Refusing to guess:" >&2
      printf '  %s\n' "${WORKSPACES[@]}" >&2
      exit 1
    fi
  fi

  WORKSPACE_ID="$(az monitor log-analytics workspace show -g "$RG" -n "$WORKSPACE_NAME" --query id -o tsv)"
  if ! az monitor diagnostic-settings create \
    --name "$SETTING" \
    --resource "$RESOURCE_ID" \
    --workspace "$WORKSPACE_ID" \
    --export-to-resource-specific true \
    --logs '[{"category":"AppServiceHTTPLogs","enabled":true}]' \
    --query name -o tsv >/dev/null; then
    if [[ "$WORKSPACE_CREATED" == "true" ]]; then
      az monitor log-analytics workspace delete -g "$RG" -n "$WORKSPACE_NAME" --yes --force -o none || true
    fi
    echo "Failed to create the diagnostic setting." >&2
    exit 1
  fi
  CREATED_SETTING="true"
  echo "Created diagnostic setting ${SETTING}."
fi

if [[ -z "$WORKSPACE_ID" ]]; then
  echo "Diagnostic setting ${SETTING} has no Log Analytics workspace. Refusing to continue." >&2
  exit 1
fi

CUSTOMER_ID="$(az monitor log-analytics workspace show --ids "$WORKSPACE_ID" --query customerId -o tsv)"
WORKSPACE_NAME="$(az monitor log-analytics workspace show --ids "$WORKSPACE_ID" --query name -o tsv)"

STATE_AFTER="$(az webapp show -g "$RG" -n "$APP" --query state -o tsv)"
NAMES_AFTER="$(app_setting_names "$RG" "$APP")"
assert_running "$STATE_AFTER"
if [[ "$NAMES_BEFORE" != "$NAMES_AFTER" ]]; then
  echo "App setting names changed during setup. Inspect the app before leaving the trace on." >&2
  exit 1
fi

STARTED_AT="$(date -u +"%Y-%m-%dT%H:%M:%SZ")"
TARGET="$TARGET" APP="$APP" RG="$RG" RESOURCE_ID="$RESOURCE_ID" HOST="$HOST" \
SETTING="$SETTING" WORKSPACE_NAME="$WORKSPACE_NAME" WORKSPACE_ID="$WORKSPACE_ID" \
CUSTOMER_ID="$CUSTOMER_ID" WORKSPACE_CREATED="$WORKSPACE_CREATED" \
CREATED_SETTING="$CREATED_SETTING" STARTED_AT="$STARTED_AT" STATE_AFTER="$STATE_AFTER" \
NAMES_AFTER="$NAMES_AFTER" \
python3 - >"$STATE" <<'PY'
import json, os, sys
json.dump({
    "target": os.environ["TARGET"],
    "app": os.environ["APP"],
    "resourceGroup": os.environ["RG"],
    "resourceId": os.environ["RESOURCE_ID"],
    "host": os.environ["HOST"],
    "settingName": os.environ["SETTING"],
    "workspaceName": os.environ["WORKSPACE_NAME"],
    "workspaceId": os.environ["WORKSPACE_ID"],
    "workspaceCustomerId": os.environ["CUSTOMER_ID"],
    "workspaceCreated": os.environ["WORKSPACE_CREATED"],
    "createdSetting": os.environ["CREATED_SETTING"],
    "startedAt": os.environ["STARTED_AT"],
    "stateAfterSetup": os.environ["STATE_AFTER"],
    "appSettingNames": os.environ["NAMES_AFTER"],
}, sys.stdout, indent=2)
sys.stdout.write("\n")
PY

echo "App ${APP} is ${STATE_AFTER}. State written to ${STATE}."

if [[ "$TARGET" == "acc" ]]; then
  CODE="$(curl -sS -o /dev/null -w "%{http_code}" "https://${HOST}/" || true)"
  echo "Probe GET https://${HOST}/ returned ${CODE:-curl-failed}."
  echo "Wait until that request shows in Log Analytics, then ./extract.sh acc and ./remove.sh acc."
else
  echo "Leave this setting for about 90 minutes, then ./extract.sh prd and ./remove.sh prd."
fi
