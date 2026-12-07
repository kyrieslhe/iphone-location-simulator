import {coordinates, exportGpx, formatDistance, formatDuration, MAX_POINTS, parseGpx,
  pathPoints, routeLength, trackAt, wrap} from "./geo.js";
import {icon} from "./icons.js";
import {WorkspaceMap} from "./map.js";

const $ = id => document.getElementById(id);
const token = document.querySelector('meta[name="session-token"]').content;
const INITIAL_POINT = [22.2793, 114.1628];
const ACTIVE = new Set(["connecting", "playing", "paused", "finished", "stopping", "restoring"]);
const PHASE = {connecting: "正在连接", paused: "已暂停", finished: "已抵达终点", stopping: "正在停止", restoring: "正在恢复定位"};
const state = {
  mode: "point", target: "preview", tool: "waypoints",
  point: INITIAL_POINT, pointName: "香港", points: [], draft: [], history: [],
  session: {phase: "idle"}, devices: [], serial: null, online: false, pending: false,
};
let workspaceMap;
let mutation = 0;

document.querySelectorAll("[data-icon]").forEach(element => icon(element, element.dataset.icon));

function text(id, value) {
  if ($(id).textContent !== value) $(id).textContent = value;
}

function disabled(ids, value) {
  for (const id of ids) $(id).disabled = value;
}

function pressed(id, condition) {
  $(id).setAttribute("aria-pressed", String(condition));
}

function message(id, value, success = false) {
  text(id, value);
  $(id).hidden = !value;
  $(id).classList.toggle("ok", success);
}

function busy() {
  return state.pending || ACTIVE.has(state.session.phase);
}

function setPoint(point, name = "地图选点") {
  state.point = point;
  state.pointName = name;
  renderEditor();
}

function setPoints(points) {
  state.history.push(state.points);
  if (state.history.length > 40) state.history.shift();
  state.points = points;
  state.draft = [];
  renderEditor();
}

function addPoints(points) {
  if (!points.length || busy()) return;
  const allowed = MAX_POINTS - state.points.length;
  if (points.length > allowed) {
    message("feedback", "一条路线最多支持 2000 个航点。");
  }
  if (allowed > 0) setPoints([...state.points, ...points.slice(0, allowed)]);
}

function currentPath() {
  return pathPoints(state.points, $("loop").checked);
}

function renderEditor() {
  const route = state.mode === "route";
  const points = [...state.points, ...state.draft].slice(0, MAX_POINTS);
  const drawing = route && state.tool === "draw" && !busy();
  $("point-panel").hidden = route;
  $("route-panel").hidden = !route;
  pressed("point-mode", !route);
  pressed("route-mode", route);
  pressed("waypoints", state.tool === "waypoints");
  pressed("draw", state.tool === "draw");
  $("map-center").hidden = !workspaceMap || !route || busy();
  text("route-hint", state.tool === "draw" ? "在地图上按住拖动绘制" : "点击地图添加航点");
  text("target-name", state.pointName);
  text("target-coordinates", coordinates(state.point));
  text("coordinate-action", route ? "添加航点" : "设为目标");
  const loop = $("loop").checked;
  const length = routeLength(points, loop);
  const timeLabel = $("duration").previousElementSibling;
  timeLabel.textContent = loop ? "用时 / 圈" : "预计用时";
  text("total-distance", formatDistance(length));
  text("point-count", String(points.length));
  const speed = $("speed").valueAsNumber;
  text("duration", length > 0 && $("speed").validity.valid ? formatDuration(length * 3.6 / speed) : "—");
  document.querySelectorAll("[data-speed]").forEach(element => {
    element.setAttribute("aria-pressed", String(Number(element.dataset.speed) === speed));
    element.disabled = busy();
  });
  workspaceMap?.setDrawing(drawing);
  workspaceMap?.setMarker("target", route ? null : state.point, state.pointName);
  workspaceMap?.setRoute(route ? pathPoints(points, loop) : []);
  renderSession();
}

