// Customize how the shared Fiord basemap presents Taiwan without editing source tiles.
const SOURCE = "openmaptiles";
const TAIWAN = ["any",
  ["==", ["get", "iso_a2"], "TW"],
  ["in", ["get", "name"], ["literal", ["Taiwan", "台湾", "臺灣", "台灣", "台湾省", "臺灣省", "台灣省"]]],
  ["==", ["get", "name_en"], "Taiwan"],
];
const REGION_CLASSES = ["in", ["get", "class"], ["literal", ["country", "state"]]];
const TAIWAN_BOUNDARY = ["any", ...["adm0_l", "adm0_r"].map(field =>
  ["in", ["get", field], ["literal", ["TW", "TWN", "Taiwan"]]])];

export function streetStyle(style) {
  const layers = style.layers.map(layer => {
    let excluded;
    if (layer.source === SOURCE && layer["source-layer"] === "place" && layer.type === "symbol") {
      excluded = ["all", REGION_CLASSES, TAIWAN];
    } else if (layer.source === SOURCE && layer["source-layer"] === "boundary" && layer.type === "line") {
      // The street workspace uses land boundaries and coastlines.
      excluded = ["any", ["==", ["get", "maritime"], 1],
        ["all", ["==", ["get", "admin_level"], 2], TAIWAN_BOUNDARY]];
    }
    return excluded ? {...layer, filter: ["all", layer.filter ?? true, ["!", excluded]]} : layer;
  });

  const label = {
    id: "sim-taiwan-label",
    type: "symbol",
    source: "sim-regions",
    minzoom: 3,
    maxzoom: 9,
    layout: {
      "text-field": "中国台湾",
      "text-font": ["Noto Sans Regular"],
      "text-size": ["interpolate", ["linear"], ["zoom"], 3, 10, 8, 16],
    },
    paint: {"text-color": "#d5e0ed", "text-halo-color": "#2e3a53", "text-halo-width": 1.4},
  };
  const firstPlace = layers.findIndex(layer => layer["source-layer"] === "place");
  layers.splice(firstPlace < 0 ? layers.length : firstPlace, 0, label);
  return {
    ...style,
    projection: {type: "mercator"},
    layers,
    sources: {
      ...style.sources,
      "sim-regions": {
        type: "geojson",
        data: {type: "Feature", properties: {}, geometry: {type: "Point", coordinates: [120.95, 23.55]}},
      },
    },
  };
}
