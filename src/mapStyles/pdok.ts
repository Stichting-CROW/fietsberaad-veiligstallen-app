// PDOK BRT Achtergrondkaart vector tiles (Kadaster): free, no API key.
// https://api.pdok.nl/kadaster/brt-achtergrondkaart/ogc/v1
//
// The hosted "standaard" style is recolored below to the previous Mapbox
// light palette: warm gray land, pale water, white roads, soft green parks.

const PDOK_STYLE_URL =
  "https://api.pdok.nl/kadaster/brt-achtergrondkaart/ogc/v1/styles/standaard__webmercatorquad?f=mapbox";

// Glyphs served by the PDOK style; Mapbox fonts such as "DIN Offc Pro" are not available.
export const pdokBoldFont = ["Liberation Sans Bold"];

export const pdokAttribution =
  '<a href="https://www.kadaster.nl/zakelijk/producten/geo-informatie/brt-achtergrondkaart" target="_blank" rel="noopener noreferrer">© Kadaster</a>';

const LAND = "#F5F5F3";
const WATER = "#D3E8F7";
const WATER_SHALLOW = "#E7F3FB";
const PARK = "#DDEEB3";
const SAND = "#F7F8EB";
const HEATH = "#E4DDD0";
const BUILDING = "#ECEBE9";
const BUILDING_LINE = "#DCDBD9";
const ROAD = "#FFFFFF";
const ROAD_WARM = "#FCF8F3";
const ROAD_CASE = "#DDDBD6";
const MOTORWAY = "#F9E11E";
const MOTORWAY_CASE = "#E69800";
const MOTORWAY_TUNNEL = "#E4D48B";
const MOTORWAY_TUNNEL_CASE = "#D4C48A";
const STREET_CASE = "#E6E4DF";
const TUNNEL = "#F3EDE4";
const TUNNEL_CASE = "#E4E2DE";
const QUIET = "#C8C6C2";
const LABEL = "#847F78";
const WATER_LABEL = "#6898B9";
const RAIL = "#A9A59E";
const RAIL_DASH = "#E6E4DF";

// PDOK standaard hex colors, mapped onto the light palette.
const COLOR_MAP: Record<string, string> = {
  "#80BDE3": WATER,
  "#90C0E4": WATER_SHALLOW,
  "#FDF6BB": SAND,
  "#DDA1C1": HEATH,
  "#C3DBB5": PARK,
  "#E3DCE7": STREET_CASE,
  "#A4A4A4": QUIET,
  "#B2B2B2": QUIET,
  "#D1D1D1": BUILDING,
  "#E69800": ROAD_CASE,
  "#F9E11E": ROAD,
  "#FCEF84": ROAD_WARM,
  "#D1C1BE": ROAD_CASE,
  "#CCCCCC": TUNNEL_CASE,
  "#E1E1E1": TUNNEL,
  "#004DE3": WATER_LABEL,
  "#FF7F7F": LAND,
  "#FFFFBE": LAND,
};

type StyleLayer = {
  id: string;
  type: string;
  paint?: Record<string, unknown>;
  layout?: Record<string, unknown>;
};

type MapStyle = {
  layers: StyleLayer[];
  [key: string]: unknown;
};

function recolor(value: unknown): unknown {
  if (typeof value === "string") {
    return COLOR_MAP[value.toUpperCase()] ?? value;
  }
  if (Array.isArray(value)) return value.map(recolor);
  if (value && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [key, item] of Object.entries(value)) out[key] = recolor(item);
    return out;
  }
  return value;
}

const MOTORWAY_CLASSES = new Set([
  "E-weg",
  "autosnelweg",
  "autosnelweg op brug",
  "autosnelweg oprit/afrit",
]);

// Replace the color of named road classes inside a PDOK `match` expression.
function paintClasses(expr: unknown, colors: Record<string, string>): unknown {
  if (!Array.isArray(expr) || expr[0] !== "match") return expr;
  const next = expr.slice();
  for (let i = 2; i < next.length - 1; i += 2) {
    const roadClass = next[i];
    if (typeof roadClass === "string" && colors[roadClass]) {
      next[i + 1] = colors[roadClass];
    }
  }
  return next;
}

