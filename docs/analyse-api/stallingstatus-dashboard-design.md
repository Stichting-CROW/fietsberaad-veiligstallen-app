# Stallingstatus: operator dashboard (design)

Status: proposal, not built. Scope: beheer (Next.js), read-only.

## Purpose

An operator (Wilmar, Lumiguide, a municipality's own exploitant) posts check-ins, check-outs, payments, bike links and inventories to the FMS v4 API. Every write is accepted with an OK and only applied when the queue runs, about once a minute. When something goes wrong after that OK (a queue error, a visit that stays open, an occupation that drifts) nobody sees it until the operator or a municipality asks.

This page shows, per stalling, whether that chain is healthy and where it stops. The raw queue screen (`WachtrijMonitorComponent`) stays as it is; it lists queue rows, not stallingen.

The chain:

```mermaid
flowchart LR
  received[Ontvangen<br/>API-call]
  queue[Wachtrij<br/>new_wachtrij_*]
  visit[Transactie<br/>transacties]
  occupation[Bezetting<br/>fietsenstalling_sectie]
  money[Financieel<br/>financialtransactions]
  received --> queue --> visit --> occupation
  visit --> money
```

## Users and access

The rule follows `src/pages/api/reports/controles.ts`: Fietsberaad, then exploitant (organisation type `exploitant`), and every other organisation as a gemeente.

| Session | Sees | Operator filter |
| --- | --- | --- |
| Fietsberaad (`activeContactId === "1"`) | every stalling | yes, dropdown of all exploitanten plus "alle" |
| Exploitant | stallingen with `fietsenstallingen.ExploitantID` = their organisation | no |
| Gemeente | stallingen with `fietsenstallingen.SiteID` = their organisation (their data-owner stallingen), whoever operates them | yes, dropdown of the exploitanten of their own stallingen plus "alle" |

A gemeente sees the same page, tabs and status as Fietsberaad, limited to its own stallingen. That includes the queue errors and messages the operator sent for those stallingen, and the financial tab: the money belongs to the gemeente's own pass holders.

The API applies the scope itself. A gemeente or exploitant that sends an `exploitantId` outside their list gets their own full list. A detail URL for a stalling outside the scope returns 404, not 403, so it does not reveal that the stalling exists.

## Pages

### Overview: `/beheer/stallingstatus`

One row per stalling in scope, worst status first, then by name.

```
Stallingstatus                                   Exploitant: [ alle            v ]

                                                                                     ---------- afgelopen uur ----------
Status        Stalling                  Plaats      StallingsID  Exploitant   Laatste bericht  Stalling  Saldo  Overig
fout (3)      Fietsenstalling Centrum   Utrecht     3500_005     Wilmar       10:42                 214      6       3
aandacht (12) Stationsplein             Amersfoort  0307_001     Wilmar       10:41                  87      0       1
in orde       Testgemeente stalling 1   Test        9933_001     Wilmar       10:40                   2      1       0
```

- The counts in brackets are the rows that caused the status. Hovering the status shows them per rule ("2 wachtrijfouten, 1 wacht > 5 min").
- The three counts are API writes the operator sent for this stalling in the last hour (`dateCreated` within the last 60 minutes), including posts that later failed in the queue:

  | Column | Counts |
  | --- | --- |
  | Stallingtransacties | rows in `new_wachtrij_managed_transacties` (each posted check-in or check-out) |
  | Saldotransacties | rows in `new_wachtrij_betalingen` (top-ups) |
  | Overig | rows in `new_wachtrij_pasids` (bike links) plus `webservice_log` rows with method `subscribe` or `koppelpas` |

  Occupation reports and inventories are left out for now: an occupation number is stored per section per interval, not per call, so it cannot be counted the same way.
- "Laatste bericht" is the newest `dateCreated` across the stalling's queue rows. Empty when the operator never posted.
- A row opens the detail page.
- Stallingen without any v4 traffic and without a problem show "in orde" with an empty "Laatste bericht". A filter "alleen met v4-verkeer" hides them.

### Detail: `/beheer/stallingstatus/[stallingsId]`

Header with name, place, `StallingsID`, exploitant, the status, and a link to the existing stalling editor.

Under the header a chain strip that stays visible above the tabs. Each step shows its last time and a state:

```
Ontvangen 10:42  >  Wachtrij  2 wachten, 1 fout  >  Transactie 10:42  >  Bezetting 87 / 120 (open: 91)  >  Financieel 10:40
   klaar              fout                             klaar               aandacht                          klaar
```

| Step | Last time | State |
| --- | --- | --- |
| Ontvangen | newest queue `dateCreated` | klaar when there is any row in the last 24 h, otherwise "geen verkeer" |
| Wachtrij | newest `processDate` | fout: a row with `processed = 2` in the last 7 days. Wacht: a row with `processed = 0` older than 5 minutes. Otherwise klaar |
| Transactie | newest `transacties.dateModified` for the stalling | aandacht when open visits without an external id exist |
| Bezetting | newest `bezettingsdata.timestamp` | aandacht when a section's `Bezetting` differs from its open-visit count (only when `BronBezettingsdata = 'FMS'`) |
| Financieel | newest `financialtransactions.transactionDate` for the stalling | fout when a payment queue row is in error |

Three tabs, the last 50 rows each, newest first.

**Transacties**

1. *Open bezoeken zonder externaltransactionid.* Visits started on the old API before the operator moved to v4. A v4 checkout with the original check-in second closes them (the open-visit match, see below). This list shrinks to zero after the migration; what remains needs a manual check-out or a control.
   Columns: pas, check-in, sectie, leeftijd.
2. *Recente managed transacties.* `new_wachtrij_managed_transacties` joined to `transacties` on `(FietsenstallingID, ExternalTransactionID)`.
   Columns: ontvangen, wachtrijstatus (wacht / verwerkt / fout), foutmelding, externaltransactionid, pas, check-in, check-out, open/dicht, stallingskosten.

**Bezetting**

Per section: naam, extern id, `Bezetting`, capaciteit, open bezoeken (count of open `transacties` on `SectieID`), verschil, laatste gemelde bezetting (`bezettingsdata`: tijd, bron, aantal), laatste inventarisatie (`new_wachtrij_sync`: tijd, status).

**Financieel**

1. `financialtransactions` for `bikeparkID` = this stalling: datum, code, bedrag, pas, transactie.
2. `new_wachtrij_betalingen` rows for this stalling that are waiting or in error: ontvangen, pas, bedrag, status, foutmelding.
3. `new_wachtrij_pasids` rows (bike links) waiting or in error, because they share the "accepted, applied later" problem.

## Status rules

Computed per stalling from its own rows only.

| Status | Rule | Window |
| --- | --- | --- |
| **fout** | a managed, payment or pasids queue row with `processed = 2` | last 7 days |
| **fout** | a managed, payment or pasids queue row with `processed = 0` and `dateCreated` older than 5 minutes | now |
| **aandacht** | an open visit (`Date_checkout` null) without `ExternalTransactionID` | now |
| **aandacht** | `BronBezettingsdata = 'FMS'` and a section's `Bezetting` differs from its open-visit count | now |
| **in orde** | none of the above | |

"fout" wins over "aandacht". The 7-day window keeps an old, already understood error from marking a stalling red forever; the detail tab still lists it.

The open-visit rule counts old-API visits on every stalling, also one that never moved to v4. The overview therefore shows "aandacht" only when the stalling also has v4 traffic (any managed queue row), and the detail page always shows the list.

## Data sources

| Field | Table | Join / filter |
| --- | --- | --- |
| Stalling, place, StallingsID | `fietsenstallingen` | `Title`, `Plaats`, `StallingsID`, `ExploitantID`, `BronBezettingsdata` |
| Exploitant name | `contacts` | `ID = ExploitantID`; empty `ExploitantID` shows the gemeente itself as operator |
| Managed queue | `new_wachtrij_managed_transacties` | `bikeparkID = StallingsID` (indexed) |
| Payment queue | `new_wachtrij_betalingen` | `bikeparkID = StallingsID` |
| Bike-link queue | `new_wachtrij_pasids` | `bikeparkID = StallingsID` |
| Inventories | `new_wachtrij_sync` | `bikeparkID`, `sectionID` |
| Visits | `transacties` | `FietsenstallingID = StallingsID` (indexed) |
| Sections | `fietsenstalling_sectie` | `fietsenstallingsId = fietsenstallingen.ID`, `externalId` = `transacties.SectieID` |
| Reported occupation | `bezettingsdata` | `bikeparkID`, `sectionID`, newest `timestamp` |
| Money | `financialtransactions` | `bikeparkID = StallingsID` |
| Subscriptions, pass links (last-hour count) | `webservice_log` | `bikeparkID`, `method IN ('subscribe', 'koppelpas')`, `tijdstip` (indexed) |

The queue tables are never emptied, so a "last hour" or "waiting" filter needs an index to stay fast. Today `new_wachtrij_managed_transacties` has no index on `dateCreated`, and `new_wachtrij_betalingen` and `new_wachtrij_pasids` have none on `bikeparkID` either. Add `(bikeparkID, dateCreated)` to `new_wachtrij_managed_transacties`, `new_wachtrij_betalingen` and `new_wachtrij_pasids` (Prisma migration plus the same statements in the release SQL under `docs/deploy/`).

Times are stored as Amsterdam wall clock in `DATETIME` and shown as is; `TIMESTAMP` columns (`dateCreated`, `processDate`) are converted to Europe/Amsterdam before display.

## API

Two read endpoints under `src/pages/api/protected/operator-dashboard/`. Both use the session scope above; neither writes.

`GET /api/protected/operator-dashboard/overview?exploitantId=`

```json
{
  "exploitanten": [{ "id": "…", "name": "Wilmar" }],
  "stallingen": [
    {
      "stallingsId": "3500_005",
      "title": "Fietsenstalling Centrum",
      "plaats": "Utrecht",
      "exploitant": "Wilmar",
      "status": "fout",
      "counts": { "queueErrors": 2, "queueWaiting": 1, "openWithoutExternalId": 0, "occupationMismatch": 0 },
      "lastHour": { "stalling": 214, "saldo": 6, "overig": 3 },
      "lastMessageAt": "2026-12-14T10:42:00+01:00",
      "hasV4Traffic": true
    }
  ]
}
```

The counts come from one statement per source grouped by `bikeparkID` / `FietsenstallingID` over the stallingen in scope (about six grouped queries in total, including the last-hour counts), not one query per stalling.

`GET /api/protected/operator-dashboard/[stallingsId]`

Returns the header, the chain strip and the three tab lists in one response (each list capped at 50). 404 when the stalling is outside the scope.

## Menu and routing

- `VSMenuTopic.Stallingstatus = "stallingstatus"` in `src/types/index.ts`.
- Menu item **Stallingstatus** in `LeftMenuFietsberaad`, `LeftMenuExploitant` and `LeftMenuGemeente`.
- The beheer page switch renders the overview; the detail page is its own route under `src/pages/beheer/stallingstatus/[stallingsId].tsx`.
- Dutch UI copy throughout.

## Relation to the open-visit match

The FMS v4 managed-transaction processor closes an old open visit when a v4 checkout arrives with an unknown `externaltransactionid` and the same stalling, pass and check-in second (`matchOpenVisit` in `managed-transaction-service.ts`). Several matching visits put the queue row in error with "… open transacties zonder externaltransactionid …".

The dashboard makes both outcomes visible: the "open bezoeken zonder externaltransactionid" list shrinks as Wilmar's checkouts arrive, and an ambiguous case shows as a queue error on the Transacties tab with the pass and check-in in the message.

## Out of scope

- Writing anything from this page (retry, manual check-out, replaying error rows). The queue screen keeps its own actions.
- Alerts by e-mail.

## Tests

- Scope: Fietsberaad sees all stallingen and the operator filter narrows the list; a gemeente only receives stallingen with its `SiteID`, its dropdown lists only the exploitanten of those stallingen, and another `exploitantId` does not widen the list; an exploitant only receives their own, also when sending another `exploitantId`; a detail URL outside the scope returns 404 for each.
- Status: unit tests for the rule function on prepared counts (error wins over attention, 5-minute boundary, 7-day window, occupation only for `FMS`, open visits only with v4 traffic).
- Browser check on acceptance as a Fietsberaad user (change the operator filter, open one stalling, open each tab) and as a gemeente user (only its own stallingen, dropdown limited to their exploitanten, another gemeente's detail URL gives 404).

## Open questions

- Is 5 minutes the right waiting threshold? The queue runs about every minute, so 5 minutes is four missed runs.
- Should the overview hide stallingen without any v4 traffic by default?
- Does an exploitant need to see `financialtransactions`, or only the queue state of payments?