function renderSession() {
  const {phase, mode, target, distance, length, laps, recoveryDevice, position} = state.session;
  const active = ACTIVE.has(phase);
  const locked = busy();
  const pointMode = state.mode === "point";
  const showingRoute = active && mode === "route";
  const selected = state.devices.find(device => device.id === state.serial);
  text("device-summary", selected?.name || "连接设备");
  $("device-dot").classList.toggle("online", Boolean(selected));
  text("connection-label", state.online ? "本地工作台" : "本地服务未连接");
  $("connection-dot").classList.toggle("online", state.online);
  pressed("preview-target", state.target === "preview");
  pressed("device-target", state.target === "device");
  disabled(["point-mode", "route-mode", "track", "speed", "speed-range", "loop", "waypoints", "import-gpx",
    "preview-target", "device-target", "coordinates-open"], locked);
  disabled(["draw", "center-point", "append-center"], locked || !workspaceMap);
  disabled(["locate", "zoom-in", "zoom-out", "globe", "streets"], !workspaceMap);
  $("undo").disabled = locked || !state.history.length;
  $("clear-route").disabled = locked || !state.points.length;
  $("export-gpx").disabled = state.points.length < 2 || state.draft.length > 0;
  $("reveal").disabled = locked || !selected?.supported || Boolean(recoveryDevice);
  $("restore").disabled = locked || !(recoveryDevice || selected?.supported);
  $("map-center").hidden = !workspaceMap || pointMode || locked;
  document.querySelectorAll("[data-speed]").forEach(element => { element.disabled = locked; });
  $("stop").hidden = !active || phase === "restoring";
  $("stop").disabled = state.pending || phase === "stopping";
  $("play").disabled = state.pending || !state.online || (active
    ? !(showingRoute && ["playing", "paused"].includes(phase))
    : ((state.target === "device" && Boolean(recoveryDevice))
      || (!pointMode && (state.points.length < 2 || routeLength(state.points, $("loop").checked) < 1 || !$("speed").validity.valid))));
  $("running").hidden = !active;
  $("progress").hidden = !showingRoute;
  $("progress").value = length ? distance / length : 0;
  const runName = target === "device" ? "正在模拟" : "正在预览";
  text("progress-status", PHASE[phase] || (phase === "playing" ? runName : ""));
  text("progress-detail", showingRoute && Number.isFinite(distance)
    ? `${formatDistance(distance)} / ${formatDistance(length)}${laps ? ` · ${laps} 圈` : ""}`
    : (phase === "playing" && position ? coordinates(position) : ""));
  const playText = phase === "paused" ? "继续" : active
    ? (phase === "playing" && showingRoute ? "暂停" : (PHASE[phase] || runName))
    : `${state.target === "preview" ? "预览" : "模拟"}${pointMode ? "定点" : "路线"}`;
  setPlayLabel(playText, phase === "playing" && showingRoute ? "pause" : "play");
  workspaceMap?.setDrawing(!locked && !pointMode && state.tool === "draw");
  workspaceMap?.setMarker("live", active && phase !== "connecting" ? position : null);
}

function setPlayLabel(label, type) {
  const button = $("play");
  const symbol = button.querySelector("i");
  if (symbol.dataset.icon !== type) {
    symbol.dataset.icon = type;
    icon(symbol, type);
  }
  if (button.lastElementChild.textContent !== label) button.lastElementChild.textContent = label;
}

async function api(path, body) {
  const headers = {"X-Simulocation-Token": token};
  const options = {headers, signal: AbortSignal.timeout(12000)};
  if (body !== undefined) {
    options.method = "POST";
    options.body = JSON.stringify(body);
    headers["Content-Type"] = "application/json";
    if (path === "reveal") options.signal = AbortSignal.timeout(28000);
  }
  const response = await fetch(`/api/${path}`, options);
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || "本地请求失败。");
  return data;
}

async function command(path, payload = {}, feedback = "feedback") {
  state.pending = true;
  mutation++;
  message(feedback, "");
  renderSession();
  try {
    state.session = await api(path, payload);
    return true;
  } catch (error) {
    message(feedback, error.message);
    return false;
  } finally {
    mutation++;
    state.pending = false;
    renderSession();
  }
}

