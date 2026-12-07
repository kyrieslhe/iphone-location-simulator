import {coordinates, displayPath, lineSegments, MAX_POINTS, wrap} from "./geo.js";
import {streetStyle} from "./street-style.js";

const EMPTY = {type: "FeatureCollection", features: []};
const STREET_STYLE = "https://tiles.openfreemap.org/styles/fiord";
const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");
const STARTING_STYLE = {version: 8, sources: {}, layers: []};

const lngLat = ([lat, lon]) => [lon, lat];
const asPoint = ({lat, lng}) => [lat, wrap(lng)];
const motion = () => ({duration: reducedMotion.matches ? 0 : 630});

export class WorkspaceMap {
  constructor({center, onPoint, onDraw, onStatus}) {
    this.onPoint = onPoint;
    this.onDraw = onDraw;
    this.onStatus = onStatus;
    const {Map, ScaleControl, AttributionControl, setWorkerUrl} = globalThis.maplibregl;
    setWorkerUrl(new URL("./vendor/maplibre-gl-worker.js", location.href).href);
    this.map = new Map({
      container: "map", style: STARTING_STYLE, center: lngLat(center), zoom: 13,
      minZoom: 1, maxZoom: 20, attributionControl: false,
      renderWorldCopies: false, maxPitch: 62, dragRotate: false, touchPitch: false,
    });
    this.map.touchZoomRotate.disableRotation();
    this.map.addControl(new AttributionControl({compact: false}), "bottom-right");
    const scale = new ScaleControl({maxWidth: 92, unit: "metric"});
    this.map.addControl(scale, "bottom-left");
    document.querySelector("#map-scale").append(this.map.getContainer().querySelector(".maplibregl-ctrl-scale"));
    this.map.on("style.load", () => this.addLayers());
    this.map.on("error", () => {
      if (!this.loadingStyle) this.onStatus("部分地图数据未能载入，稍后可重试。", true);
    });
    this.map.on("webglcontextlost", () => this.onStatus("地图图形连接已中断。可重载页面或使用坐标。"));
    this.map.on("webglcontextrestored", () => this.onStatus(""));
    this.map.on("move", () => {
      document.querySelector("#center-coordinates").textContent = coordinates(this.center());
    });
    this.map.on("click", event => {
      if (!this.drawing) this.onPoint(asPoint(event.lngLat));
    });
    this.map.getCanvas().setAttribute("aria-label", "地图，可用方向键平移，使用中心点按钮选取位置");
    this.canvas = this.map.getCanvasContainer();
    this.canvas.addEventListener("pointerdown", event => this.pointerDown(event), true);
    this.canvas.addEventListener("pointermove", event => this.pointerMove(event), true);
    this.canvas.addEventListener("pointerup", event => this.pointerEnd(event), true);
    this.canvas.addEventListener("pointercancel", event => this.pointerEnd(event, true), true);
    this.canvas.addEventListener("lostpointercapture", event => this.pointerEnd(event, true), true);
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
    const rect = this.map.getCanvas().getBoundingClientRect();
    return new maplibregl.Point(event.clientX - rect.left, event.clientY - rect.top);
  }

  collectPoint(event, threshold = 5) {
    const pixel = this.pixel(event);
    const canvas = this.map.getCanvas();
    const {pixels, points} = this.stroke;
    if (points.length >= MAX_POINTS
        || Math.hypot(pixel.x - pixels.at(-1).x, pixel.y - pixels.at(-1).y) < threshold
        || pixel.x < 0 || pixel.y < 0 || pixel.x > canvas.clientWidth || pixel.y > canvas.clientHeight) return;
    pixels.push(pixel);
    points.push(asPoint(this.map.unproject(pixel)));
  }

  async loadStreetStyle() {
    if (this.loadingStyle) return;
    this.loadingStyle = true;
    this.onStatus("正在载入街道地图…");
    try {
      const response = await fetch(STREET_STYLE, {signal: AbortSignal.timeout(8000)});
      if (!response.ok) throw new Error("Map unavailable");
      this.map.setStyle(streetStyle(await response.json()), {diff: false});
      this.onStatus("");
    } catch {
      this.onStatus("街道地图暂不可用，请检查网络。", true);
    } finally {
      this.loadingStyle = false;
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
      return;
    }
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
