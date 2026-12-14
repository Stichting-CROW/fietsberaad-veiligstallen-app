# Release stallingstatus dashboard (acceptance → production)

Deploy notes for the beheer page **Stallingstatus** (`/beheer/stallingstatus`) and the logging of rejected FMS v4
calls. Design: [stallingstatus-dashboard-design.md](../analyse-api/stallingstatus-dashboard-design.md).

## Database changes

[stallingstatus-release.sql](stallingstatus-release.sql) adds four indexes. Same change as the Prisma migration
`20261214120000_stallingstatus_indexes`. Neither acceptance nor production keeps Prisma migration history, so run the
script by hand in Workbench.

| Table | Index |
| --- | --- |
| `new_wachtrij_managed_transacties` | `new_wmt_bikeparkID_dateCreated (bikeparkID, dateCreated)` |
| `new_wachtrij_betalingen` | `new_wb_bikeparkID_dateCreated (bikeparkID, dateCreated)` |
| `new_wachtrij_pasids` | `new_wp_bikeparkID_dateCreated (bikeparkID, DateCreated)` |
| `financialtransactions` | `idx_bikeparkID_transactionDate (bikeparkID, transactionDate)` |

- Idempotent: it checks `information_schema` first. The post-check must show `ok` on all four rows.
- Online (`ALGORITHM=INPLACE, LOCK=NONE`). The queue tables are small; `financialtransactions` takes the longest.
- The code works without the indexes, only slower. Run the script before or right after the deploy.

## No new tables

Rejected FMS v4 calls go to the existing `webservice_log` with method `rejected`. Nothing to create.

## After the deploy

1. Log in as Fietsberaad, open **Support → Stallingstatus**, change the exploitant filter and open one stalling.
2. Log in as a gemeente user with the right Rapportages: the menu shows **Stallingstatus** with only that gemeente's
   stallingen.
3. Send one write with a wrong password to a test stalling and check that it appears on the tab **Afgewezen**.

## Rollback

Deploy the previous build. The indexes can stay; to remove them, drop the four indexes named above.
