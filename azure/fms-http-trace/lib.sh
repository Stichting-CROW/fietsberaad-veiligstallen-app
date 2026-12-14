# Shared helpers for the short FMS HTTP trace.
# Source this file; do not execute it.
# Requires an existing `az login` (see ../az-login.sh). Never reads AZURE_WEBAPP_NAME.

set -euo pipefail

trace_root() {
  cd "$(dirname "${BASH_SOURCE[0]}")" && pwd
}

log_dir() {
  local dir
  dir="$(trace_root)/../logfiles/fms-http-trace"
  mkdir -p "$dir"
  printf '%s\n' "$dir"
}

require_target() {
  case "${1:-}" in
    acc|prd) printf '%s\n' "$1" ;;
    *)
      echo "Usage: $0 acc|prd" >&2
      exit 2
      ;;
  esac
}

app_name_for() {
  case "$1" in
    acc) printf '%s\n' "vstremote-eu-acc-app01" ;;
    prd) printf '%s\n' "vstremote-eu-prd-app01" ;;
  esac
}

host_for() {
  case "$1" in
    acc) printf '%s\n' "remote.veiligstallenontwikkel.nl" ;;
    prd) printf '%s\n' "remote.veiligstallen.nl" ;;
  esac
}

setting_name_for() {
  case "$1" in
    acc) printf '%s\n' "fms-http-trace-acc" ;;
    prd) printf '%s\n' "fms-http-trace" ;;
  esac
}

workspace_name_for() {
  case "$1" in
    acc) printf '%s\n' "vst-fms-http-trace-acc" ;;
    prd) printf '%s\n' "vst-fms-http-trace" ;;
  esac
}

state_file_for() {
  printf '%s\n' "$(log_dir)/$1.state.json"
}

require_az_login() {
  az account show --query "{name:name,id:id}" -o json >/dev/null
}

resolve_app() {
  local app="$1"
  local matches
  matches="$(az webapp list --query "[?name=='${app}'].{name:name,resourceGroup:resourceGroup,id:id,state:state,location:location}" -o json)"
  RESOLVED_APP_JSON="$matches"
  local count
  count="$(python3 -c 'import json,sys; print(len(json.load(sys.stdin)))' <<<"$matches")"
  if [[ "$count" != "1" ]]; then
    echo "Expected exactly one web app named ${app}, found ${count}." >&2
    echo "$matches" >&2
    exit 1
  fi
}

app_field() {
  local field="$1"
  python3 -c 'import json,sys; print(json.load(sys.stdin)[0][sys.argv[1]])' "$field" <<<"$RESOLVED_APP_JSON"
}

app_setting_names() {
  local rg="$1" app="$2"
  az webapp config appsettings list -g "$rg" -n "$app" --query "[].name" -o tsv | sort
}

assert_running() {
  local state="$1"
  if [[ "$state" != "Running" ]]; then
    echo "App state is ${state}. Refusing to continue." >&2
    exit 1
  fi
}

http_log_settings() {
  local resource_id="$1"
  az monitor diagnostic-settings list --resource "$resource_id" \
    --query "[].{name:name,workspaceId:workspaceId,categories:logs[?enabled && (category=='AppServiceHTTPLogs' || categoryGroup=='allLogs')].category}" \
    -o json
}

read_state_field() {
  local path="$1" field="$2"
  python3 -c 'import json,sys; print(json.load(open(sys.argv[1]))[sys.argv[2]])' "$path" "$field"
}
