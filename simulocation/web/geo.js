export const MAX_POINTS = 2000;
const R = 6371008.8;
const rad = Math.PI / 180;
export const wrap = value => ((value + 180) % 360 + 360) % 360 - 180;

export function distance(a, b) {
  const lat = Math.sin((b[0] - a[0]) * rad / 2);
  const lon = Math.sin((b[1] - a[1]) * rad / 2);
  const value = lat * lat + Math.cos(a[0] * rad) * Math.cos(b[0] * rad) * lon * lon;
  return 2 * R * Math.asin(Math.sqrt(Math.max(0, Math.min(1, value))));
}

export function destination([lat, lon], bearing, meters) {
  lat *= rad;
  lon *= rad;
  const angle = meters / R;
  const nextLat = Math.asin(Math.max(-1, Math.min(1, Math.sin(lat) * Math.cos(angle) + Math.cos(lat) * Math.sin(angle) * Math.cos(bearing))));
  const nextLon = lon + Math.atan2(Math.sin(bearing) * Math.sin(angle) * Math.cos(lat), Math.cos(angle) - Math.sin(lat) * Math.sin(nextLat));
  return [nextLat / rad, wrap(nextLon / rad)];
}

export function trackAt(center) {
  const straight = 84.39;
  const radius = (400 - 2 * straight) / (2 * Math.PI);
  const points = [];
  for (const [offset, angle] of [[straight / 2, -Math.PI / 2], [-straight / 2, Math.PI / 2]]) {
    for (let step = 0; step <= 24; step++) {
      const heading = angle + step * Math.PI / 24;
      const x = offset + Math.cos(heading) * radius;
      const y = Math.sin(heading) * radius;
      points.push(destination(center, Math.atan2(x, y), Math.hypot(x, y)));
    }
  }
  return [...points, points[0]];
}

export function pathPoints(points, loop) {
  return loop && points.length > 1 ? [...points, points[0]] : points;
}

export function routeLength(points, loop) {
  const path = pathPoints(points, loop);
  return path.reduce((total, point, index) => index ? total + distance(path[index - 1], point) : 0, 0);
}

export function displayPath(points) {
  const result = [];
  for (const [index, end] of points.entries()) {
    if (index) {
      const start = points[index - 1];
      const length = distance(start, end);
      const count = Math.ceil(length / 300000);
      if (count > 1) {
        const lat1 = start[0] * rad;
        const lat2 = end[0] * rad;
        const lon = (end[1] - start[1]) * rad;
        const bearing = Math.atan2(Math.sin(lon) * Math.cos(lat2),
          Math.cos(lat1) * Math.sin(lat2) - Math.sin(lat1) * Math.cos(lat2) * Math.cos(lon));
        for (let step = 1; step < count; step++) {
          const [lat, lng] = destination(start, bearing, length * step / count);
          result.push([lat, lng]);
        }
      }
    }
    result.push(end);
  }
  return result;
}

export function lineSegments(points) {
  if (points.length < 2) return [];
  const lines = [];
  let line = [points[0]];
  for (const [lon, lat] of points.slice(1)) {
    const [previousLon, previousLat] = line.at(-1);
    if (Math.abs(lon - previousLon) > 180) {
      const edge = previousLon > 0 ? 180 : -180;
      const adjusted = previousLon + wrap(lon - previousLon);
      const edgeLat = adjusted === previousLon ? previousLat
        : previousLat + (lat - previousLat) * (edge - previousLon) / (adjusted - previousLon);
      line.push([edge, edgeLat]);
      lines.push(line);
      line = [[-edge, edgeLat]];
    }
    line.push([lon, lat]);
  }
  lines.push(line);
  return lines;
}

export function parseGpx(xml) {
  const doc = new DOMParser().parseFromString(xml, "application/xml");
  if (doc.querySelector("parsererror") || doc.documentElement?.localName !== "gpx") {
    throw new Error("请选择有效的 GPX 文件。");
  }
  const segments = [...doc.getElementsByTagNameNS("*", "trkseg")].map(segment => [...segment.children]
    .filter(node => node.localName === "trkpt")).filter(segment => segment.length);
  const routes = [...doc.getElementsByTagNameNS("*", "rte")].map(route => [...route.children]
    .filter(node => node.localName === "rtept")).filter(route => route.length);
  const paths = [...segments, ...routes];
  if (paths.length !== 1 || paths[0].length < 2 || paths[0].length > MAX_POINTS) {
    throw new Error("GPX 须包含一条连续轨迹或路线，航点数为 2–2000。");
  }
  return paths[0].map(node => {
    const values = [node.getAttribute("lat"), node.getAttribute("lon")];
    const [lat, lon] = values.map(Number);
    if (values.some(value => !value?.trim()) || !Number.isFinite(lat) || !Number.isFinite(lon)
        || Math.abs(lat) > 90 || Math.abs(lon) > 180) {
      throw new Error("GPX 文件包含无效坐标。");
    }
    return [lat, wrap(lon)];
  });
}

export function exportGpx(points) {
  const rows = points.map(([lat, lon]) => `      <trkpt lat="${lat}" lon="${lon}"/>`);
  return ['<?xml version="1.0" encoding="UTF-8"?>',
    '<gpx version="1.1" creator="Simulocation" xmlns="http://www.topografix.com/GPX/1/1">',
    '  <trk><name>Simulocation</name><trkseg>', ...rows, '  </trkseg></trk>', '</gpx>'].join('\n');
}

export function formatCoordinate(value, axis) {
  const direction = axis === 0 ? (value < 0 ? "S" : "N") : (value < 0 ? "W" : "E");
  return `${Math.abs(value).toFixed(4)}° ${direction}`;
}

export function coordinates(point) {
  return point.map(formatCoordinate).join("  ");
}

export function formatDistance(value) {
  return value >= 1000 ? `${(value / 1000).toFixed(2)} km` : `${Math.round(value)} m`;
}

export function formatDuration(value) {
  const rounded = Math.ceil(value);
  if (rounded >= 3600) return `${Math.floor(rounded / 3600)}h ${Math.floor(rounded / 60) % 60}m`;
  if (rounded >= 60) return `${Math.floor(rounded / 60)}m ${rounded % 60}s`;
  return `${rounded}s`;
}
