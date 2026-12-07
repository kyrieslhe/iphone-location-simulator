import {coordinates, displayPath, lineSegments, MAX_POINTS, wrap} from "./geo.js";

const EMPTY = {type: "FeatureCollection", features: []};
const HOME = [110, 24];
const STREET_STYLE = "https://tiles.openfreemap.org/styles/fiord";
const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");
const earth = {
  version: 8,
  projection: {type: "globe"},
  sky: {
    "sky-color": "#101f2d",
    "horizon-color": "#507e98",
    "fog-color": "#7398ab",
    "sky-horizon-blend": .26,
    "horizon-fog-blend": .42,
    "fog-ground-blend": .64,
    "atmosphere-blend": ["interpolate", ["linear"], ["zoom"], 1, .26, 5, 0],
  },
  sources: {
    earth: {
      type: "raster", minzoom: 0, maxzoom: 0, tileSize: 1024,
      tiles: [new URL("./earth/blue-marble.webp", location.href).href],
      attribution: '<a href="https://earthdata.nasa.gov/data/tools/gibs" target="_blank" rel="noopener">NASA Blue Marble / GIBS</a>',
    },
  },
  layers: [
    {id: "blue-marble", type: "raster", source: "earth", paint: {
      "raster-fade-duration": 0, "raster-brightness-min": .035, "raster-brightness-max": .9,
      "raster-saturation": -.15, "raster-contrast": .06,
    }},
  ],
};

const lngLat = ([lat, lon]) => [lon, lat];
const asPoint = ({lat, lng}) => [lat, wrap(lng)];
const motion = () => ({duration: reducedMotion.matches ? 0 : 630});
const globeZoom = () => innerWidth <= 700 ? .8 : 2;

export class WorkspaceMap {
  constructor({onPoint, onDraw, onStatus}) {
    this.onPoint = onPoint;
    this.onDraw = onDraw;
    this.onStatus = onStatus;
    this.scene = "globe";
    const {Map, ScaleControl, AttributionControl, setWorkerUrl} = globalThis.maplibregl;
    setWorkerUrl(new URL("./vendor/maplibre-gl-worker.js", location.href).href);
    this.map = new Map({
      container: "map", style: earth, center: HOME, zoom: globeZoom(),
      minZoom: .1, maxZoom: 20, attributionControl: false,
      renderWorldCopies: false, maxPitch: 62, dragRotate: false, touchPitch: false,
    });
    this.map.touchZoomRotate.disableRotation();
    this.map.addControl(new AttributionControl({compact: false}), "bottom-right");
    const scale = new ScaleControl({maxWidth: 92, unit: "metric"});
    this.map.addControl(scale, "bottom-left");
    document.querySelector("#map-scale").append(this.map.getContainer().querySelector(".maplibregl-ctrl-scale"));
    this.map.on("style.load", () => this.addLayers());
    this.map.on("error", () => {
      if (this.scene === "streets") this.onStatus("部分街道数据未能载入。可换回 3D 地球，或稍后重试。");
    });
    this.map.on("sourcedata", event => {
      if (this.scene === "streets" && event.sourceId === "openmaptiles" && event.isSourceLoaded) {
        this.onStatus("");
      }
    });
    this.map.on("webglcontextlost", () => this.onStatus("地图图形连接已中断。可重载页面或使用坐标。"));
    this.map.on("webglcontextrestored", () => this.onStatus(""));
    this.map.on("move", () => {
      document.querySelector("#center-coordinates").textContent = coordinates(this.center());
    });
    this.map.on("zoomend", () => this.updateScale());
    this.updateScale();
    this.map.on("click", event => {
      if (!this.drawing && this.surface(event.point)) this.onPoint(asPoint(event.lngLat));
    });
    this.map.getCanvas().setAttribute("aria-label", "地图，可用方向键平移，使用中心点按钮选取位置");
    this.canvas = this.map.getCanvasContainer();
    this.canvas.addEventListener("pointerdown", event => this.pointerDown(event), true);
    this.canvas.addEventListener("pointermove", event => this.pointerMove(event), true);
    this.canvas.addEventListener("pointerup", event => this.pointerEnd(event), true);
    this.canvas.addEventListener("pointercancel", event => this.pointerEnd(event, true), true);
    this.canvas.addEventListener("lostpointercapture", event => this.pointerEnd(event, true), true);
  }

