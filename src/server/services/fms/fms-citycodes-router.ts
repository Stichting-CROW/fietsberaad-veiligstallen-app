/**
 * Shared citycodes REST router used by Next.js FMS v4
 * (`/api/fms/v4/citycodes/...`). Legacy In/Uit and completedtransaction writes
 * are blocked with 410 in the v4 page handler before this router runs.
 */
import type { NextApiRequest, NextApiResponse } from "next";
import * as v3Service from "~/server/services/fms/fms-v3-service";
import * as v3Protected from "~/server/services/fms/fms-v3-protected-reads";
import * as v3Write from "~/server/services/fms/fms-v3-write-service";
import { getBikes } from "~/server/services/fms/fms-read-service";
import {
  hasAnyPermit,
  parseBasicAuth,
  validateFmsAuth,
} from "~/server/services/fms/fms-auth";
import { assertFmsWriteApiEnabled, isPassHistoryEnabled } from "~/server/services/fms/fms-write-policy";
import { parseFieldsQuery } from "~/server/services/fms/fms-v3-fields";
import { parseApiInstant } from "~/server/services/fms/api-datetime";
import { fmsWriteErrorMessage, RejectedItemsError } from "~/server/services/fms/rejected-items";

function setCors(res: NextApiResponse) {
  res.setHeader("Access-Control-Allow-Origin", "*");
}

function set401(res: NextApiResponse, hadAuthHeader: boolean, message = "Unauthorized") {
  if (!hadAuthHeader) {
    res.setHeader("WWW-Authenticate", 'Basic realm="FMSService"');
  }
  res.status(401).json({ message, status: 0 });
}

async function requireV3Auth(
  req: NextApiRequest,
  res: NextApiResponse,
  locationid: string,
  permit: string
): Promise<boolean> {
  const authHeader = req.headers.authorization;
  const credentials = parseBasicAuth(authHeader);
  if (!credentials) {
    set401(res, false);
    return false;
  }
  const auth = await validateFmsAuth(
    credentials.username,
    credentials.password,
    locationid
  );
  if (!auth.ok) {
    set401(res, !!authHeader);
    return false;
  }
  if (!hasAnyPermit(auth.permits, permit)) {
    set401(res, !!authHeader, "Niet voldoende rechten");
    return false;
  }
  return true;
}

/** Location must be active and belong to the citycode in the path. Sends 404 otherwise. */
async function requireLocationInCity(
  res: NextApiResponse,
  locationid: string,
  citycode: string
): Promise<boolean> {
  try {
    await v3Protected.assertLocationInCity(locationid, citycode);
    return true;
  } catch (error) {
    res.status(404).json({ message: error instanceof Error ? error.message : "Stalling niet gevonden", status: 0 });
    return false;
  }
}

function parseBody(req: NextApiRequest): Record<string, unknown> {
  if (typeof req.body === "string") {
    try {
      return JSON.parse(req.body || "{}") as Record<string, unknown>;
    } catch {
      return {};
    }
  }
  return (req.body ?? {}) as Record<string, unknown>;
}

function parseFromQuery(fromParam: string | string[] | undefined): Date {
  const raw = Array.isArray(fromParam) ? fromParam[0] : fromParam;
  if (raw != null && raw.trim() !== "") return parseApiInstant(raw);
  const d = new Date();
  d.setHours(d.getHours() - 1);
  return d;
}

function methodNotAllowed(res: NextApiResponse, method: string) {
  res.status(405).json({ message: `Method ${method} not allowed`, status: 0 });
}

