# FMS API v4 — testhandleiding voor Wilmar

Deze omgeving is bedoeld om jullie app van FMS **v2/v3** (ColdFusion) naar **v4** (Next.js) te migreren. Alleen de teststalling hieronder gebruiken.

## Toegang

Basis-URL: `https://vstfb-eu-acc-app01.azurewebsites.net`  
Auth voor beide API's: HTTP Basic. De accounts zijn niet uitwisselbaar.

| | FMS API v4 | Reporting API v4 |
| --- | --- | --- |
| Gebruikersnaam | `api-test` | `api-test@testgemeente.text` |
| Wachtwoord | `skm*A&oc871*` | `Yavc1Gwo8dzW` |
| Swagger | [FMS API v4](https://vstfb-eu-acc-app01.azurewebsites.net/docs/api/fms) | [Reporting API v4](https://vstfb-eu-acc-app01.azurewebsites.net/docs/api/reporting/v4) |

| | |
| --- | --- |
| Citycode | `9933` |
| Locationid | `9933_001` |
| Sectionid | `9933_001_1` |

De voorbeelden hieronder gebruiken het FMS-account. Het reporting-account geldt alleen voor `/api/reporting/v4`.

Migratieoverzicht: `{basis-URL}/test/fms-api-docs-migrate-v2` en `…/fms-api-docs-migrate-v3`

## Wat verandert er

- **Andere host en prefix.** ColdFusion `https://remote.veiligstallen.nl` blijft voor bestaande stallingen. v4 staat op de Next.js-host onder `/api/fms/v4/…`.
- **Geen v2/v3 op Next.js.** Er is geen `/api/fms/v2` of `/api/fms/v3`.
- **v3 → v4 is 1:1.** Vervang `/rest/v3` door `/api/fms/v4`. JSON-contract blijft gelijk.
- **v2 → v4 volgt het v3-contract.** Kleine letters, resource-URL’s. Geen `BIKETYPEID` / `NAME` meer.
- **Check-in/out alleen via** `managedtransactions`**.** `POST …/transactions` en `…/completedtransactions` geven **410**.



## Padvertaling



### Catalogus


| Oud (v2 / v3)                                             | Nieuw (v4)                     |
| --------------------------------------------------------- | ------------------------------ |
| `GET /REST/v1/getServerTime` of `/rest/v3/servertime`     | `GET /api/fms/v4/servertime`   |
| `GET /REST/v1/getBikeTypes` of `/rest/v3/biketypes`       | `GET /api/fms/v4/biketypes`    |
| `GET /REST/v1/getPaymentTypes` of `/rest/v3/paymenttypes` | `GET /api/fms/v4/paymenttypes` |
| `GET /v2/getJsonClientTypes`                              | `GET /api/fms/v4/clienttypes`  |




### Stalling (citycode `9933`, location `9933_001`)


| Oud                                                          | Nieuw                                   |
| ------------------------------------------------------------ | --------------------------------------- |
| `GET /rest/v3/citycodes/{city}/locations/{id}`               | zelfde pad onder `/api/fms/v4`          |
| `GET …/sections`, `…/subscriptiontypes`                      | zelfde                                  |
| `GET /v2/REST/getJsonBikes/{id}`                             | `GET …/locations/{id}/bikes`            |
| `POST …/managedtransactions`                                 | zelfde pad onder `/api/fms/v4`          |
| `POST …/occupation`                                          | zelfde per sectie; daarnaast `POST …/locations/{id}/occupation` voor alle secties van de stalling |
| `POST …/idcodes/{idtype}/{idcode}/bike`                      | zelfde (fiets registreren)              |
| `POST …/idcodes/{idtype}/{idcode}/balance`                   | zelfde (saldo opwaarderen)              |
| `GET …/idcodes/{idtype}/{idcode}/balance`, `GET …/balances`  | zelfde (saldo lezen)                    |
| `POST …/idcodes/{idtype}/{idcode}` (koppelpas)               | zelfde; de sectie-variant `…/sections/{sec}/idcodes/…` werkt ook |
| `GET …/subscriptions`, `POST …/subscriptions/{id}`           | zelfde (lezen, pas koppelen op id)      |
| `POST /v2/subscribe`                                         | `POST …/subscriptions/link`             |
| `GET …/bikeupdates`                                          | zelfde                                  |
| `POST /v2/uploadJsonTransaction(s)` of `POST …/transactions` | **410** — gebruik `managedtransactions` |
| `POST …/subscriptions` (abonnement verkopen)                 | **410** — alleen via de website         |

Een gescande penning koppel je met `POST …/locations/{locationid}/subscriptions/link` en body `{ "barcode", "idcode" }`. `barcode` is de penning, `idcode` de sleutelhanger. Staat die barcode op een abonnement van deze stalling, dan koppelt de API de sleutelhanger daaraan en geeft `subscriptionid` terug. Bestaat de barcode niet, dan geldt de scan als tijdelijke pas en loopt koppelpas. `idtype` is het type van de sleutelhanger en staat standaard op `0`. `GET …/subscriptions` geeft geen `subscriptionid`. Een id dat je al hebt, stuur je nog naar `POST …/subscriptions/{subscriptionid}`.

## Fiets koppelen en saldo opwaarderen

`POST …/idcodes/{idtype}/{idcode}/bike` koppelt een fiets aan een pas. Body: `{ "bikeid", "biketypeid", "transactiondate" }`. `bikeid` is de fietsbarcode. `transactiondate` is verplicht: het tijdstip van de registratie, met `Z` of een offset. Zonder dat veld geeft de API 400.

Een fietsregistratie is dezelfde aanroep bij dezelfde stalling, pas, fietsbarcode en `transactiondate` op de seconde. `transactiondate` zelf is niet uniek. Opnieuw sturen van dezelfde registratie, ook tegelijk, geeft OK met hetzelfde wachtrij-id. Een andere fiets op dezelfde pas in dezelfde seconde is een aparte registratie. Een herhaling in een latere seconde is een nieuwe registratie; de pas houdt dezelfde barcode.

`POST …/idcodes/{idtype}/{idcode}/balance` waardeert het saldo op. Body: `{ "amount", "paymenttypeid", "transactiondate" }`. `amount` en `transactiondate` zijn verplicht. `transactiondate` is het tijdstip van de opwaardering, met `Z` of een offset. Zonder dat veld geeft de API 400. `paymenttypeid` is `1` voor een betaling en `2` voor een kwijtschelding. Standaard `1`.

Een opwaardering is dezelfde betaling bij dezelfde stalling, pas, `transactiondate` op de seconde, betaaltype en bedrag. Opnieuw sturen, ook tegelijk, geeft OK met hetzelfde wachtrij-id en verhoogt het saldo één keer. Een ander tijdstip, bedrag of betaaltype is een nieuwe opwaardering. Stuur bij een herhaling hetzelfde `transactiondate` mee.

## Check-in / check-out

`POST /api/fms/v4/citycodes/9933/locations/9933_001/sections/9933_001_1/managedtransactions`

Ook zonder sectie in de URL: `POST …/locations/9933_001/managedtransactions` (sectie dan in het payload).

Enkel record: `{ "managedtransaction": { … } }`  
Batch: `{ "managedtransactions": [ … ] }` (max 500). Eerst worden alle items gecontroleerd; is er één fout, dan gaat niets de wachtrij in. Komt hetzelfde `externaltransactionid` twee keer voor in één batch, dan telt het laatste item.

Verplicht: `externaltransactionid` (max 100 tekens), `idcode`, `checkindate`.

`checkindate` en `checkoutdate` zijn een UTC-tijdstip met `Z`, of een kloktijd met offset. `2026-08-24T08:00:00Z` en `2026-08-24T10:00:00+02:00` zijn hetzelfde moment. Een tijd zonder zone, zoals `2026-08-24T10:00:00`, wordt afgewezen. In de zomer is de offset `+02:00`, in de winter `+01:00`.  
`checkintype` en `checkouttype`: `user`, `controle`, `system`, `sync` of `reservation`. Standaard `user`.

`idcode` is het pasnummer. De API vergelijkt het teken voor teken met het opgeslagen nummer. Voorloopnullen horen erbij: `000000002008` en `2008` zijn twee passen. Diezelfde schrijfwijze geldt voor saldo (`GET` en `POST …/idcodes/{idtype}/{idcode}/balance`), fiets koppelen (`POST …/bike`), koppelpas, het `idcode`-veld van een abonnement en `idcode` in een bezettingslijst. Antwoorden geven het nummer terug zoals het is opgeslagen.

Bij check-out (`checkoutdate` gevuld):

- `checkoutdate` mag niet vóór `checkindate` liggen.
- Zonder `stallingsduur` rekent de API de minuten tussen check-in en check-out uit.
- Zonder `stallingskosten` wordt het `0` bij een nieuw bezoek. Bij een bestaand bezoek blijft het opgeslagen totaal staan.
- `amountpaid` is het totaal dat in de stalling is betaald, pin of contant. `paymenttypeid` is `1` voor die betaling en `2` voor een kwijtschelding. Standaard `1`.
- Bij een uitcheck door de staller (`checkouttype` `user`, klanttype `1`) gaat het verschil in `stallingskosten` van de pas af en het verschil in `amountpaid` erbij. Een herhaalde post met dezelfde bedragen boekt niets. Controle, system, sync en reservation, en klanttype 2 en 3, wijzigen het tegoed niet.

Zelfde `externaltransactionid` binnen dezelfde stalling werkt het bestaande bezoek bij.

Een uitcheck die eerder binnenkomt dan de incheck wordt als gesloten bezoek opgeslagen. Een latere post zonder `checkoutdate` zet dat bezoek niet weer open. De uitchecktijd, de kosten en `amountpaid` blijven staan en het tegoed wordt niet teruggestort. De archiefregel blijft staan; wijzigt de inchecktijd, dan wordt die regel bijgewerkt. Incheckvelden uit die latere post mogen nog wel wijzigen, zoals de inchecktijd, `checkintype` en `bikeid_in`.

Een post die wel een `checkoutdate` meestuurt, blijft een gewone correctie. Weggelaten bedragen blijven het laatst opgeslagen totaal. Alleen een meegestuurd nieuw bedrag wordt bijgeboekt.

Een correctie met dat id moet binnen 18 maanden na de check-out binnen zijn. Daarna is de transactie opgeruimd en telt hetzelfde id als een nieuw bezoek.

### Bezoeken die bij de overstap nog open staan

Een bezoek dat via de oude API is ingecheckt, heeft geen `externaltransactionid`. Zo sluit je het af:

- Stuur de check-out met een nieuw `externaltransactionid`, de pas als `idcode` en de oorspronkelijke `checkindate`.
- VeiligStallen zoekt één open bezoek zonder id in dezelfde stalling, met dezelfde pas (teken voor teken) en dezelfde check-in op de seconde. Er is geen tijdvenster.
- Eén gevonden: dat bezoek krijgt het nieuwe id en wordt afgesloten. Er ontstaat geen tweede bezoek.
- Niets gevonden: de check-out wordt een nieuw, gesloten bezoek.
- Meerdere gevonden: de wachtrijrij gaat in fout met „open transacties zonder externaltransactionid”. Er wordt niets gekozen.

Een check-in met een nieuw id koppelt nooit aan een oud open bezoek. De eerste v4-post voor zo'n bezoek is dus de check-out.

### Voorbeelden

De voorbeelden gebruiken deze shell-variabelen:

```bash
V4='https://vstfb-eu-acc-app01.azurewebsites.net/api/fms/v4'
LOC="$V4/citycodes/9933/locations/9933_001"
```

Check-in:

```bash
curl -sS -u 'api-test:skm*A&oc871*' \
  -H 'Content-Type: application/json' \
  -X POST \
  "$LOC/sections/9933_001_1/managedtransactions" \
  -d '{
    "managedtransaction": {
      "externaltransactionid": "WILMAR-TEST-001",
      "idcode": "PASS-001",
      "idtype": 0,
      "checkindate": "2026-08-24T10:00:00+02:00",
      "checkintype": "user",
      "bikeid_in": "SIM-BIKE-001",
      "biketypeid": 1,
      "sectionid": "9933_001_1"
    }
  }'
```

Check-out (zelfde `externaltransactionid`):

```bash
curl -sS -u 'api-test:skm*A&oc871*' \
  -H 'Content-Type: application/json' \
  -X POST \
  "$LOC/sections/9933_001_1/managedtransactions" \
  -d '{
    "managedtransaction": {
      "externaltransactionid": "WILMAR-TEST-001",
      "idcode": "PASS-001",
      "idtype": 0,
      "checkindate": "2026-08-24T10:00:00+02:00",
      "checkintype": "user",
      "checkoutdate": "2026-08-24T12:30:00+02:00",
      "checkouttype": "user",
      "bikeid_out": "SIM-BIKE-001",
      "biketypeid": 1,
      "stallingsduur": 150,
      "stallingskosten": 0,
      "sectionid": "9933_001_1"
    }
  }'
```

Succes: `{ "message": "OK", "status": 1, "id": … }`. Bij een batch: `"ids": [ … ]`, in dezelfde volgorde.  
Writes gaan eerst in een wachtrij en worden kort daarna verwerkt. Even wachten voordat je het resultaat terugleest.

## Bezetting en sectorcontrole

Er zijn twee aanroepen. Per sectie blijft `POST …/sections/9933_001_1/occupation` met `{ "data": { … } }`. `data.bikes` of `data.occupation` is verplicht. Alleen `data.managedtransactions` geeft 400.

Als optie kan het bezettingsgetal van alle secties van de stalling in één keer: `POST …/locations/9933_001/occupation`. `data` is dan een lijst. Elk item heeft `sectionid` en `occupation`, plus dezelfde velden als het bezettingsgetal per sectie: `transactiondate`, `capacity`, `checkins` en `checkouts`. `transactiondate` mag weg; dan geldt het moment van ontvangst. Een gevuld tijdstip eindigt op `Z` of een offset. Maximaal 100 secties. De hele lijst wordt eerst gecontroleerd. Klopt één item niet, dan wordt niets opgeslagen en noemt `message` elke sectie en de reden. `bikes` en `managedtransactions` horen niet in deze lijst; die blijven op de aanroep per sectie. Het antwoord bevat `ids` in dezelfde volgorde als `data`. Zelfde recht als het bezettingsgetal: `operator` of `dataprovider.type2`.

- `data.bikes` — lijst van fietsen die bij een controle in de sectie stonden. Wordt opgeslagen als controlemoment en maakt zelf geen transacties. Het antwoord bevat `opentransactionids`: de `externaltransactionid`s van bezoeken die in deze sectie nog open staan, ook als de bijbehorende post nog in de wachtrij staat. Die lijst laat zien wanneer de lokale database en VeiligStallen niet meer dezelfde waarheid bevatten. Een id dat de stalling niet kent, bijvoorbeeld na een teruggezette backup, handelt de stalling alsnog af. VeiligStallen sluit die bezoeken niet. Een checkout stuur je zelf in `managedtransactions`, met dit id en jullie eigen tijden en bedragen. Een bezoek dat al gesloten is, komt niet terug op de lijst.
- `data.managedtransactions` — afwijkingen bij die controle (max 2500). Alleen samen met `data.bikes` en/of `data.occupation`.
- `data.occupation` — het bezettingsgetal, opgeslagen met je inlognaam als bron. Het schermgetal verandert alleen als die inlognaam de gekozen bron bezettingsdata van de stalling is. Staat die bron op `FMS`, dan houdt VeiligStallen de bezetting ook zelf bij uit de managed transacties: +1 bij een nieuw open bezoek, −1 bij het afsluiten, ook bij `controle` en `sync`. Een bezettingsgetal van een andere login overschrijft die telling niet; het komt wel in de historie.

## Rechten

Het FMS-account `api-test` heeft **operator**-rechten op alle stallingen van citycode `9933`.

| Permit               | Mag                                                               |
| -------------------- | ----------------------------------------------------------------- |
| `operator` | alles |
| `dataprovider.type1` | `managedtransactions`, `occupation` met `data.bikes`, `bikeupdates` lezen |
| `dataprovider.type2` | `managedtransactions`, `occupation` (ook het bezettingsgetal), abonnementen, saldo opwaarderen, fiets koppelen |

Koppelpas en de gevoelige reads (saldi, abonnementen, `bikes`) vereisen `operator`. Openbare catalogus-reads (steden, locaties, secties, plekken) werken zonder auth.

## Foutcodes

Fouten hebben de vorm `{ "message": "…", "status": 0 }`.

| HTTP | Betekenis                                                                    |
| ---- | ---------------------------------------------------------------------------- |
| 400 | Ongeldige invoer, bijvoorbeeld een ontbrekend verplicht veld of een batch van meer dan 500. `message` zegt wat er mis is. |
| 401 | Geen of verkeerde Basic Auth, of het account heeft niet het vereiste permit (`Niet voldoende rechten`). |
| 403 | De write-API staat uit op deze host. |
| 404 | Onbekend pad, of bij lezen: stad, stalling, sectie of plek niet gevonden. |
| 410 | Endpoint bestaat niet meer in v4 (zie hieronder). |

## Wat niet in v4 zit (410)

Blijft op ColdFusion v2/v3, niet opnieuw bouwen:

- `POST …/transactions` (legacy in/uit)
- `POST …/completedtransactions`
- kluis-writes (`PUT`/`POST …/places/{id}`, `/logs`, `/actions`)
- `GET`/`POST …/places/{id}/idcodes/…` (`isAllowedToUse` / koppelpas op plek)

Plek-**reads** (`GET …/places`) blijven.

## Eerste checks

```bash
V4='https://vstfb-eu-acc-app01.azurewebsites.net/api/fms/v4'

# openbaar
curl -sS "$V4/servertime"
curl -sS "$V4/citycodes/9933"

# met auth
curl -sS -u 'api-test:skm*A&oc871*' "$V4/citycodes/9933/locations/9933_001"
```

`&` en `*` in het wachtwoord: gebruik enkele quotes (`'api-test:skm*A&oc871*'`). Zonder quotes ziet de shell `&` als achtergrond en `*` als wildcard.