async function poll() {
  const key = mutation;
  try {
    const session = await api("session");
    state.online = true;
    if (key === mutation && !state.pending) {
      if (session.phase === "error" && session.error !== state.session.error) {
        const error = session.error + (session.recoveryDevice ? " 重新连接后，请在 USB 设备中恢复真实定位。" : "");
        message("feedback", error);
        if ($("device-dialog").open) message("device-feedback", error);
      } else if (state.session.phase === "restoring" && session.phase === "idle") {
        message("device-feedback", "已发送恢复真实定位指令。", true);
      } else if (state.session.phase !== "idle" && session.phase === "idle") {
        message("feedback", "");
      }
      state.session = session;
    }
  } catch {
    state.online = false;
  }
  renderSession();
  setTimeout(poll, ACTIVE.has(state.session.phase) ? 500 : 1600);
}

function renderDevices(status) {
  const list = $("device-list");
  list.replaceChildren();
  if (!state.devices.length) {
    const notice = document.createElement("p");
    notice.className = "empty-list";
    notice.textContent = status || "未检测到 iPhone 或 iPad";
    list.append(notice);
    return;
  }
  for (const device of state.devices) {
    const label = document.createElement("label");
    label.className = "device-row";
    const radio = document.createElement("input");
    radio.type = "radio";
    radio.name = "device";
    radio.value = device.id;
    radio.checked = state.serial === device.id;
    radio.disabled = !device.supported || busy();
    radio.addEventListener("change", () => {
      state.serial = device.id;
      state.target = "device";
      renderSession();
    });
    const name = document.createElement("span");
    name.textContent = `${device.name} · ${device.version}${!device.supported ? "（需要 17.4+）"
      : device.paired ? "" : "（等待信任）"}`;
    label.append(radio, name);
    list.append(label);
  }
}

async function refreshDevices() {
  if ($("refresh").disabled) return;
  $("refresh").disabled = true;
  if (!state.devices.length) renderDevices("正在检查 USB 连接…");
  message("device-feedback", "");
  try {
    const {devices} = await api("devices");
    state.devices = devices;
    if (!devices.some(device => device.id === state.serial)) {
      const candidates = devices.filter(device => device.supported);
      state.serial = candidates.length === 1 ? candidates[0].id : null;
    }
    renderDevices();
  } catch (error) {
    state.devices = [];
    state.serial = null;
    renderDevices();
    message("device-feedback", error.message);
  } finally {
    $("refresh").disabled = false;
    renderSession();
  }
}

function openDevices() {
  if (!$("device-dialog").open) $("device-dialog").showModal();
  refreshDevices();
}

async function setScene(scene) {
  if (!workspaceMap) return;
  await workspaceMap.switchScene(scene);
  pressed("globe", workspaceMap.scene === "globe");
  pressed("streets", workspaceMap.scene === "streets");
}

try {
  workspaceMap = new WorkspaceMap({
    onPoint(point) {
      if (busy()) return;
      if (state.mode === "point") setPoint(point);
      else addPoints([point]);
    },
    onDraw(points, finished) {
      state.draft = finished ? [] : points;
      if (finished && points.length) addPoints(points);
      else renderEditor();
    },
    onStatus: value => message("map-error", value),
  });
} catch (error) {
  console.warn("Map initialization failed", error);
  message("map-error", "地图需要启用 WebGL。你仍可通过坐标或 GPX 设置位置。");
  document.querySelector(".map-panel").classList.add("map-unavailable");
}

$("point-mode").onclick = () => { state.mode = "point"; renderEditor(); };
$("route-mode").onclick = () => {
  state.mode = "route";
  if (workspaceMap?.map.getZoom() < 5) {
    workspaceMap.focusPoint(state.point, 13);
    setScene("streets").then(() => {
      if (state.mode === "route" && !state.points.length && !busy()) workspaceMap.focusPoint(state.point, 13);
    });
  }
  renderEditor();
};
$("waypoints").onclick = () => { state.tool = "waypoints"; renderEditor(); };
$("draw").onclick = () => { state.tool = "draw"; renderEditor(); };
$("center-point").onclick = () => { if (workspaceMap) setPoint(workspaceMap.center()); };
$("append-center").onclick = () => { if (workspaceMap) addPoints([workspaceMap.center()]); };
$("clear-route").onclick = () => setPoints([]);
$("undo").onclick = () => { state.points = state.history.pop() || []; renderEditor(); };
$("locate").onclick = () => {
  if (state.mode === "route" && state.points.length) workspaceMap?.focusRoute(state.points);
  else workspaceMap?.focusPoint(state.point, workspaceMap.scene === "globe" ? 3.5 : 15);
};
$("zoom-in").onclick = () => workspaceMap?.zoom(1);
$("zoom-out").onclick = () => workspaceMap?.zoom(-1);
$("globe").onclick = () => setScene("globe");
$("streets").onclick = () => setScene("streets");