async function handleGet(
  req: NextApiRequest,
  res: NextApiResponse,
  path: string[]
) {
  const citycode = path[0];
  const subPath = path[1];
  const locationid = path[2];
  const subPath2 = path[3];
  const sectionid = path[4];
  const subPath3 = path[5];

  // ColdFusion: omitted `fields` is the default full set (same as `*`), not "locationid only".
  const fields = parseFieldsQuery(req.query.fields) ?? "*";
  const depth = Math.min(3, Math.max(0, parseInt((req.query.depth as string) ?? "3", 10) || 3));
  const options = { fields, depth };

  if (!citycode) {
    const cities = await v3Service.getCities();
    res.status(200).json(cities);
    return;
  }

  if (subPath === "locations") {
    if (!locationid) {
      const locations = await v3Service.getLocations(citycode, options);
      res.status(200).json(locations);
      return;
    }

    if (subPath2 === "balances") {
      if (!(await requireV3Auth(req, res, locationid, "operator"))) return;
      if (!(await requireLocationInCity(res, locationid, citycode))) return;
      res.status(200).json(await v3Protected.getBalances(citycode));
      return;
    }

    if (subPath2 === "subscriptions") {
      if (!(await requireV3Auth(req, res, locationid, "operator"))) return;
      if (!(await requireLocationInCity(res, locationid, citycode))) return;
      res.status(200).json(await v3Protected.getSubscriptions(locationid));
      return;
    }

    if (subPath2 === "bikeupdates") {
      if (!(await requireV3Auth(req, res, locationid, "operator,dataprovider.type1"))) return;
      let from: Date;
      try {
        from = parseFromQuery(req.query.from);
      } catch (error) {
        res.status(400).json({ message: error instanceof Error ? error.message : "Invalid from", status: 0 });
        return;
      }
      res.status(200).json(
        await v3Protected.getBikeUpdatesV3(citycode, locationid, from)
      );
      return;
    }

    // GET …/bikes — V2 getJsonBikes (barcoderegister). No V3 twin.
    if (subPath2 === "bikes") {
      if (!(await requireV3Auth(req, res, locationid, "operator"))) return;
      if (!(await requireLocationInCity(res, locationid, citycode))) return;
      const bikes = await getBikes(locationid);
      res.status(200).json(
        [...bikes]
          .sort((a, b) => a.barcode.localeCompare(b.barcode))
          .map((b) => ({ barcode: b.barcode, biketypeid: b.biketypeID }))
      );
      return;
    }

    if (subPath2 === "idcodes" && path[4] != null && path[5] != null && path[6] === "balance") {
      if (!(await requireV3Auth(req, res, locationid, "operator"))) return;
      const idtype = parseInt(path[4]!, 10);
      if (Number.isNaN(idtype)) {
        res.status(400).json({ message: "Invalid idtype", status: 0 });
        return;
      }
      if (!(await requireLocationInCity(res, locationid, citycode))) return;
      res.status(200).json(await v3Protected.getBalance(citycode, idtype, path[5]!));
      return;
    }

    if (subPath2 === "idcodes" && path[4] != null && path[5] != null && path[6] === "history") {
      if (!isPassHistoryEnabled()) {
        res.status(404).json({ message: "Not found", status: 0 });
        return;
      }
      if (!(await requireV3Auth(req, res, locationid, "operator"))) return;
      const idtype = parseInt(path[4]!, 10);
      if (Number.isNaN(idtype)) {
        res.status(400).json({ message: "Invalid idtype", status: 0 });
        return;
      }
      if (!(await requireLocationInCity(res, locationid, citycode))) return;
      res.status(200).json(await v3Protected.getPassHistory(citycode, idtype, path[5]!));
      return;
    }

    if (subPath2 === "sections") {
      if (!sectionid) {
        res.status(200).json(await v3Service.getSections(locationid, depth, fields));
        return;
      }
      if (subPath3 === "places") {
        const placeid = path[6];
        if (!placeid) {
          res.status(200).json(await v3Service.getPlaces(locationid, sectionid));
          return;
        }
        // GET …/places/{placeid}/idcodes/{idtype}/{idcode} → isAllowedToUse (operator)
        if (path[7] === "idcodes" && path[8] != null && path[9] != null) {
          if (!(await requireV3Auth(req, res, locationid, "operator"))) return;
          const idtype = parseInt(path[8], 10);
          if (Number.isNaN(idtype)) {
            res.status(400).json({ message: "Invalid idtype", status: 0 });
            return;
          }
          res.status(200).json(
            await v3Protected.isAllowedToUseV3(
              citycode,
              locationid,
              sectionid,
              placeid,
              idtype,
              path[9]
            )
          );
          return;
        }
        const place = await v3Service.getPlace(locationid, sectionid, placeid);
        if (!place) {
          res.status(404).json({ message: "Place not found" });
          return;
        }
        res.status(200).json(place);
        return;
      }
      const section = await v3Service.getSection(locationid, sectionid, depth);
      if (!section) {
        res.status(404).json({ message: "Section not found" });
        return;
      }
      res.status(200).json(section);
      return;
    }

    if (subPath2 === "subscriptiontypes") {
      res.status(200).json(await v3Service.getSubscriptionTypes(locationid));
      return;
    }

    const location = await v3Service.getLocation(locationid, depth, fields);
    if (!location) {
      res.status(404).json({ message: "Location not found" });
      return;
    }
    res.status(200).json(location);
    return;
  }

  if (subPath === "locationscsv") {
    res.status(200).json(await v3Service.getLocationsCsv(citycode, fields));
    return;
  }

  if (!subPath) {
    const city = await v3Service.getCity(citycode, options);
    if (!city) {
      res.status(404).json({ message: "City not found" });
      return;
    }
    res.setHeader("Cache-Control", "public, s-maxage=60, stale-while-revalidate=120");
    res.status(200).json(city);
    return;
  }

  res.status(404).json({ message: "Not found" });
}

