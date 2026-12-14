// @ts-nocheck
import * as React from "react";
import maplibregl from "maplibre-gl";
// import {
//   setMapExtent,
//   setMapZoom,
//   setMapVisibleFeatures,
//   setSelectedParkingId
// } from "~/store/mapSlice";

// import { AppState } from "~/store/store";

// Import utils
// import { getParkingColor } from "~/utils/theme";
// import { getParkingMarker, isPointInsidePolygon } from "~/utils/map/index";
import { createEditGeoJson } from "~/utils/map/geojson";
import { parseLatLng, toMapCenter } from "~/utils/map/coordinates";
// import { parkingTypes } from "~/utils/parkings";

// Import the mapbox-gl styles so that the map is displayed correctly
import "maplibre-gl/dist/maplibre-gl.css";
// Import map styles
import { fetchPdokStyle, pdokAttribution } from "../../mapStyles/pdok";
import { COLORMATCHFORPARKINGTYPE } from "~/utils/theme";

function ParkingEditLocation({
  parkingCoords,
  centerCoords,
  fallbackCoords,
  onPan,
  initialZoom = 16,
}): React.ReactElement<{
  parkingCoords: string;
  centerCoords: string | undefined;
  fallbackCoords?: string;
  onPan: Function<{ lat: number; lng: number }>;
}> {
  // this is where the map instance will be stored after initialization
  const [stateMap, setStateMap] = React.useState<maplibregl.Map>();

  // React ref to store a reference to the DOM node that will be used
  // as a required parameter `container` when initializing the mapbox-gl
  // will contain `null` by default
  const mapNode = React.useRef(null);
  const acceptUserPan = React.useRef(false);

  React.useEffect(() => {
    const node = mapNode.current;

    // if the window object is not found, that means
    // the component is rendered on the server
    // or the dom node is not initialized, then return early
    if (typeof window === "undefined" || node === null) return;

    // If stateMap already exists: Stop, as the map is already initiated
    if (stateMap) return;

    acceptUserPan.current = false;
    // Stored stalling coords if usable; otherwise the data-eigenaar / Utrecht viewport.
    const stored = parseLatLng(centerCoords) ? centerCoords : parkingCoords;
    const fallback = parseLatLng(fallbackCoords) ?? undefined;
    const center = toMapCenter(stored, fallback);

    // otherwise, create a map instance
    let mapboxMap: maplibregl.Map | undefined;
    let cancelled = false;
    fetchPdokStyle().then((style) => {
      if (cancelled) return;
      mapboxMap = new maplibregl.Map({
        container: node,
        style,
        customAttribution: pdokAttribution,
        center,
        zoom: initialZoom,
        // Disable map rotation
        dragRotate: false,
        // Disable rotation through touch gestures
        // touchZoomRotate: false,
        // Disable rotation through keyboard
        keyboard: false,
      });

      mapboxMap.on("load", () => onMapLoaded(mapboxMap));
      mapboxMap.on("dragstart", () => {
        acceptUserPan.current = true;
      });
      mapboxMap.on("move", () => {
        if (onPan && acceptUserPan.current) {
          const lng = mapboxMap.getCenter().lng;
          const lat = mapboxMap.getCenter().lat;
          onPan(lat, lng);
        }

        // Prevent rotation by resetting bearing to 0 on any movement
        if (mapboxMap.getBearing() !== 0) {
          mapboxMap.setBearing(0);
        }
      });
      mapboxMap.on('styleimagemissing', (e) => {
        mapboxMap.addImage(e.id, { width: 0, height: 0, data: new Uint8Array(0) });
      });
    }).catch((error) => console.warn("PDOK style failed to load", error));

    // Function that executes if component unloads:
    return () => {
      cancelled = true;
      mapboxMap?.remove();
    };
  }, []);

  // If 'centerCoords' variable changes: recenter map to new coordinates'
  React.useEffect(() => {
    const latlng = parseLatLng(centerCoords);
    if (!stateMap || latlng === undefined) return;

    stateMap.setCenter([latlng.lng, latlng.lat]);
  }, [centerCoords, stateMap]);

  // If 'parkingCoors' variable changes: Update source data
  React.useEffect(() => {
    if (!stateMap || stateMap === undefined) return;
    if (!stateMap.getSource) return;

    // Create geojson
    const geojson: any = createEditGeoJson(parkingCoords);

    // Add or update fietsenstallingen data
    const source: maplibregl.GeoJSONSource = stateMap.getSource(
      "fietsenstallingen"
    ) as maplibregl.GeoJSONSource;
    if (source) {
      source.setData(geojson);
    } else {
      stateMap.addSource("fietsenstallingen", {
        type: "geojson",
        data: geojson,
      });
    }

    // Add markers layer
    if (!stateMap.getLayer("fietsenstallingen-markers")) {
      stateMap.addLayer({
        id: "fietsenstallingen-markers",
        source: "fietsenstallingen",
        type: "circle",
        filter: ["all"],
        paint: COLORMATCHFORPARKINGTYPE,
      });

      // Highlight one and only active marker
      highlighMarker(stateMap, -1);
    }
  }, [stateMap, parkingCoords]);

  // Function that's called if map is loaded
  const onMapLoaded = (mapboxMap) => {
    // Save map as local variabele
    setStateMap(mapboxMap);
    // Disable drag and zoom handlers.
    // mapboxMap.scrollZoom.disable();
    // Disable rotation completely
    mapboxMap.dragRotate.disable();
    // Ensure bearing is always 0 (no rotation)
    mapboxMap.setBearing(0);
  };

  const highlighMarker = (map: any, id: string) => {
    map.setPaintProperty("fietsenstallingen-markers", "circle-radius", [
      "case",
      ["==", ["get", "id"], id],
      10,
      5,
    ]);
    map.setPaintProperty("fietsenstallingen-markers", "circle-stroke-width", [
      "case",
      ["==", ["get", "id"], id],
      3,
      4,
    ]);
  };

  const cursorStyle = {
    position: "absolute",
    top: "50%",
    left: "50%",
    width: "20px",
    height: "20px",
    background: "red",
    borderRadius: "50%",
    transform: "translate(-50%, -50%)",
    pointerEvents: "none",
    zIndex: 1,
  };

  const locationMissing = parseLatLng(parkingCoords) === undefined;

  return (
    <div
      ref={mapNode}
      className="rounded-3xl shadow"
      style={{ width: "100%", height: "696px", position: "relative" }}
    >
      <div className="map-cursor" style={cursorStyle}></div>
      {locationMissing && (
        <div
          className="absolute left-3 right-3 top-3 z-10 rounded-lg bg-white/95 px-3 py-2 text-sm shadow"
          style={{ pointerEvents: "none" }}
        >
          Deze stalling heeft geen geldige locatie. Versleep de kaart naar de juiste plek.
        </div>
      )}
    </div>
  );
}

export default ParkingEditLocation;