const MOTORWAY_FILL = {
  "E-weg": MOTORWAY,
  autosnelweg: MOTORWAY,
  "autosnelweg op brug": MOTORWAY,
  "autosnelweg oprit/afrit": MOTORWAY,
  "autosnelweg in tunnel": MOTORWAY_TUNNEL,
};

const MOTORWAY_EDGE = {
  "E-weg": MOTORWAY_CASE,
  autosnelweg: MOTORWAY_CASE,
  "autosnelweg op brug": MOTORWAY_CASE,
  "autosnelweg oprit/afrit": MOTORWAY_CASE,
  "autosnelweg in tunnel": MOTORWAY_TUNNEL_CASE,
};

// PDOK draws every road at a fixed pixel width. Scale with zoom, but keep
// motorways wide enough to read on the country view.
function zoomScaledWidth(expr: unknown): unknown {
  if (!Array.isArray(expr) || expr[0] !== "match") return expr;
  const scale = (factor: number, motorwayFactor: number): unknown[] => {
    const args = expr.slice(2);
    const scaled: unknown[] = [];
    for (let i = 0; i < args.length - 1; i += 2) {
      const width = args[i + 1];
      const roadClass = args[i];
      const applied =
        typeof roadClass === "string" && MOTORWAY_CLASSES.has(roadClass)
          ? motorwayFactor
          : factor;
      scaled.push(args[i], typeof width === "number" ? width * applied : width);
    }
    const fallback = args[args.length - 1];
    scaled.push(typeof fallback === "number" ? fallback * factor : fallback);
    return ["match", expr[1], ...scaled];
  };
  return [
    "interpolate",
    ["exponential", 1.5],
    ["zoom"],
    6,
    scale(0.3, 0.9),
    12,
    scale(1, 1.15),
    16,
    scale(3, 3),
  ];
}

const RAIL_LAYERS = new Set([
  "spoorbaandeellijn",
  "treinspoor",
  "metro",
  "tram",
  "metro / sneltram in tunnel",
  "metro / sneltram in tunnel 2",
]);

// Railways are a fixed 4–8px dark hatch at every zoom. Draw them as a thin
// light-gray line that only picks up the hatch when zoomed in.
function softenRailWidth(width: unknown): unknown {
  const scale = (factor: number, expr: unknown): unknown => {
    if (typeof expr === "number") return Math.max(0.4, expr * factor);
    if (!Array.isArray(expr) || expr[0] !== "match") return expr;
    const next = expr.slice();
    for (let i = 3; i < next.length; i += 2) {
      const width = next[i];
      if (typeof width === "number") next[i] = Math.max(0.4, width * factor);
    }
    const fallback = next.length - 1;
    if (typeof next[fallback] === "number" && (next.length - 3) % 2 === 0) {
      next[fallback] = Math.max(0.4, (next[fallback] as number) * factor);
    }
    return next;
  };
  return [
    "interpolate",
    ["exponential", 1.5],
    ["zoom"],
    7,
    scale(0.18, width),
    12,
    scale(0.35, width),
    16,
    scale(0.6, width),
  ];
}

function softenRailColor(color: unknown, dash: boolean): unknown {
  if (typeof color === "string") return dash ? RAIL_DASH : RAIL;
  if (!Array.isArray(color) || color[0] !== "match") return color;
  const next = color.slice();
  for (let i = 3; i < next.length; i += 2) {
    if (typeof next[i] === "string") next[i] = RAIL;
  }
  const fallback = next.length - 1;
  if (typeof next[fallback] === "string" && (next.length - 3) % 2 === 0) {
    next[fallback] = RAIL;
  }
  return next;
}

