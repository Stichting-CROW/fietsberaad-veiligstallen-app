# Lumiguide — overstap bezetting naar FMS API v4

Jullie sturen de bezetting van een aantal stallingen naar VeiligStallen. Hieronder staat het account waarmee dat gebeurt, de stallingen waar we data van zien, de aanroep die we nu zien, en wat er verandert op de nieuwe API. Onderaan staat een voorbeeld op de acceptance-omgeving, zodat jullie dezelfde aanroep daar kunnen proberen zonder een productiestalling te raken.

## Account

- Organisatie: Lumiguide
- Gebruikersnaam: `lumiguide`
- Met dit account geven jullie op de stallingen hieronder het bezettingsgetal per sectie door
- Authenticatie: HTTP Basic, dezelfde gebruikersnaam en het wachtwoord dat jullie nu al gebruiken
- Huidige host: `https://remote.veiligstallen.nl`

## Stallingen

Voor deze twaalf stallingen komt ongeveer elke minuut een bezettingsgetal binnen, met één sectie per stalling.

- `3500_004` Utrecht Stadhuis, sectie `3500_004_1`
- `3500_005` Utrecht Vredenburg, sectie `3500_005_1`
- `3500_006` Utrecht Janskerkhof Pop Up Parking, sectie `3500_006_1`
- `3500_007` Utrecht Springweg Pop Up Parking, sectie `3500_007_1`
- `3500_008` Utrecht Neude Pop Up Parking, sectie `3500_008_1`
- `3500_011` Utrecht Laag Catharijne, sectie `3500_011_1`
- `3500_016` Utrecht CS Jaarbeursplein, sectie `3500_016_1`
- `3500_018` Utrecht Zadelstraat, sectie `3500_018_1`
- `3500_144` Utrecht Vredenburg Pop Up Parking, sectie `3500_144_1`
- `3500_195` Utrecht Neude, sectie `3500_195_1`
- `6202_003` Kesselskade, Maastricht, sectie `6202_003_1`
- `6202_004` Markt, Maastricht, sectie `6202_004_1`

## Methode die we nu zien

Op dit moment roepen jullie `reportOccupationData` aan via de v2-API, ongeveer elke minuut:

- URL: `https://remote.veiligstallen.nl/v2/FMSService.cfc`
- Methode: `reportOccupationData`
- Argument `bikeparkID`: het stallingsid, bijvoorbeeld `3500_004`
- Argument `data`: een JSON-array met één object

Een bericht dat we nu binnenkrijgen ziet er zo uit:

- `OCCUPIEDPLACES`: het bezettingsgetal
- `SECTIONID`: bijvoorbeeld `3500_004_1`
- `TIMESTAMP` en `TIMESTAMPSTARTINTERVAL`: allebei hetzelfde meetmoment, bijvoorbeeld `December, 17 2026 16:14:31 +0100`
- `CHECKINS` en `CHECKOUTS`: 0
- `BIKETYPEID`: 1

## Wat er verandert

De v2- en v3-API van VeiligStallen worden binnenkort vervangen door v4. Voor `reportOccupationData` veranderen daarbij de host en de URL. Het blijft het doorgeven van het bezettingsgetal per sectie, met dezelfde gebruikersnaam en hetzelfde wachtwoord. Alle secties van één stalling gaan in één aanroep, net als nu in de array van `reportOccupationData`. Op acceptance kunnen jullie de nieuwe aanroep al proberen. De V4 productieomgeving komt op `https://data.veiligstallen.nl`. De exacte datum daarvan volgt nog.

De documentatie voor de opvolger van `reportOccupationData`, `POST /v4/citycodes/{citycode}/locations/{locationid}/occupation`, staat op `https://beta.veiligstallen.nl/docs/api/fms#/FMS/post_v4_citycodes__citycode__locations__locationid__occupation`.

- Nieuwe host op acceptance: `https://vstfb-eu-acc-app01.azurewebsites.net`.
- Nieuwe host op productie: `https://data.veiligstallen.nl`. (Ingangsdatum volgt nog)
- Nieuwe URL, één POST per stalling:

  `POST /api/fms/v4/citycodes/{citycode}/locations/{locationid}/occupation`

- De citycode is het eerste deel van het stallingsid: `3500` voor Utrecht, `6202` voor Maastricht.
- Dezelfde Basic Auth. Op productie blijft de gebruikersnaam `lumiguide`. Op acceptance gebruiken jullie het testaccount hieronder; `lumiguide` heeft daar geen rechten op de teststalling.
- `data` is een lijst. Elk item is één sectie van deze stalling, met `sectionid` en `occupation`. Bij deze twaalf stallingen staat er nu één item in de lijst. Heeft een stalling meer secties, dan gaan die in dezelfde aanroep. Maximaal 100 secties.
- De hele lijst wordt eerst gecontroleerd. Klopt één item niet, dan wordt niets opgeslagen.
- Veldnamen:
  - `OCCUPIEDPLACES` wordt `occupation`
  - `TIMESTAMP` wordt `transactiondate`
  - `SECTIONID` wordt `sectionid` in het item
  - `bikeparkID` gaat in de URL
  - `TIMESTAMPSTARTINTERVAL` sturen jullie niet meer mee. De aanroep is een momentopname: `transactiondate` is het meetmoment.
  - `CHECKINS` en `CHECKOUTS` blijven. VeiligStallen zet de historie om naar kwartieren van 15 minuten.
  - `BIKETYPEID` hoort niet in deze aanroep.