  surface(pixel) {
    return this.map.transform.isPointOnMapSurface(pixel);
  }

  updateScale() {
    document.querySelector("#map-scale").hidden = this.scene === "globe" && this.map.getZoom() < 5;
  }

  center() {
    return asPoint(this.map.getCenter());
  }

  setDrawing(enabled) {
    if (this.drawing === enabled) return;
    const stroke = this.stroke;
    if (stroke) {
      this.stroke = null;
      this.onDraw([], false);
      if (this.canvas.hasPointerCapture(stroke.id)) this.canvas.releasePointerCapture(stroke.id);
    }
    this.drawing = enabled;
    this.map.getContainer().classList.toggle("is-drawing", enabled);
    this.map.dragPan[enabled ? "disable" : "enable"]();
    this.map.doubleClickZoom[enabled ? "disable" : "enable"]();
    this.map.touchZoomRotate[enabled ? "disable" : "enable"]();
  }

  pointerDown(event) {
    if (!this.drawing || this.stroke || !event.isPrimary || event.button !== 0) return;
    const pixel = this.pixel(event);
    if (!this.surface(pixel)) return;
    this.stroke = {id: event.pointerId, pixels: [pixel], points: [asPoint(this.map.unproject(pixel))]};
    this.canvas.setPointerCapture(event.pointerId);
    this.onDraw(this.stroke.points, false);
    event.preventDefault();
    event.stopImmediatePropagation();
  }

  pointerMove(event) {
    if (this.stroke?.id !== event.pointerId) return;
    this.collectPoint(event);
    this.onDraw(this.stroke.points, false);
    event.preventDefault();
    event.stopImmediatePropagation();
  }

  pointerEnd(event, cancelled = false) {
    if (this.stroke?.id !== event.pointerId) return;
    if (!cancelled) this.collectPoint(event, 1);
    const {points} = this.stroke;
    this.stroke = null;
    if (this.canvas.hasPointerCapture(event.pointerId)) this.canvas.releasePointerCapture(event.pointerId);
    this.onDraw(cancelled ? [] : points, true);
    event.preventDefault();
    event.stopImmediatePropagation();
  }

  pixel(event) {
    const rect = this.canvas.getBoundingClientRect();
    return new maplibregl.Point(event.clientX - rect.left, event.clientY - rect.top);
  }

  collectPoint(event, threshold = 5) {
    const pixel = this.pixel(event);
    const {pixels, points} = this.stroke;
    if (points.length >= MAX_POINTS || Math.hypot(pixel.x - pixels.at(-1).x, pixel.y - pixels.at(-1).y) < threshold
        || !this.surface(pixel)) return;
    pixels.push(pixel);
    points.push(asPoint(this.map.unproject(pixel)));
  }

  async switchScene(scene) {
    this.sceneRequest?.abort();
    if (this.scene === scene) {
      this.onStatus("");
      return;
    }
    const request = new AbortController();
    this.sceneRequest = request;
    const timeout = setTimeout(() => request.abort("timeout"), 8000);
    try {
      let style = earth;
      if (scene === "streets") {
        this.onStatus("正在载入街道地图…");
        const response = await fetch(STREET_STYLE, {signal: request.signal, cache: "force-cache"});
        if (!response.ok) throw new Error("Map unavailable");
        style = await response.json();
        style.projection = {type: "mercator"};
      }
      if (request.signal.aborted) return;
      this.scene = scene;
      this.map.setStyle(style, {diff: false});
      this.updateScale();
      if (scene === "streets" && this.map.getZoom() < 3) {
        this.map.easeTo({center: this.target ? lngLat(this.target.point) : this.map.getCenter(), zoom: 12, ...motion()});
      } else if (scene === "globe" && this.map.getZoom() > 5) {
        this.map.easeTo({zoom: globeZoom(), pitch: 0, ...motion()});
      }
      this.onStatus("");
    } catch {
      if (!request.signal.aborted || request.signal.reason === "timeout") {
        this.onStatus("街道底图暂不可用。请检查网络后重试。");
      }
    } finally {
      clearTimeout(timeout);
    }
  }