$("speed").oninput = () => {
  if ($("speed").validity.valid) $("speed-range").value = String(Math.min(40, $("speed").valueAsNumber));
  renderEditor();
};
$("speed-range").oninput = () => { $("speed").value = $("speed-range").value; renderEditor(); };
$("loop").onchange = renderEditor;
document.querySelectorAll("[data-speed]").forEach(button => {
  button.onclick = () => { $("speed").value = button.dataset.speed; $("speed").oninput(); };
});
$("preview-target").onclick = () => { state.target = "preview"; renderSession(); };
$("device-target").onclick = () => {
  state.target = "device";
  renderSession();
  if (!state.serial) openDevices();
};

$("device-open").onclick = openDevices;
$("refresh").onclick = refreshDevices;
$("reveal").onclick = async () => {
  if (await command("reveal", {device: state.serial}, "device-feedback")) {
    message("device-feedback", "请在设备设置中检查开发者模式。", true);
  }
};
$("restore").onclick = () => command("restore", {device: state.serial}, "device-feedback");
document.querySelectorAll("[data-close]").forEach(button => {
  button.onclick = () => button.closest("dialog").close();
});
$("coordinates-open").onclick = () => {
  const [latitude, longitude] = state.mode === "route" ? workspaceMap?.center() || state.point : state.point;
  $("latitude").value = latitude.toFixed(6);
  $("longitude").value = longitude.toFixed(6);
  $("coordinates-dialog").showModal();
};
$("coordinates-form").onsubmit = event => {
  event.preventDefault();
  if (busy()) return;
  const point = [$("latitude").valueAsNumber, wrap($("longitude").valueAsNumber)];
  if (state.mode === "point") setPoint(point, "坐标目标");
  else addPoints([point]);
  workspaceMap?.focusPoint(point);
  $("coordinates-dialog").close();
};

$("track").onclick = async () => {
  const center = workspaceMap && workspaceMap.map.getZoom() >= 10 ? workspaceMap.center() : state.point;
  const points = trackAt(center);
  setPoints(points);
  await setScene("streets");
  if (state.points === points) workspaceMap?.focusRoute(points);
};
$("import-gpx").onclick = () => $("gpx-file").click();
$("gpx-file").onchange = async () => {
  const [file] = $("gpx-file").files;
  $("gpx-file").value = "";
  if (!file || busy()) return;
  try {
    if (file.size > 1024 * 1024) throw new Error("GPX 文件最大为 1 MB。");
    const points = parseGpx(await file.text());
    if (busy()) return;
    setPoints(points);
    message("feedback", "");
    workspaceMap?.focusRoute(points);
  } catch (error) {
    message("feedback", error.message);
  }
};
$("export-gpx").onclick = () => {
  let points = currentPath();
  if (points.length > MAX_POINTS) points = state.points;
  const url = URL.createObjectURL(new Blob([exportGpx(points)], {type: "application/gpx+xml"}));
  const link = document.createElement("a");
  link.href = url;
  link.download = "simulocation-route.gpx";
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
};
$("play").onclick = () => {
  if (state.session.phase === "playing") return command("pause");
  if (state.session.phase === "paused") return command("resume");
  if (state.target === "device" && !state.serial) {
    openDevices();
    return;
  }
  if (state.mode === "route" && !$("speed").reportValidity()) return;
  if (state.mode === "route") workspaceMap?.focusRoute(currentPath());
  return command("start", {
    target: state.target, device: state.serial, mode: state.mode, point: state.point,
    points: state.points, speed: $("speed").valueAsNumber, loop: $("loop").checked,
  });
};
$("stop").onclick = () => command("stop");

renderEditor();
refreshDevices();
poll();