- `transactiondate` is een tijdstip met tijdzone: `2026-12-17T15:00:00+01:00` of hetzelfde moment als `2026-12-17T14:00:00Z`. In de zomer is de offset `+02:00`, in de winter `+01:00`. Een tijd zonder zone, zoals `2026-12-17 15:00:00`, wordt afgewezen. Laat je het veld weg, dan geldt het moment van de aanroep.
- `capacity` is optioneel. Dat is de huidige capaciteit zoals die nu bij jullie bekend is. Laat je het veld weg, dan neemt VeiligStallen de capaciteit over die daar is ingesteld. De waarde houdt de historische capaciteit bij voor bezettingsberekeningen. Stuur de capaciteit mee als die bekend is.
- Een geslaagde aanroep antwoordt met `{ "message": "OK", "status": 1, "ids": [ … ] }`. `ids` staan in dezelfde volgorde als `data`. Het getal gaat eerst een wachtrij in en staat kort daarna, in de orde van een minuut, in de historie. Lees het resultaat dus niet in dezelfde seconde terug.
- Roep voor dezelfde stalling niet tegelijk de oude en de nieuwe API aan. Eerst proberen op de teststalling hieronder. Tot de productiedatum blijft een productiestalling op `reportOccupationData`.

Fouten hebben de vorm `{ "message": "…", "status": 0 }`. Bij een afgekeurde lijst noemt `message` elke sectie en de reden, en staat dezelfde lijst in `rejected`. Niets uit die aanroep is dan opgeslagen.

- 400: de invoer klopt niet. `message` zegt wat er mis is, bijvoorbeeld `Sectie 3500_004_1 afgekeurd: occupation is verplicht`.
- 401: geen of verkeerde Basic Auth, of het account heeft dit recht niet op deze stalling.
- 404: stad of stalling onbekend. Een sectie die niet bij deze stalling hoort geeft 400, met die sectie in `message`.

Swagger van deze aanroep op acceptance: `https://vstfb-eu-acc-app01.azurewebsites.net/docs/api/fms#/FMS/post_v4_citycodes__citycode__locations__locationid__occupation`

## Voorbeeld op acceptance

Dit is een teststalling, los van de twaalf hierboven.

- Basis-URL: `https://vstfb-eu-acc-app01.azurewebsites.net`
- Gebruikersnaam: `api-test`
- Wachtwoord: `skm*A&oc871*`
- Citycode: `9933`
- Stalling: `9933_001`
- Sectie: `9933_001_1`

`&` en `*` in het wachtwoord: zet de Basic-Auth tussen enkele quotes, zoals in het voorbeeld. Zonder quotes ziet de shell `&` als achtergrond en `*` als wildcard.

```bash
curl -sS -u 'api-test:skm*A&oc871*' \
  -H 'Content-Type: application/json' \
  -X POST \
  'https://vstfb-eu-acc-app01.azurewebsites.net/api/fms/v4/citycodes/9933/locations/9933_001/occupation' \
  -d '{
    "data": [
      {
        "sectionid": "9933_001_1",
        "transactiondate": "2026-12-17T15:00:00+01:00",
        "occupation": 12,
        "capacity": 40,
        "checkins": 0,
        "checkouts": 0
      }
    ]
  }'
```

Hetzelfde voor Utrecht Stadhuis op productie, zodra `https://data.veiligstallen.nl` live is. Tot die datum dit pad niet aanroepen:

```bash
curl -sS -u 'lumiguide:HET-WACHTWOORD' \
  -H 'Content-Type: application/json' \
  -X POST \
  'https://data.veiligstallen.nl/api/fms/v4/citycodes/3500/locations/3500_004/occupation' \
  -d '{
    "data": [
      {
        "sectionid": "3500_004_1",
        "transactiondate": "2026-12-17T15:00:00+01:00",
        "occupation": 89,
        "capacity": 372,
        "checkins": 0,
        "checkouts": 0
      }
    ]
  }'
```

Eerste check, openbaar, zonder wachtwoord:

```bash
curl -sS 'https://vstfb-eu-acc-app01.azurewebsites.net/api/fms/v4/servertime'
curl -sS 'https://vstfb-eu-acc-app01.azurewebsites.net/api/fms/v4/citycodes/9933'
```