  addLayers() {
    this.map.addSource("sim-route", {type: "geojson", data: EMPTY});
    const layout = {"line-cap": "round", "line-join": "round"};
    this.map.addLayer({id: "sim-route-outline", source: "sim-route", type: "line", layout,
      paint: {"line-width": 7, "line-color": "#312b34", "line-opacity": .78}});
    this.map.addLayer({id: "sim-route-line", source: "sim-route", type: "line", layout,
      paint: {"line-width": 3.5, "line-color": "#ffa87d"}});
    this.map.addSource("sim-points", {type: "geojson", data: EMPTY});
    this.map.addLayer({id: "sim-points", source: "sim-points", type: "circle", paint: {
      "circle-radius": ["interpolate", ["linear"], ["zoom"], 3, 2, 16, 4],
      "circle-color": "#ffe5d6", "circle-stroke-color": "#765046", "circle-stroke-width": 1.5,
    }});
    this.drawFeatures();
  }

  setRoute(points) {
    const path = displayPath(points).map(lngLat);
    const lines = lineSegments(path);
    this.routeData = lines.length ? {
      type: "Feature", properties: {}, geometry: {type: "MultiLineString", coordinates: lines},
    } : EMPTY;
    const vertices = points.length > 24 ? [points[0], points.at(-1)] : points;
    this.pointData = {type: "FeatureCollection", features: vertices.map(point => ({
      type: "Feature", properties: {}, geometry: {type: "Point", coordinates: lngLat(point)},
    }))};
    this.drawFeatures();
  }

  drawFeatures() {
    this.map.getSource("sim-route")?.setData(this.routeData || EMPTY);
    this.map.getSource("sim-points")?.setData(this.pointData || EMPTY);
  }

  setMarker(kind, point, label = "") {
    this.markers ??= {};
    let marker = this.markers[kind];
    if (!point) {
      marker?.remove();
      delete this.markers[kind];
      if (kind === "target") this.target = null;
      return;
    }
    if (kind === "target") this.target = {point, label};
    if (!marker) {
      const element = document.createElement("div");
      element.className = `map-pin pin-${kind}`;
      element.setAttribute("aria-hidden", "true");
      const text = document.createElement("span");
      text.className = "pin-label";
      element.append(text);
      marker = new maplibregl.Marker({element, opacityWhenCovered: "0"})
        .setLngLat(lngLat(point)).addTo(this.map);
      this.markers[kind] = marker;
    }
    const text = marker.getElement().firstElementChild;
    text.textContent = label;
    text.hidden = !label;
    marker.setLngLat(lngLat(point));
  }

  focusPoint(point, zoom = 13) {
    this.map.easeTo({center: lngLat(point), zoom, ...motion()});
  }

  focusRoute(points) {
    if (!points.length) return;
    if (points.length === 1) {
      this.focusPoint(points[0]);
      return;
    }
    let lon = points[0][1];
    const bounds = new maplibregl.LngLatBounds(lngLat(points[0]), lngLat(points[0]));
    for (const [lat, lng] of displayPath(points).slice(1)) {
      lon += wrap(lng - lon);
      bounds.extend([lon, lat]);
    }
    this.map.fitBounds(bounds, {padding: 72, maxZoom: 17, ...motion()});
  }

  zoom(delta) {
    this.map.zoomTo(this.map.getZoom() + delta, motion());
  }
}
