#!/usr/bin/env bash
# Remove the HTTP-log diagnostic setting created by setup.sh.
# Deletes the Log Analytics workspace only when setup.sh created it.
# Does not change app settings or restart the site.
#
#   ./remove.sh acc
#   ./remove.sh prd

source "$(dirname "$0")/lib.sh"

TARGET="$(require_target "${1:-}")"
STATE="$(state_file_for "$TARGET")"
if [[ ! -f "$STATE" ]]; then
  echo "No state file ${STATE}. Nothing to remove." >&2
  exit 1
fi

require_az_login

APP="$(read_state_field "$STATE" app)"
RG="$(read_state_field "$STATE" resourceGroup)"
RESOURCE_ID="$(read_state_field "$STATE" resourceId)"
SETTING="$(read_state_field "$STATE" settingName)"
WORKSPACE_NAME="$(read_state_field "$STATE" workspaceName)"
WORKSPACE_CREATED="$(read_state_field "$STATE" workspaceCreated)"
CREATED_SETTING="$(read_state_field "$STATE" createdSetting)"
NAMES_BEFORE="$(read_state_field "$STATE" appSettingNames)"
DEDICATED="$(workspace_name_for "$TARGET")"

if [[ "$CREATED_SETTING" == "true" ]]; then
  az monitor diagnostic-settings delete --name "$SETTING" --resource "$RESOURCE_ID" -o none
  echo "Deleted diagnostic setting ${SETTING}."
else
  echo "Diagnostic setting ${SETTING} was already present. Leaving it in place."
fi

if [[ "$WORKSPACE_CREATED" == "true" && "$WORKSPACE_NAME" == "$DEDICATED" ]]; then
  az monitor log-analytics workspace delete \
    -g "$RG" \
    -n "$WORKSPACE_NAME" \
    --yes \
    --force \
    -o none
  echo "Deleted workspace ${WORKSPACE_NAME}."
else
  echo "Leaving Log Analytics workspace ${WORKSPACE_NAME} in place."
fi

STATE_AFTER="$(az webapp show -g "$RG" -n "$APP" --query state -o tsv)"
NAMES_AFTER="$(app_setting_names "$RG" "$APP")"
assert_running "$STATE_AFTER"
if [[ "$NAMES_BEFORE" != "$NAMES_AFTER" ]]; then
  echo "App setting names differ from the snapshot taken at setup." >&2
  exit 1
fi

rm -f "$STATE"
echo "App ${APP} is ${STATE_AFTER}. App settings were not changed."
