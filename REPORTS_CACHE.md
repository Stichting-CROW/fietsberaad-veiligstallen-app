# Report cache update

The report caches are updated by the background task **Rapportage-caches bijwerken** (Beheer → Achtergrondtaken), daily at 05:30 Europe/Amsterdam once the task is switched on.

A run from a chosen start date is **Database beheer → Rapport caches bijwerken**.

`GET /api/protected/database/update-cache` returns:

- 200: all caches updated
- 207: partial success (one or more caches failed)
- 500: unexpected error