async function handleWrite(
  req: NextApiRequest,
  res: NextApiResponse,
  path: string[]
) {
  if (!assertFmsWriteApiEnabled(res)) return;

  const citycode = path[0];
  if (!citycode) {
    res.status(404).json({ message: "Not found" });
    return;
  }

  const subPath = path[1];
  if (subPath !== "locations" || !path[2]) {
    res.status(404).json({ message: "Not found" });
    return;
  }

  const locationid = path[2];
  const body = parseBody(req);
  const method = req.method ?? "POST";

  try {
    // KEEP FOR REFERENCE — subscription sale is 410 on v4 (see v4/citycodes handler).
    // POST …/locations/{id}/subscriptions
    if (path[3] === "subscriptions" && !path[4]) {
      if (method !== "POST") return methodNotAllowed(res, method);
      if (!(await requireV3Auth(req, res, locationid, "operator,dataprovider.type2"))) return;
      const subscription = (body.subscription ?? body) as Record<string, unknown>;
      const result = await v3Write.addSubscriptionV3(citycode, locationid, subscription);
      res.status(200).json(result);
      return;
    }

    // POST …/locations/{id}/subscriptions/link (v2 subscribe: penning barcode + sleutelhanger)
    if (path[3] === "subscriptions" && path[4] === "link" && !path[5]) {
      if (method !== "POST") return methodNotAllowed(res, method);
      if (!(await requireV3Auth(req, res, locationid, "operator,dataprovider.type2"))) return;
      const payload = (body.subscription ?? body) as Record<string, unknown>;
      const result = await v3Write.subscribeByScanV3(citycode, locationid, payload);
      res.status(200).json(result);
      return;
    }

    // POST …/locations/{id}/subscriptions/{subscriptionid} (koppel pas)
    if (path[3] === "subscriptions" && path[4] && !path[5]) {
      if (method !== "POST") return methodNotAllowed(res, method);
      if (!(await requireV3Auth(req, res, locationid, "operator,dataprovider.type2"))) return;
      const subscriptionid = parseInt(path[4], 10);
      if (Number.isNaN(subscriptionid)) {
        res.status(400).json({ message: "Invalid subscriptionid", status: 0 });
        return;
      }
      const payload = (body.subscription ?? body) as Record<string, unknown>;
      const result = await v3Write.subscribeV3(citycode, locationid, subscriptionid, payload);
      res.status(200).json(result);
      return;
    }

    // POST …/locations/{id}/completedtransactions
    if (path[3] === "completedtransactions" && !path[4]) {
      if (method !== "POST") return methodNotAllowed(res, method);
      if (!(await requireV3Auth(req, res, locationid, "operator,dataprovider.type2"))) return;
      const completed = (body.completedtransaction ?? body) as Record<string, unknown>;
      const result = await v3Write.uploadCompletedTransactionV3(
        citycode,
        locationid,
        completed
      );
      res.status(200).json(result);
      return;
    }

    // POST …/locations/{id}/managedtransactions (single or batch)
    if (path[3] === "managedtransactions" && !path[4]) {
      if (method !== "POST") return methodNotAllowed(res, method);
      if (!(await requireV3Auth(req, res, locationid, "operator,dataprovider.type1,dataprovider.type2"))) return;
      const result = await v3Write.uploadManagedTransactionsRequestV3(locationid, locationid, body);
      res.status(200).json(result);
      return;
    }

    // POST …/locations/{id}/idcodes/{idtype}/{idcode}/balance
    if (path[3] === "idcodes" && path[4] != null && path[5] != null && path[6] === "balance" && !path[7]) {
      if (method !== "POST") return methodNotAllowed(res, method);
      if (!(await requireV3Auth(req, res, locationid, "operator,dataprovider.type2"))) return;
      const idtype = parseInt(path[4], 10);
      if (Number.isNaN(idtype)) {
        res.status(400).json({ message: "Invalid idtype", status: 0 });
        return;
      }
      const payload = (body.balance ?? body) as Record<string, unknown>;
      const result = await v3Write.addSaldoV3(citycode, locationid, idtype, path[5], payload);
      res.status(200).json(result);
      return;
    }

    // POST …/locations/{id}/idcodes/{idtype}/{idcode}/bike
    if (path[3] === "idcodes" && path[4] != null && path[5] != null && path[6] === "bike" && !path[7]) {
      if (method !== "POST") return methodNotAllowed(res, method);
      if (!(await requireV3Auth(req, res, locationid, "operator,dataprovider.type2"))) return;
      const idtype = parseInt(path[4], 10);
      if (Number.isNaN(idtype)) {
        res.status(400).json({ message: "Invalid idtype", status: 0 });
        return;
      }
      const payload = (body.bike ?? body) as Record<string, unknown>;
      const result = await v3Write.saveBikeV3(citycode, locationid, idtype, path[5], payload);
      res.status(200).json(result);
      return;
    }

    // POST …/locations/{id}/idcodes/{idtype}/{idcode} (koppelpas)
    if (path[3] === "idcodes" && path[4] != null && path[5] != null && !path[6]) {
      if (method !== "POST") return methodNotAllowed(res, method);
      if (!(await requireV3Auth(req, res, locationid, "operator"))) return;
      const idtype = parseInt(path[4], 10);
      const newidcodes = (body.newidcodes ?? body) as Record<string, unknown>;
      const result = await v3Write.koppelpasV3(
        citycode,
        locationid,
        idtype,
        path[5],
        newidcodes
      );
      res.status(200).json(result);
      return;
    }

    // POST …/locations/{id}/occupation — occupation number for every section of this stalling
    if (path[3] === "occupation" && !path[4]) {
      if (method !== "POST") return methodNotAllowed(res, method);
      if (!(await requireV3Auth(req, res, locationid, "operator,dataprovider.type2"))) return;
      const login = parseBasicAuth(req.headers.authorization)?.username ?? "";
      const result = await v3Write.reportLocationOccupationV3(locationid, body, login);
      res.status(200).json(result);
      return;
    }

    if (path[3] !== "sections" || !path[4]) {
      res.status(404).json({ message: "Not found" });
      return;
    }

    const sectionid = path[4];

    // POST …/sections/{sec}/occupation
    if (path[5] === "occupation") {
      if (method !== "POST") return methodNotAllowed(res, method);
      const data = (body.data ?? body) as Record<string, unknown>;
      if (data.bikes == null && data.occupation == null) {
        res.status(400).json({ message: "data.bikes or data.occupation required", status: 0 });
        return;
      }
      if (Array.isArray(data.managedtransactions) && data.managedtransactions.length > 0) {
        if (!(await requireV3Auth(req, res, locationid, "operator,dataprovider.type1,dataprovider.type2"))) return;
      }
      if (data.bikes != null) {
        if (!(await requireV3Auth(req, res, locationid, "operator,dataprovider.type1,dataprovider.type2"))) return;
      }
      if (data.occupation != null) {
        if (!(await requireV3Auth(req, res, locationid, "operator,dataprovider.type2"))) return;
      }
      const login = parseBasicAuth(req.headers.authorization)?.username ?? "";
      const result = await v3Write.occupationAndSyncV3(locationid, sectionid, data, login);
      res.status(200).json(result);
      return;
    }

    // KEEP FOR REFERENCE — In/Uit HTTP is 410 on v4 (see v4/citycodes handler).
    // if (path[5] === "transactions" && !path[6]) {
    //   if (method !== "POST") return methodNotAllowed(res, method);
    //   if (!(await requireV3Auth(req, res, locationid, "operator,dataprovider.type1"))) return;
    //   const transaction = (body.transaction ?? body) as Record<string, unknown>;
    //   const result = await v3Write.uploadTransactionV3(locationid, sectionid, transaction);
    //   res.status(200).json(result);
    //   return;
    // }

    // POST …/sections/{sec}/managedtransactions (single or batch)
    if (path[5] === "managedtransactions" && !path[6]) {
      if (method !== "POST") return methodNotAllowed(res, method);
      if (!(await requireV3Auth(req, res, locationid, "operator,dataprovider.type1,dataprovider.type2"))) return;
      const result = await v3Write.uploadManagedTransactionsRequestV3(locationid, sectionid, body);
      res.status(200).json(result);
      return;
    }

    // POST …/sections/{sec}/completedtransactions
    if (path[5] === "completedtransactions") {
      if (method !== "POST") return methodNotAllowed(res, method);
      if (!(await requireV3Auth(req, res, locationid, "operator,dataprovider.type2"))) return;
      const completed = (body.completedtransaction ?? body) as Record<string, unknown>;
      const result = await v3Write.uploadCompletedTransactionV3(
        citycode,
        locationid,
        completed,
        sectionid
      );
      res.status(200).json(result);
      return;
    }

    // POST …/sections/{sec}/idcodes/{idtype}/{idcode}
    if (path[5] === "idcodes" && path[6] != null && path[7] != null) {
      if (method !== "POST") return methodNotAllowed(res, method);
      if (!(await requireV3Auth(req, res, locationid, "operator"))) return;
      const idtype = parseInt(path[6], 10);
      const newidcodes = (body.newidcodes ?? body) as Record<string, unknown>;
      const result = await v3Write.koppelpasV3(
        citycode,
        locationid,
        idtype,
        path[7],
        newidcodes
      );
      res.status(200).json(result);
      return;
    }

    if (path[5] !== "places" || !path[6]) {
      res.status(404).json({ message: "Not found" });
      return;
    }

    const placeid = path[6];

    // POST …/places/{place}/subscriptions
    if (path[7] === "subscriptions" && !path[8]) {
      if (method !== "POST") return methodNotAllowed(res, method);
      if (!(await requireV3Auth(req, res, locationid, "operator"))) return;
      const subscription = (body.subscription ?? body) as Record<string, unknown>;
      const result = await v3Write.addSubscriptionV3(citycode, locationid, subscription, {
        sectionid,
        placeid,
      });
      res.status(200).json(result);
      return;
    }

    // KEEP FOR REFERENCE — In/Uit HTTP is 410 on v4 (see v4/citycodes handler).
    // if (path[7] === "transactions") {
    //   if (method !== "POST") return methodNotAllowed(res, method);
    //   if (!(await requireV3Auth(req, res, locationid, "operator,dataprovider.type1"))) return;
    //   const transaction = (body.transaction ?? body) as Record<string, unknown>;
    //   const placeIdNum = parseInt(placeid, 10);
    //   const result = await v3Write.uploadTransactionV3(
    //     locationid, sectionid, transaction,
    //     Number.isNaN(placeIdNum) ? undefined : placeIdNum
    //   );
    //   res.status(200).json(result);
    //   return;
    // }

    // POST …/places/{place}/logs
    if (path[7] === "logs") {
      if (method !== "POST") return methodNotAllowed(res, method);
      if (!(await requireV3Auth(req, res, locationid, "operator"))) return;
      const properties = (body.properties ?? body) as Record<string, unknown>;
      const result = await v3Write.logPlaceV3(
        locationid,
        sectionid,
        placeid,
        properties
      );
      res.status(200).json(result);
      return;
    }

    // POST …/places/{place}/actions
    if (path[7] === "actions") {
      if (method !== "POST") return methodNotAllowed(res, method);
      if (!(await requireV3Auth(req, res, locationid, "operator"))) return;
      const properties = (body.properties ?? body) as Record<string, unknown>;
      const result = await v3Write.logPlaceV3(
        locationid,
        sectionid,
        placeid,
        properties
      );
      res.status(200).json(result);
      return;
    }

    // POST …/places/{place}/idcodes/{idtype}/{idcode}
    if (path[7] === "idcodes" && path[8] != null && path[9] != null) {
      if (method !== "POST") return methodNotAllowed(res, method);
      if (!(await requireV3Auth(req, res, locationid, "operator"))) return;
      const idtype = parseInt(path[8], 10);
      const newidcodes = (body.newidcodes ?? body) as Record<string, unknown>;
      const result = await v3Write.koppelpasV3(
        citycode,
        locationid,
        idtype,
        path[9],
        newidcodes,
        { sectionid, placeid }
      );
      res.status(200).json(result);
      return;
    }

    // PUT|POST …/places/{place} (updatePlace / updatePost→log)
    if (!path[7]) {
      if (method !== "PUT" && method !== "POST") return methodNotAllowed(res, method);
      if (!(await requireV3Auth(req, res, locationid, "operator"))) return;
      const properties = (body.properties ?? body) as Record<string, unknown>;
      if (method === "POST" && properties.action != null) {
        const result = await v3Write.logPlaceV3(
          locationid,
          sectionid,
          placeid,
          properties
        );
        res.status(200).json(result);
        return;
      }
      const result = await v3Write.updatePlaceV3(
        locationid,
        sectionid,
        placeid,
        properties
      );
      res.status(200).json(result);
      return;
    }

    res.status(404).json({ message: "Not found" });
  } catch (err) {
    const message = fmsWriteErrorMessage(err);
    console.error("FMS citycodes write error:", err);
    res.status(400).json(
      err instanceof RejectedItemsError
        ? { message, status: 0, rejected: err.rejected }
        : { message, status: 0 }
    );
  }
}

export default async function handle(
  req: NextApiRequest,
  res: NextApiResponse
) {
  setCors(res);

  if (req.method === "OPTIONS") {
    res.status(204).end();
    return;
  }

  const path = (req.query.path as string[]) ?? [];

  try {
    if (req.method === "GET") {
      await handleGet(req, res, path);
      return;
    }

    if (req.method === "POST" || req.method === "PUT") {
      await handleWrite(req, res, path);
      return;
    }

    res.status(405).json({ message: "Method not allowed", status: 0 });
  } catch (error) {
    console.error("FMS citycodes error:", error);
    res.status(500).json({
      message: error instanceof Error ? error.message : "Internal error",
    });
  }
}