export function restylePdokStyle(style: MapStyle): MapStyle {
  const next = recolor(style) as MapStyle;
  next.layers = [
    {
      id: "background",
      type: "background",
      paint: { "background-color": LAND },
    },
    ...next.layers,
  ];

  for (const layer of next.layers) {
    if (layer.id === "Onderlegger Nederland" && layer.paint?.["fill-color"]) {
      layer.paint["fill-color"] = JSON.parse(
        JSON.stringify(layer.paint["fill-color"]).replaceAll('"#FFFFFF"', `"${LAND}"`).replaceAll('"#ffffff"', `"${LAND}"`)
      );
    }
    if (layer.id === "Gebouw" && layer.paint) {
      layer.paint["fill-outline-color"] = BUILDING_LINE;
    }
    if (layer.id === "wegdeellijn") {
      if (layer.paint?.["line-color"]) {
        layer.paint["line-color"] = paintClasses(layer.paint["line-color"], MOTORWAY_FILL);
      }
      if (layer.paint?.["line-width"]) {
        layer.paint["line-width"] = zoomScaledWidth(layer.paint["line-width"]);
      }
    }
    if (layer.id === "wegdeellijn-contour") {
      if (layer.paint?.["line-color"]) {
        layer.paint["line-color"] = paintClasses(layer.paint["line-color"], MOTORWAY_EDGE);
      }
      if (layer.paint?.["line-width"]) {
        layer.paint["line-width"] = zoomScaledWidth(layer.paint["line-width"]);
      }
    }
    if (layer.id === "wegdeelvlak" && layer.paint) {
      if (layer.paint["fill-color"]) {
        layer.paint["fill-color"] = paintClasses(layer.paint["fill-color"], MOTORWAY_FILL);
      }
      if (layer.paint["fill-outline-color"]) {
        layer.paint["fill-outline-color"] = paintClasses(
          layer.paint["fill-outline-color"],
          MOTORWAY_EDGE
        );
      }
    }
    if (RAIL_LAYERS.has(layer.id) && layer.paint) {
      const dash = layer.id !== "spoorbaandeellijn" && layer.id !== "tram";
      if (layer.paint["line-color"]) {
        layer.paint["line-color"] = softenRailColor(layer.paint["line-color"], dash);
      }
      if (layer.paint["line-width"]) {
        layer.paint["line-width"] = softenRailWidth(layer.paint["line-width"]);
      }
    }
    if (layer.id === "straatnamen") {
      layer.paint = {
        "text-color": LABEL,
        "text-halo-color": "#FFFFFF",
        "text-halo-width": 1,
      };
    }
    if (layer.id === "annotatie" && layer.paint) {
      layer.paint["text-color"] = [
        "match",
        ["get", "vistext"],
        "plaatsnamen",
        "#000000",
        "wijknamen",
        "#000000",
        "buurtnamen",
        "#000000",
        "A-wegnummers",
        "#FFFFFF",
        "N-wegnummers",
        LABEL,
        "fingerprint",
        WATER_LABEL,
        "transparent",
      ];
      layer.paint["text-halo-color"] = [
        "match",
        ["get", "vistext"],
        "A-wegnummers",
        MOTORWAY_CASE,
        "#FFFFFF",
      ];
      layer.paint["text-halo-width"] = [
        "match",
        ["get", "vistext"],
        "A-wegnummers",
        6,
        1,
      ];
    }
  }

  return next;
}

let cached: Promise<MapStyle> | undefined;

export function fetchPdokStyle(): Promise<MapStyle> {
  if (!cached) {
    cached = fetch(PDOK_STYLE_URL)
      .then((response) => {
        if (!response.ok) throw new Error(`PDOK style ${response.status}`);
        return response.json();
      })
      .then((style) => restylePdokStyle(style as MapStyle))
      .catch((error) => {
        cached = undefined;
        throw error;
      });
  }
  // MapLibre mutates the style object it is given, so each map gets its own copy.
  return cached.then((style) => JSON.parse(JSON.stringify(style)) as MapStyle);
}
