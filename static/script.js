// Mobile UI Editor - browser logic.
// The browser draws the design. Flask stores the shapes and makes exports.

// Frame sizes for the dropdown.
const FRAME_PRESETS = {
  iphone14: { width: 390, height: 844 },
  android: { width: 412, height: 915 },
};
const MIN_FRAME = 100;
const MAX_FRAME = 2000;
const MIN_SHAPE = 10;
const MIN_FONT = 6;
const MAX_FONT = 400;
const HANDLE_DIRS = ["nw", "n", "ne", "e", "se", "s", "sw", "w"];
const GRID = 4; // Snap grid in pixels.
const ZOOM_MIN = 0.25;
const ZOOM_MAX = 4;
const SESSION_KEY = "mobile-ui-editor-session";

// Labels and icons for each shape type (used in Layers and Properties).
const TYPE_LABELS = { frame: "Frame", rect: "Rectangle", circle: "Circle", text: "Text", image: "Image" };
const TYPE_ICONS = { frame: "📱", rect: "▭", circle: "◯", text: "T", image: "🖼" };

let shapes = [];       // All shapes, as Flask sends them.
let selectedIds = new Set(); // Ids of the selected shapes (multi-select).
let selectedId = null;       // Primary selection (the last one clicked).
let currentTool = "select";  // select | frame | rect | circle | text | image
let zoom = 1;
let drag = null;       // Info about the current drag (move / resize / pan).
let layerDragId = null; // Id of the Layers row being dragged.
let collapsed = new Set(); // Frame ids that are collapsed in Layers.
let recentColors = []; // Last colors used, most recent first.
let devMode = false;
let keys = new Set();  // Holds keys currently down (e.g. "Space").

// Short helper: get an element by id.
const $ = (id) => document.getElementById(id);

const workspace = $("workspace");
const canvasScroll = $("canvasScroll");
const canvasPanel = $("canvasViewport");
const layersList = $("layersList");
const presetSelect = $("preset");
const customSize = $("customSize");
const customWidth = $("customWidth");
const customHeight = $("customHeight");
const propsForm = $("propsForm");
const noSelection = $("noSelection");
const loadFile = $("loadFile");
const importFile = $("importFile");
const codePanel = $("codePanel");
const propertiesPanel = $("propertiesPanel");
const devToggle = $("devModeToggle");

// ---------------------------------------------------------------------------
// Small helpers
// ---------------------------------------------------------------------------

function clamp(value, low, high) {
  return Math.max(low, Math.min(high, value));
}

// Layer order: small z is at the back. Id breaks ties in a stable way.
function byLayer(a, b) {
  return (a.z - b.z) || (a.id - b.id);
}

function findShape(id) {
  return shapes.find((shape) => shape.id === id) || null;
}

function currentShape() {
  return findShape(selectedId);
}

// All frames, from back to front. Hidden frames are included.
function frames() {
  return shapes.filter((shape) => shape.type === "frame").sort(byLayer);
}

// All shapes inside one frame, from back to front.
function childrenOf(frameId) {
  return shapes.filter((shape) => shape.parent === frameId).sort(byLayer);
}

// Turn "#6C63FF" and opacity 50 into "rgba(108, 99, 255, 0.5)" for CSS.
function hexToRgba(hex, opacity) {
  const value = hex.replace("#", "");
  const red = parseInt(value.slice(0, 2), 16);
  const green = parseInt(value.slice(2, 4), 16);
  const blue = parseInt(value.slice(4, 6), 16);
  return `rgba(${red}, ${green}, ${blue}, ${opacity / 100})`;
}

// Accept "#6c63ff" or "6c63ff". Return "#6C63FF", or null when it is not valid.
function normalizeHex(text) {
  let hex = text.trim().toUpperCase();
  if (/^[0-9A-F]{6}$/.test(hex)) {
    hex = "#" + hex;
  }
  return /^#[0-9A-F]{6}$/.test(hex) ? hex : null;
}

// Make a safe download name, for example "screen-1".
function fileStem(name) {
  const stem = name.toLowerCase().replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "").slice(0, 40);
  return stem || "frame";
}

function setStatus(message, isError = false) {
  const status = $("status");
  status.textContent = message;
  status.classList.toggle("error", isError);
}

// Keep a color in the recent-colors row (most recent first, max 8).
function addRecentColor(color) {
  if (!color) return;
  recentColors = recentColors.filter((c) => c !== color);
  recentColors.unshift(color);
  recentColors = recentColors.slice(0, 8);
  renderRecentColors();
}

function renderRecentColors() {
  const row = $("recentColors");
  row.textContent = "";
  const label = document.createElement("span");
  label.className = "field-label";
  label.style.margin = "0";
  label.textContent = "Recent";
  row.appendChild(label);
  for (const color of recentColors) {
    const swatch = document.createElement("div");
    swatch.className = "recent-swatch";
    swatch.style.backgroundColor = color;
    swatch.title = color;
    swatch.addEventListener("click", () => {
      const shape = currentShape();
      if (!shape) return;
      const target = shape.type === "text" ? $("propTextColorHex") : $("propColorHex");
      target.value = color;
      target.dispatchEvent(new Event("change", { bubbles: false }));
    });
    row.appendChild(swatch);
  }
}

// Send JSON to Flask and return the JSON answer. Throw a clear error on failure.
async function api(url, options = {}) {
  const config = {
    ...options,
    headers: { "Content-Type": "application/json", ...(options.headers || {}) },
  };
  const response = await fetch(url, config);
  const text = await response.text();
  let data = {};
  try {
    data = text ? JSON.parse(text) : {};
  } catch {
    data = {};
  }
  if (!response.ok) {
    throw new Error(data.error || `Request failed (${response.status}).`);
  }
  return data;
}

// Start a browser download for a Blob (file data in memory).
function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

// Remember the design in localStorage so it can be restored after a reload.
function saveSession() {
  try {
    const payload = {
      shapes,
      selectedId: selectedIds.size === 1 ? selectedId : null,
    };
    localStorage.setItem(SESSION_KEY, JSON.stringify(payload));
  } catch {
    // localStorage may be blocked in some browsers; ignore silently.
  }
}

// ---------------------------------------------------------------------------
// Zoom and pan
// ---------------------------------------------------------------------------

function setZoom(next) {
  next = clamp(next, ZOOM_MIN, ZOOM_MAX);
  zoom = next;
  workspace.style.transform = `scale(${zoom})`;
  $("zoomValue").textContent = `${Math.round(zoom * 100)}%`;
  drawRulers();
}

// Zoom so the point under the client coordinates stays on screen.
function zoomTo(next, clientX, clientY) {
  const oldScrollL = canvasScroll.scrollLeft;
  const oldScrollT = canvasScroll.scrollTop;
  const rect = canvasPanel.getBoundingClientRect();
  const beforeX = (clientX - rect.left - 24 + oldScrollL) / zoom;
  const beforeY = (clientY - rect.top - 24 + oldScrollT) / zoom;
  setZoom(next);
  canvasScroll.scrollLeft = oldScrollL + beforeX * (next - zoom);
  canvasScroll.scrollTop = oldScrollT + beforeY * (next - zoom);
}

function drawRulers() {
  const scrollL = canvasScroll.scrollLeft;
  const scrollT = canvasScroll.scrollTop;
  const clientW = canvasScroll.clientWidth;
  const clientH = canvasScroll.clientHeight;

  $("rulerTop").style.transform = `translateX(${ -scrollL }px) scale(${zoom})`;
  $("rulerLeft").style.transform = `translateY(${ -scrollT }px) scale(${zoom})`;

  const startX = Math.floor(scrollL / zoom / 20) * 20;
  const endX = Math.ceil((scrollL + clientW) / zoom / 20) * 20;
  const startY = Math.floor(scrollT / zoom / 20) * 20;
  const endY = Math.ceil((scrollT + clientH) / zoom / 20) * 20;

  const topRuler = $("rulerTop");
  const leftRuler = $("rulerLeft");
  topRuler.textContent = "";
  leftRuler.textContent = "";

  for (let x = startX; x <= endX; x += 20) {
    const tick = document.createElement("div");
    tick.className = "tick";
    tick.style.left = `${x}px`;
    if (x % 100 === 0) {
      tick.classList.add("major");
      tick.textContent = x;
    }
    topRuler.appendChild(tick);
  }
  for (let y = startY; y <= endY; y += 20) {
    const tick = document.createElement("div");
    tick.className = "tick";
    tick.style.top = `${y}px`;
    if (y % 100 === 0) {
      tick.classList.add("major");
      tick.textContent = y;
    }
    leftRuler.appendChild(tick);
  }
}

// Convert screen coordinates to logical design coordinates.
function toLogical(clientX, clientY) {
  const rect = canvasPanel.getBoundingClientRect();
  const x = (clientX - rect.left - 24 + canvasScroll.scrollLeft) / zoom;
  const y = (clientY - rect.top - 24 + canvasScroll.scrollTop) / zoom;
  return { x, y };
}

// ---------------------------------------------------------------------------
// Draw the canvas
// ---------------------------------------------------------------------------

function updateWorkspaceSize() {
  let width = 1600;
  let height = 1000;
  for (const frame of frames()) {
    width = Math.max(width, frame.x + frame.width + 240);
    height = Math.max(height, frame.y + frame.height + 180);
  }
  workspace.style.width = `${width}px`;
  workspace.style.height = `${height}px`;
}

function appendHandles(el) {
  for (const dir of HANDLE_DIRS) {
    const handle = document.createElement("div");
    handle.className = `handle ${dir}`;
    handle.dataset.dir = dir;
    el.appendChild(handle);
  }
}

function buildShape(shape, layerIndex) {
  const el = document.createElement("div");
  el.className = `shape shape-${shape.type}` +
    (selectedIds.has(shape.id) ? " selected" : "") +
    (shape.locked ? " locked" : "");
  el.dataset.id = shape.id;
  el.title = shape.name;
  el.style.left = `${shape.x}px`;
  el.style.top = `${shape.y}px`;
  el.style.width = `${shape.width}px`;
  el.style.height = `${shape.height}px`;
  el.style.zIndex = layerIndex + 1;
  if (shape.rotation) el.style.transform = `rotate(${shape.rotation}deg)`;

  if (shape.type === "image") {
    el.style.backgroundColor = "#ffffff";
    el.style.backgroundImage = `url(${shape.src || ""})`;
    el.style.backgroundSize = "cover";
    el.style.backgroundPosition = "center";
    el.style.border = "1px solid var(--line)";
    el.style.overflow = "hidden";
  } else if (shape.type === "text") {
    el.style.fontSize = `${shape.font_size}px`;
    el.style.fontWeight = shape.font_weight || "normal";
    el.style.color = shape.text_color;
    el.style.opacity = shape.opacity / 100;
    el.style.textAlign = shape.text_align || "left";
    const span = document.createElement("span");
    span.className = "shape-text";
    span.textContent = shape.text;
    el.appendChild(span);
  } else if (shape.type === "circle") {
    el.style.borderRadius = "50%";
    el.style.background = hexToRgba(shape.color, shape.opacity);
  } else {
    el.style.borderRadius = `${shape.radius}px`;
    el.style.background = hexToRgba(shape.color, shape.opacity);
  }

  if (selectedIds.size === 1 && shape.id === selectedId && !shape.locked) {
    appendHandles(el);
    if (devMode && shape.css) {
      el.style.cssText += ";" + shape.css;
    }
  }
  return el;
}

function buildFrame(frame, layerIndex) {
  const el = document.createElement("div");
  el.className = "frame" +
    (selectedIds.has(frame.id) ? " selected" : "") +
    (frame.locked ? " locked" : "");
  el.dataset.id = frame.id;
  el.style.left = `${frame.x}px`;
  el.style.top = `${frame.y}px`;
  el.style.width = `${frame.width}px`;
  el.style.height = `${frame.height}px`;
  el.style.zIndex = layerIndex + 1;
  if (frame.rotation) el.style.transform = `rotate(${frame.rotation}deg)`;

  const label = document.createElement("div");
  label.className = "frame-label";
  label.textContent = `${frame.name} · ${frame.width} × ${frame.height}`;
  el.appendChild(label);

  const body = document.createElement("div");
  body.className = "frame-body";
  body.style.borderRadius = `${frame.radius}px`;
  body.style.background = hexToRgba(frame.color, frame.opacity);
  body.style.overflow = frame.clip === false ? "visible" : "hidden";
  if (frame.rotation) body.style.transform = `rotate(${frame.rotation}deg)`;

  // Shapes are inside .frame-body, so the frame clips them.
  childrenOf(frame.id)
    .filter((child) => child.visible)
    .forEach((child, index) => body.appendChild(buildShape(child, index)));
  el.appendChild(body);

  if (selectedIds.size === 1 && frame.id === selectedId && !frame.locked) {
    appendHandles(el);
    if (devMode && frame.css) {
      el.style.cssText += ";" + frame.css;
    }
  }
  return el;
}

// Draw every visible frame and shape again from the shapes list.
function render() {
  workspace.querySelectorAll(".frame").forEach((el) => el.remove());

  const visibleFrames = frames().filter((frame) => frame.visible);
  $("emptyHint").classList.toggle("hidden", frames().length > 0);
  visibleFrames.forEach((frame, index) => workspace.appendChild(buildFrame(frame, index)));

  updateWorkspaceSize();
  renderLayers();
  syncProperties();
  drawRulers();
}

function selectIds(ids) {
  selectedIds = new Set(ids);
  selectedId = ids[ids.length - 1] || null;
  render();
}

function selectShape(id) {
  selectIds([id]);
}

function clearSelection() {
  selectedIds = new Set();
  selectedId = null;
  render();
}

// Add one or more ids to the selection (Shift+click).
function toggleSelect(id) {
  const next = new Set(selectedIds);
  if (next.has(id)) next.delete(id);
  else next.add(id);
  selectIds([...next]);
}

// Change one element while dragging a slider or typing, without a full redraw.
function previewSelected() {
  const shape = currentShape();
  if (!shape) return;

  if (shape.type === "frame") {
    const frameEl = workspace.querySelector(`.frame[data-id="${shape.id}"]`);
    const body = frameEl ? frameEl.querySelector(".frame-body") : null;
    if (!body) return;
    body.style.borderRadius = `${shape.radius}px`;
    body.style.background = hexToRgba(shape.color, shape.opacity);
    body.style.overflow = shape.clip === false ? "visible" : "hidden";
    return;
  }

  const el = workspace.querySelector(`.shape[data-id="${shape.id}"]`);
  if (!el) return;

  if (shape.type === "text") {
    el.style.fontSize = `${shape.font_size}px`;
    el.style.fontWeight = shape.font_weight || "normal";
    el.style.color = shape.text_color;
    el.style.opacity = shape.opacity / 100;
    el.style.textAlign = shape.text_align || "left";
    const span = el.querySelector(".shape-text");
    if (span) span.textContent = shape.text;
  } else if (shape.type === "circle") {
    el.style.borderRadius = "50%";
    el.style.background = hexToRgba(shape.color, shape.opacity);
  } else if (shape.type === "image") {
    el.style.backgroundImage = `url(${shape.src || ""})`;
  } else {
    el.style.borderRadius = `${shape.radius}px`;
    el.style.background = hexToRgba(shape.color, shape.opacity);
  }
}

// Move or resize one element on the canvas and keep the inputs in step.
function updateGeometryElement(shape) {
  if (shape.type === "frame") {
    const frameEl = workspace.querySelector(`.frame[data-id="${shape.id}"]`);
    if (frameEl) {
      frameEl.style.left = `${shape.x}px`;
      frameEl.style.top = `${shape.y}px`;
      frameEl.style.width = `${shape.width}px`;
      frameEl.style.height = `${shape.height}px`;
      const label = frameEl.querySelector(".frame-label");
      if (label) label.textContent = `${shape.name} · ${shape.width} × ${shape.height}`;
    }
    updateWorkspaceSize();
  } else {
    const el = workspace.querySelector(`.shape[data-id="${shape.id}"]`);
    if (el) {
      el.style.left = `${shape.x}px`;
      el.style.top = `${shape.y}px`;
      el.style.width = `${shape.width}px`;
      el.style.height = `${shape.height}px`;
    }
  }

  if (selectedId === shape.id) {
    $("propX").value = shape.x;
    $("propY").value = shape.y;
    $("propW").value = shape.width;
    $("propH").value = shape.height;
  }
}

// ---------------------------------------------------------------------------
// Layers panel (real tree: frames are parents, children indented)
// ---------------------------------------------------------------------------

function renderLayers() {
  layersList.innerHTML = "";
  const allFrames = frames().slice().reverse(); // Front layer on top.

  for (const frame of allFrames) {
    layersList.appendChild(buildLayerRow(frame, false));
    if (!collapsed.has(frame.id)) {
      const children = childrenOf(frame.id).slice().reverse();
      for (const child of children) layersList.appendChild(buildLayerRow(child, true));
    }
  }
}

function buildLayerRow(shape, isChild) {
  const row = document.createElement("div");
  row.className = "layer-row" +
    (isChild ? " child" : "") +
    (selectedIds.has(shape.id) ? " selected" : "") +
    (shape.visible ? "" : " is-hidden");
  row.dataset.id = shape.id;
  row.draggable = true;

  // Collapse / expand a frame (▸ collapsed, ▾ expanded).
  if (!isChild) {
    const toggle = document.createElement("button");
    toggle.type = "button";
    toggle.className = "layer-toggle";
    toggle.textContent = collapsed.has(shape.id) ? "▸" : "▾";
    toggle.title = collapsed.has(shape.id) ? "Expand" : "Collapse";
    toggle.addEventListener("click", (event) => {
      event.stopPropagation();
      if (collapsed.has(shape.id)) collapsed.delete(shape.id);
      else collapsed.add(shape.id);
      renderLayers();
    });
    row.appendChild(toggle);
  }

  // Eye button: show or hide the item.
  const eye = document.createElement("button");
  eye.type = "button";
  eye.className = "layer-btn" + (shape.visible ? " on" : "");
  eye.textContent = "👁";
  eye.title = shape.visible ? "Hide" : "Show";
  eye.addEventListener("click", (event) => {
    event.stopPropagation();
    toggleVisible(shape);
  });

  // Lock button: stop or allow moving and resizing the item.
  const lock = document.createElement("button");
  lock.type = "button";
  lock.className = "layer-btn" + (shape.locked ? " on" : "");
  lock.textContent = "🔒";
  lock.title = shape.locked ? "Unlock" : "Lock";
  lock.addEventListener("click", (event) => {
    event.stopPropagation();
    toggleLocked(shape);
  });

  // Type icon: Frame, Rectangle, Circle, Text or Image.
  const icon = document.createElement("span");
  icon.className = "layer-icon";
  icon.textContent = TYPE_ICONS[shape.type] || "▭";
  icon.title = TYPE_LABELS[shape.type] || shape.type;

  const name = document.createElement("span");
  name.className = "layer-name";
  name.textContent = shape.name;
  name.title = shape.name;

  row.append(eye, lock, icon, name);

  // Click a row to select the item on the canvas.
  row.addEventListener("click", (event) => {
    if (event.target.closest("button, input")) return;
    if (event.shiftKey) toggleSelect(shape.id);
    else selectShape(shape.id);
  });

  // Double-click the name to rename it.
  name.addEventListener("dblclick", (event) => {
    event.stopPropagation();
    startRename(row, name, shape);
  });

  // Drag rows up or down to change layer order (only inside the same group).
  row.addEventListener("dragstart", (event) => {
    layerDragId = shape.id;
    event.dataTransfer.effectAllowed = "move";
    event.dataTransfer.setData("text/plain", String(shape.id));
    row.classList.add("dragging");
  });
  row.addEventListener("dragend", () => {
    layerDragId = null;
    row.classList.remove("dragging");
    layersList.querySelectorAll(".drop-target").forEach((el) => el.classList.remove("drop-target"));
  });
  row.addEventListener("dragover", (event) => {
    const dragged = findShape(layerDragId);
    if (!dragged || dragged.id === shape.id || dragged.parent !== shape.parent) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = "move";
    row.classList.add("drop-target");
  });
  row.addEventListener("dragleave", () => row.classList.remove("drop-target"));
  row.addEventListener("drop", (event) => {
    event.preventDefault();
    row.classList.remove("drop-target");
    dropLayer(shape.id);
  });

  return row;
}

function startRename(row, nameSpan, shape) {
  const input = document.createElement("input");
  input.type = "text";
  input.className = "layer-name-input";
  input.maxLength = 60;
  input.value = shape.name;
  row.draggable = false; // Do not start a layer drag while typing.
  nameSpan.replaceWith(input);
  input.focus();
  input.select();

  let finished = false;
  const finish = (save) => {
    if (finished) return;
    finished = true;
    const newName = input.value.trim();
    if (save && newName && newName !== shape.name) {
      renameShape(shape.id, newName);
    } else {
      renderLayers();
    }
  };

  input.addEventListener("click", (event) => event.stopPropagation());
  input.addEventListener("dblclick", (event) => event.stopPropagation());
  input.addEventListener("keydown", (event) => {
    if (event.key === "Enter") {
      event.preventDefault();
      finish(true);
    } else if (event.key === "Escape") {
      finish(false);
    }
  });
  input.addEventListener("blur", () => finish(true));
}

async function renameShape(id, name) {
  const shape = findShape(id);
  if (!shape) return;
  try {
    await api(`/api/shapes/${id}`, {
      method: "PUT",
      body: JSON.stringify({ name }),
    });
    await loadFromServer(`Renamed to ${name}.`);
  } catch (error) {
    setStatus(error.message, true);
    loadFromServer(null).catch(() => {});
  }
}

async function toggleVisible(shape) {
  try {
    const next = !shape.visible;
    await api(`/api/shapes/${shape.id}`, {
      method: "PUT",
      body: JSON.stringify({ visible: next }),
    });
    await loadFromServer(`${shape.name} is now ${next ? "visible" : "hidden"}.`);
  } catch (error) {
    setStatus(error.message, true);
  }
}

async function toggleLocked(shape) {
  try {
    const next = !shape.locked;
    await api(`/api/shapes/${shape.id}`, {
      method: "PUT",
      body: JSON.stringify({ locked: next }),
    });
    await loadFromServer(`${shape.name} is now ${next ? "locked" : "unlocked"}.`);
  } catch (error) {
    setStatus(error.message, true);
  }
}

async function dropLayer(targetId) {
  const dragged = findShape(layerDragId);
  const target = findShape(targetId);
  layerDragId = null;
  if (!dragged || !target || dragged.id === target.id) return;
  if (dragged.parent !== target.parent) return; // Only reorder inside one group.

  const group = (target.parent === null ? frames() : childrenOf(target.parent))
    .slice().reverse();
  const displayed = group.filter((item) => item.id !== dragged.id);
  const targetIndex = displayed.findIndex((item) => item.id === target.id);
  displayed.splice(targetIndex, 0, dragged);
  const backToFront = displayed.slice().reverse();
  const index = backToFront.findIndex((item) => item.id === dragged.id);

  try {
    await api(`/api/shapes/${dragged.id}/order`, {
      method: "PUT",
      body: JSON.stringify({ index }),
    });
    await loadFromServer(`${dragged.name} moved in layers.`);
  } catch (error) {
    setStatus(error.message, true);
  }
}

// ---------------------------------------------------------------------------
// Talk to Flask
// ---------------------------------------------------------------------------

// Get the latest shapes from Flask, draw them and show a message.
async function loadFromServer(message) {
  const response = await fetch("/api/shapes");
  if (!response.ok) {
    throw new Error("Could not load shapes from the server.");
  }
  shapes = await response.json();
  selectedIds.forEach((id) => { if (!findShape(id)) selectedIds.delete(id); });
  if (!findShape(selectedId)) selectedId = null;
  // If a reload happens during a drag or resize, keep the mouse values.
  if (drag) {
    const dragged = findShape(drag.id);
    if (dragged && drag.mode === "move") {
      dragged.x = drag.x;
      dragged.y = drag.y;
    } else if (dragged && drag.geom) {
      Object.assign(dragged, drag.geom);
    }
  }
  render();
  saveSession();
  if (message) {
    setStatus(message);
  }
}

// Save one property change, then reload so clamped values show correctly.
async function savePatch(patch) {
  const shape = currentShape();
  if (!shape) return;

  try {
    await api(`/api/shapes/${shape.id}`, {
      method: "PUT",
      body: JSON.stringify(patch),
    });
    await loadFromServer(`Updated ${shape.name}.`);
  } catch (error) {
    setStatus(error.message, true);
    loadFromServer(null).catch(() => {});
  }
}

// Apply the same patch to every selected shape, then reload once.
async function applyBatch(updates) {
  // updates: [{ id, patch }]
  for (const { id, patch } of updates) {
    await api(`/api/shapes/${id}`, {
      method: "PUT",
      body: JSON.stringify(patch),
    });
  }
  await loadFromServer();
}

function readSizeInput(input, fallback) {
  const value = Number(input.value);
  if (input.value.trim() === "" || !Number.isFinite(value)) {
    return fallback;
  }
  return clamp(Math.round(value), MIN_FRAME, MAX_FRAME);
}

function frameSizeFromToolbar() {
  const preset = presetSelect.value;
  if (preset !== "custom") {
    return { ...FRAME_PRESETS[preset] };
  }

  const width = readSizeInput(customWidth, 360);
  const height = readSizeInput(customHeight, 780);
  customWidth.value = width;
  customHeight.value = height;
  return { width, height };
}

// The selected frame, or the frame of the selected shape. If nothing is
// selected, use the first visible frame.
function targetFrame() {
  for (const id of selectedIds) {
    const shape = findShape(id);
    if (shape && shape.type === "frame") return shape;
  }
  const shape = currentShape();
  if (shape) {
    const parent = findShape(shape.parent);
    if (parent) return parent;
  }
  const allFrames = frames();
  return allFrames.find((frame) => frame.visible) || allFrames[0] || null;
}

// Add a Rectangle, Circle, Text or Image inside the target frame.
async function addItem(kind) {
  const frame = targetFrame();
  if (!frame) {
    setStatus(`Add a frame first, then add a ${TYPE_LABELS[kind].toLowerCase()}.`, true);
    return;
  }

  // Start a little down and right from the frame's top-left corner.
  const count = childrenOf(frame.id).length;
  const offset = (count % 8) * 24;
  let width, height;
  if (kind === "rect") {
    width = Math.min(160, frame.width); height = Math.min(100, frame.height);
  } else if (kind === "circle") {
    width = height = Math.min(120, frame.width, frame.height);
  } else {
    width = Math.min(160, frame.width); height = Math.min(40, frame.height);
  }
  const x = Math.min(offset, frame.width - width);
  const y = Math.min(offset, frame.height - height);

  try {
    const created = await api("/api/shapes", {
      method: "POST",
      body: JSON.stringify({ type: kind, parent: frame.id, x, y, width, height }),
    });
    selectIds([created.id]);
    await loadFromServer(`${created.name} added to ${frame.name}.`);
  } catch (error) {
    setStatus(error.message, true);
  }
}

// Add a frame at a position on the canvas (used by the Frame tool).
async function addFrameAt(x, y) {
  const size = frameSizeFromToolbar();
  try {
    const created = await api("/api/shapes", {
      method: "POST",
      body: JSON.stringify({ type: "frame", x, y, width: size.width, height: size.height }),
    });
    selectIds([created.id]);
    await loadFromServer(`${created.name} added.`);
    scrollToFrame(created.id);
  } catch (error) {
    setStatus(error.message, true);
  }
}

async function addFrame() {
  const size = frameSizeFromToolbar();
  try {
    const created = await api("/api/shapes", {
      method: "POST",
      body: JSON.stringify({ type: "frame", width: size.width, height: size.height }),
    });
    selectIds([created.id]);
    await loadFromServer(`${created.name} added.`);
    scrollToFrame(created.id);
  } catch (error) {
    setStatus(error.message, true);
  }
}

async function changeLayer(direction) {
  for (const id of selectedIds) {
    const shape = findShape(id);
    if (!shape) continue;
    try {
      await api(`/api/shapes/${shape.id}/${direction}`, { method: "POST" });
    } catch (error) {
      setStatus(error.message, true);
      return;
    }
  }
  await loadFromServer("Layer order changed.");
}

async function deleteSelected() {
  if (selectedIds.size === 0) return;
  const ids = [...selectedIds];

  // If a frame and its children are all selected, deleting the frame already
  // removes the children, so skip the children to avoid 404 errors.
  const deletedFrameIds = new Set();
  for (const id of ids) {
    const shape = findShape(id);
    if (shape && shape.type === "frame") deletedFrameIds.add(id);
  }

  try {
    for (const id of ids) {
      const shape = findShape(id);
      if (!shape) continue;
      if (shape.type !== "frame" && shape.parent && deletedFrameIds.has(shape.parent)) continue;
      await api(`/api/shapes/${id}`, { method: "DELETE" });
    }

    // Select a surviving parent frame of what was deleted, if any.
    let nextId = null;
    for (const id of ids) {
      const shape = shapes.find((s) => s.id === id);
      if (!shape || shape.type === "frame") continue;
      const parent = findShape(shape.parent);
      if (parent && parent.type === "frame" && !deletedFrameIds.has(parent.id)) {
        nextId = parent.id;
        break;
      }
    }
    selectedIds = new Set();
    selectedId = null;
    await loadFromServer(`${ids.length} item(s) deleted.`);
    if (nextId) selectShape(nextId);
  } catch (error) {
    setStatus(error.message, true);
    loadFromServer(null).catch(() => {});
  }
}

async function copySelected() {
  let id = null;
  if (selectedIds.size === 1) {
    id = selectedId;
  } else {
    for (const candidate of selectedIds) {
      const shape = findShape(candidate);
      if (shape) { id = candidate; break; }
    }
  }
  if (!id) {
    setStatus("Select an item to copy.");
    return;
  }
  try {
    await api(`/api/shapes/${id}/copy`, { method: "POST" });
    setStatus(`Copied ${findShape(id).name}.`);
  } catch (error) {
    setStatus(error.message, true);
  }
}

async function pasteSelected() {
  let parent = null;
  for (const id of selectedIds) {
    const shape = findShape(id);
    if (shape && shape.type === "frame") { parent = shape.id; break; }
  }
  if (parent === null) {
    const shape = currentShape();
    if (shape && shape.parent) parent = shape.parent;
  }
  if (parent === null) {
    const frame = frames()[0];
    if (frame) parent = frame.id;
  }
  if (parent === null) {
    setStatus("Add a frame first, then paste into it.");
    return;
  }
  try {
    const created = await api("/api/paste", {
      method: "POST",
      body: JSON.stringify({ parent }),
    });
    selectIds([created.id]);
    await loadFromServer(`Pasted into ${findShape(parent).name}.`);
  } catch (error) {
    setStatus(error.message, true);
  }
}

async function duplicateSelected() {
  if (!selectedId) {
    setStatus("Select an item to duplicate.");
    return;
  }
  try {
    const created = await api(`/api/duplicate/${selectedId}`, { method: "POST" });
    selectIds([created.id]);
    await loadFromServer(`${created.name} added.`);
  } catch (error) {
    setStatus(error.message, true);
  }
}

async function alignSelected(alignment) {
  const ids = [...selectedIds];
  if (ids.length < 2) {
    setStatus("Select at least two items to align.");
    return;
  }
  try {
    await api("/api/align", {
      method: "POST",
      body: JSON.stringify({ ids, alignment }),
    });
    await loadFromServer(`Aligned ${alignment}.`);
  } catch (error) {
    setStatus(error.message, true);
  }
}

async function undoCommand() {
  await api("/api/undo", { method: "POST" });
  await loadFromServer("Undid.");
}

async function redoCommand() {
  await api("/api/redo", { method: "POST" });
  await loadFromServer("Re-did.");
}

function nudge(dx, dy) {
  const updates = [];
  for (const id of selectedIds) {
    const shape = findShape(id);
    if (!shape || shape.locked) continue;
    updates.push({ id, patch: { x: shape.x + dx, y: shape.y + dy } });
  }
  if (updates.length === 0) return;
  applyBatch(updates);
}

function scrollToFrame(id) {
  const el = workspace.querySelector(`.frame[data-id="${id}"]`);
  if (el) {
    el.scrollIntoView({ block: "nearest", inline: "nearest" });
  }
}

// ---------------------------------------------------------------------------
// Properties panel
// ---------------------------------------------------------------------------

function setLimit(id, min, max) {
  const input = $(id);
  input.min = min;
  if (max === null) {
    input.removeAttribute("max");
  } else {
    input.max = max;
  }
}

function syncProperties() {
  const multi = selectedIds.size > 1;
  const shape = currentShape();
  $("colorError").classList.add("hidden");
  $("textColorError").classList.add("hidden");

  $("propsForm").classList.add("hidden");
  $("noSelection").classList.add("hidden");
  $("multiSelect").classList.add("hidden");
  $("singleSelect").classList.add("hidden");

  if (selectedIds.size === 0) {
    noSelection.classList.remove("hidden");
    return;
  }

  if (multi) {
    propsForm.classList.remove("hidden");
    multiSelect.classList.remove("hidden");
    $("multiCount").textContent = `${selectedIds.size} items selected`;
    return;
  }

  if (!shape) {
    noSelection.classList.remove("hidden");
    return;
  }

  propsForm.classList.remove("hidden");
  singleSelect.classList.remove("hidden");

  const isFrame = shape.type === "frame";
  const isText = shape.type === "text";
  const isCircle = shape.type === "circle";

  $("selectedType").textContent = TYPE_LABELS[shape.type] || shape.type;
  $("selectedName").textContent = shape.name;
  $("selectedName").title = shape.name;

  $("propX").value = shape.x;
  $("propY").value = shape.y;
  $("propW").value = shape.width;
  $("propH").value = shape.height;
  $("propRotation").value = shape.rotation;
  $("propName").value = shape.name;
  $("propRadius").value = shape.radius;
  $("propRadius").disabled = isCircle; // A circle always keeps radius 50.
  $("radiusValue").textContent = shape.radius;
  $("propOpacity").value = shape.opacity;
  $("opacityValue").textContent = `${shape.opacity}%`;
  $("propColorWheel").value = shape.color.toLowerCase();
  $("propColorHex").value = shape.color;

  $("propClip").checked = shape.clip !== false;
  $("clipValue").textContent = shape.clip === false ? "off" : "on";
  $("frameFields").classList.toggle("hidden", !isFrame);

  // Text options are shown only for a Text item.
  $("textFields").classList.toggle("hidden", !isText);
  if (isText) {
    $("propText").value = shape.text;
    $("propFontSize").value = shape.font_size;
    $("propFontWeight").value = shape.font_weight || "normal";
    $("propTextAlign").value = shape.text_align || "left";
    $("propTextColorWheel").value = shape.text_color.toLowerCase();
    $("propTextColorHex").value = shape.text_color;
  }

  // A locked item can not be moved or resized. Unlock it in Layers first.
  const locked = shape.locked;
  $("propX").disabled = locked;
  $("propY").disabled = locked;
  $("propW").disabled = locked;
  $("propH").disabled = locked;
  $("propRotation").disabled = locked;
  $("propName").disabled = locked;
  $("propRadius").disabled = isCircle || locked;
  $("propOpacity").disabled = locked;
  $("propColorWheel").disabled = locked;
  $("propColorHex").disabled = locked;
  $("propClip").disabled = locked;

  if (locked) {
    $("sizeHint").textContent = "This item is locked. Use the lock icon in Layers to unlock it.";
    return;
  }

  if (isFrame) {
    setLimit("propX", 0, null);
    setLimit("propY", 0, null);
    setLimit("propW", MIN_FRAME, MAX_FRAME);
    setLimit("propH", MIN_FRAME, MAX_FRAME);
    $("sizeHint").textContent =
      "Click the frame or its label to select it. Drag it or its white handles.";
  } else {
    const frame = findShape(shape.parent);
    const frameWidth = frame ? frame.width : MAX_FRAME;
    const frameHeight = frame ? frame.height : MAX_FRAME;
    setLimit("propX", 0, frameWidth - shape.width);
    setLimit("propY", 0, frameHeight - shape.height);
    setLimit("propW", MIN_SHAPE, frameWidth);
    setLimit("propH", MIN_SHAPE, frameHeight);
    $("sizeHint").textContent =
      `Inside ${frame ? frame.name : "its frame"}. Drag the white handles to resize. ` +
      "Hold Shift to keep the shape ratio.";
  }

  if (devMode) renderCode(shape);
}

function sendNumber(field, input) {
  if (!currentShape()) return;

  const text = input.value.trim();
  const value = Number(text);
  if (text === "" || !Number.isFinite(value)) {
    syncProperties(); // Put the old value back.
    return;
  }
  savePatch({ [field]: value });
}

// ---------------------------------------------------------------------------
// Dev mode code panel
// ---------------------------------------------------------------------------

function setDevMode(on) {
  devMode = on;
  propertiesPanel.classList.toggle("hidden", on);
  codePanel.classList.toggle("hidden", !on);
  if (!on && selectedId) renderCode(findShape(selectedId));
}

function escapeHtml(text) {
  return String(text)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function styleString(shape) {
  const parts = [
    `position: absolute`,
    `left: ${shape.x}px`,
    `top: ${shape.y}px`,
    `width: ${shape.width}px`,
    `height: ${shape.height}px`,
  ];
  if (shape.type !== "text" && shape.type !== "image") {
    parts.push(`background: ${hexToRgba(shape.color, shape.opacity)}`);
    parts.push(`border-radius: ${shape.radius}px`);
  }
  if (shape.type === "text") {
    parts.push(`font-size: ${shape.font_size}px`);
    parts.push(`font-weight: ${shape.font_weight || "normal"}`);
    parts.push(`color: ${shape.text_color}`);
    parts.push(`text-align: ${shape.text_align || "left"}`);
  }
  parts.push(`opacity: ${shape.opacity / 100}`);
  if (shape.rotation) parts.push(`transform: rotate(${shape.rotation}deg)`);
  return parts.join("; ");
}

function htmlForShape(shape) {
  let inner = "";
  if (shape.type === "text") inner = escapeHtml(shape.text || "Text");
  else if (shape.type === "image") inner = "&nbsp;";
  const cls = shape.type === "frame" ? "frame" : `shape shape-${shape.type}`;
  return `<div id="item-${shape.id}" class="${cls}" style="${styleString(shape)}">${inner}</div>`;
}

function cssForShape(shape) {
  const tag = shape.type === "frame" ? "div.frame" : `div.shape.${shape.type}`;
  const bg = shape.type === "text" || shape.type === "image" ? "transparent" : hexToRgba(shape.color, shape.opacity);
  const lines = [
    `#item-${shape.id} {`,
    `  position: absolute;`,
    `  left: ${shape.x}px;`,
    `  top: ${shape.y}px;`,
    `  width: ${shape.width}px;`,
    `  height: ${shape.height}px;`,
  ];
  if (shape.type !== "text" && shape.type !== "image") {
    lines.push(`  background: ${bg};`);
    lines.push(`  border-radius: ${shape.radius}px;`);
  }
  if (shape.type === "text") {
    lines.push(`  font-size: ${shape.font_size}px;`);
    lines.push(`  font-weight: ${shape.font_weight || "normal"};`);
    lines.push(`  color: ${shape.text_color};`);
    lines.push(`  text-align: ${shape.text_align || "left"};`);
  }
  lines.push(`  opacity: ${shape.opacity / 100};`);
  if (shape.rotation) lines.push(`  transform: rotate(${shape.rotation}deg);`);
  lines.push(`}`);
  return lines.join("\n");
}

function renderCode(shape) {
  const noSelection = $("codeNoSelection");
  const form = $("codeForm");
  if (!shape) {
    noSelection.classList.remove("hidden");
    form.classList.add("hidden");
    return;
  }
  noSelection.classList.add("hidden");
  form.classList.remove("hidden");
  $("codeHtml").textContent = htmlForShape(shape);
  $("codeCss").value = cssForShape(shape);
}

function copyCode(kind) {
  const text = kind === "html" ? $("codeHtml").textContent : $("codeCss").value;
  navigator.clipboard.writeText(text).then(() => {
    setStatus(`Copied ${kind.toUpperCase()}.`);
  }).catch(() => {
    setStatus("Copy failed.", true);
  });
}

// ---------------------------------------------------------------------------
// Select, drag and resize on the canvas
// ---------------------------------------------------------------------------

// Keep a dragged item inside the canvas (for a frame) or its frame (for a shape).
function clampPosition(shape, x, y) {
  const nextX = Math.round(x);
  const nextY = Math.round(y);

  if (shape.type === "frame") {
    return { x: Math.max(0, nextX), y: Math.max(0, nextY) };
  }

  const frame = findShape(shape.parent);
  if (!frame) return { x: nextX, y: nextY };
  return {
    x: clamp(nextX, 0, frame.width - shape.width),
    y: clamp(nextY, 0, frame.height - shape.height),
  };
}

// Work out the new box for a resize drag. Keep it inside the frame and above
// the minimum size. With Shift on, keep the original width / height ratio.
function resizeGeometry(shape, info, dx, dy, keepRatio) {
  const orig = info.orig;
  const dir = info.dir;
  const isFrame = shape.type === "frame";
  const frame = isFrame ? null : findShape(shape.parent);
  const minW = isFrame ? MIN_FRAME : MIN_SHAPE;
  const minH = isFrame ? MIN_FRAME : MIN_SHAPE;
  const maxW = isFrame ? MAX_FRAME : (frame ? frame.width : MAX_FRAME);
  const maxH = isFrame ? MAX_FRAME : (frame ? frame.height : MAX_FRAME);

  let left = orig.x;
  let right = orig.x + orig.width;
  let top = orig.y;
  let bottom = orig.y + orig.height;

  // Move the edge or edges that the handle controls.
  if (dir.includes("w")) left = orig.x + dx;
  if (dir.includes("e")) right = orig.x + orig.width + dx;
  if (dir.includes("n")) top = orig.y + dy;
  if (dir.includes("s")) bottom = orig.y + orig.height + dy;

  const horizontal = dir.includes("e") || dir.includes("w");
  const vertical = dir.includes("n") || dir.includes("s");
  const ratio = orig.height > 0 ? orig.width / orig.height : 1;

  if (keepRatio) {
    if (horizontal && vertical) {
      const wScale = (right - left) / orig.width;
      const hScale = (bottom - top) / orig.height;
      const scale = Math.abs(wScale - 1) >= Math.abs(hScale - 1) ? wScale : hScale;
      const width = Math.max(1, orig.width * scale);
      const height = Math.max(1, orig.height * scale);
      if (dir.includes("w")) left = right - width; else right = left + width;
      if (dir.includes("n")) top = bottom - height; else bottom = top + height;
    } else if (horizontal) {
      const height = (right - left) / ratio;
      if (dir.includes("n")) top = bottom - height; else bottom = top + height;
    } else if (vertical) {
      const width = (bottom - top) * ratio;
      if (dir.includes("w")) left = right - width; else right = left + width;
    }
  }

  left = Math.max(0, left);
  top = Math.max(0, top);
  if (!isFrame) {
    right = Math.min(maxW, right);
    bottom = Math.min(maxH, bottom);
  }

  if (right - left < minW) {
    if (dir.includes("w")) left = right - minW; else right = left + minW;
  }
  if (bottom - top < minH) {
    if (dir.includes("n")) top = bottom - minH; else bottom = top + minH;
  }
  if (isFrame) {
    right = Math.min(right, left + MAX_FRAME);
    bottom = Math.min(bottom, top + MAX_FRAME);
  }

  let x = Math.round(left);
  let y = Math.round(top);
  let width = Math.round(right - left);
  let height = Math.round(bottom - top);

  if (isFrame) {
    x = Math.max(0, x);
    y = Math.max(0, y);
    width = clamp(width, MIN_FRAME, MAX_FRAME);
    height = clamp(height, MIN_FRAME, MAX_FRAME);
  } else {
    width = clamp(width, MIN_SHAPE, maxW);
    height = clamp(height, MIN_SHAPE, maxH);
    x = clamp(x, 0, maxW - width);
    y = clamp(y, 0, maxH - height);
  }
  return { x, y, width, height };
}

let sizeTooltipTimer = null;

function showSizeTooltip(clientX, clientY, width, height) {
  const tip = $("sizeTooltip");
  tip.textContent = `${width} × ${height}`;
  tip.classList.remove("hidden");
  tip.style.left = `${clientX}px`;
  tip.style.top = `${clientY}px`;
  if (sizeTooltipTimer) clearTimeout(sizeTooltipTimer);
  sizeTooltipTimer = setTimeout(() => { tip.classList.add("hidden"); }, 1500);
}

function onPointerDown(event) {
  if (event.button === 1) {
    // Middle mouse button: pan.
    startPan(event);
    return;
  }
  if (event.button !== 0) return; // Left mouse button only.

  // A property input may still have focus. Leave it first, so its "change"
  // event saves the typed value before the selection moves to another shape.
  const active = document.activeElement;
  if (active && propsForm.contains(active)) {
    active.blur();
  }

  // Space + left drag: pan the canvas.
  if (keys.has(" ")) {
    startPan(event);
    return;
  }

  // A resize handle was pressed. Start a resize drag.
  const handle = event.target.closest(".handle");
  if (handle) {
    const host = handle.closest(".shape, .frame");
    if (!host) return;
    const id = Number(host.dataset.id);
    const shape = findShape(id);
    if (!shape || shape.locked) return;

    event.preventDefault();
    const dir = handle.dataset.dir; // Read it before the redraw removes the handle.
    if (selectedIds.size !== 1 || selectedId !== id) selectShape(id);
    const orig = { x: shape.x, y: shape.y, width: shape.width, height: shape.height };
    drag = {
      mode: "resize",
      id,
      dir,
      startX: event.clientX,
      startY: event.clientY,
      orig,
      geom: { ...orig },
      moved: false,
    };
    document.body.classList.add("dragging");
    return;
  }

  const shapeEl = event.target.closest(".shape");
  const frameEl = event.target.closest(".frame");

  // Clicked empty canvas.
  if (!shapeEl && !frameEl) {
    if (currentTool === "select") {
      if (selectedIds.size > 0) clearSelection();
    } else {
      // Create tools: add an item where the canvas was clicked.
      const point = toLogical(event.clientX, event.clientY);
      if (currentTool === "frame") addFrameAt(Math.round(point.x), Math.round(point.y));
      else addItem(currentTool);
    }
    return;
  }

  // A shape is found first, so a click on a rectangle selects the rectangle.
  const id = Number((shapeEl || frameEl).dataset.id);
  const shape = findShape(id);
  if (!shape) return;

  event.preventDefault();
  if (currentTool !== "select") {
    // Create tools: clicking an item selects it and switches back to Select.
    selectShape(id);
    setTool("select");
    return;
  }

  if (event.shiftKey) toggleSelect(id);
  else selectShape(id);
  if (shape.locked) return; // Selected, but it can not move.

  drag = {
    mode: "move",
    ids: [...selectedIds],
    startX: event.clientX,
    startY: event.clientY,
    origins: {},
    x: {}, y: {},
    moved: false,
  };
  for (const id of drag.ids) {
    const s = findShape(id);
    if (s) { drag.origins[id] = { x: s.x, y: s.y }; drag.x[id] = s.x; drag.y[id] = s.y; }
  }
  document.body.classList.add("dragging");
}

function startPan(event) {
  drag = {
    mode: "pan",
    startX: event.clientX,
    startY: event.clientY,
    scrollLeft: canvasScroll.scrollLeft,
    scrollTop: canvasScroll.scrollTop,
  };
  document.body.classList.add("dragging");
  event.preventDefault();
}

function onPointerMove(event) {
  if (!drag) return;

  const dx = event.clientX - drag.startX;
  const dy = event.clientY - drag.startY;
  if (!drag.moved && Math.abs(dx) < 3 && Math.abs(dy) < 3) return;
  drag.moved = true;

  const logicalDx = dx / zoom;
  const logicalDy = dy / zoom;

  if (drag.mode === "pan") {
    canvasScroll.scrollLeft = drag.scrollLeft - dx;
    canvasScroll.scrollTop = drag.scrollTop - dy;
    drawRulers();
    return;
  }

  if (drag.mode === "resize") {
    const shape = findShape(drag.id);
    if (!shape) return;
    const snap = event.altKey ? 1 : GRID;
    const sx = Math.round(logicalDx / snap) * snap;
    const sy = Math.round(logicalDy / snap) * snap;
    const geom = resizeGeometry(shape, drag, sx, sy, event.shiftKey);
    drag.geom = geom;
    Object.assign(shape, geom);
    updateGeometryElement(shape);
    showSizeTooltip(event.clientX, event.clientY, geom.width, geom.height);
    return;
  }

  // Move: every selected shape moves by the same delta, clamped individually.
  for (const id of drag.ids) {
    const shape = findShape(id);
    if (!shape) continue;
    const origin = drag.origins[id];
    const snap = event.altKey ? 1 : GRID;
    const sx = Math.round(logicalDx / snap) * snap;
    const sy = Math.round(logicalDy / snap) * snap;
    const position = clampPosition(shape, origin.x + sx, origin.y + sy);
    shape.x = drag.x[id] = position.x;
    shape.y = drag.y[id] = position.y;
    updateGeometryElement(shape);
  }
}

async function onPointerUp() {
  if (!drag) return;

  const finished = drag;
  drag = null;
  document.body.classList.remove("dragging");
  $("sizeTooltip").classList.add("hidden");
  if (sizeTooltipTimer) { clearTimeout(sizeTooltipTimer); sizeTooltipTimer = null; }
  if (!finished.moved) return;

  if (finished.mode === "pan") return;

  try {
    if (finished.mode === "resize") {
      const shape = findShape(finished.id);
      if (shape) {
        await api(`/api/shapes/${shape.id}`, {
          method: "PUT",
          body: JSON.stringify(finished.geom),
        });
        await loadFromServer(`Resized ${shape.name}.`);
      }
    } else {
      const updates = [];
      for (const id of finished.ids) {
        const shape = findShape(id);
        if (!shape) continue;
        updates.push({ id, patch: { x: shape.x, y: shape.y } });
      }
      if (updates.length > 0) {
        await applyBatch(updates);
        await loadFromServer(`Moved ${updates.length} item(s).`);
      }
    }
  } catch (error) {
    setStatus(error.message, true);
    loadFromServer(null).catch(() => {});
  }
}

function onPointerCancel() {
  if (!drag) return;
  drag = null;
  document.body.classList.remove("dragging");
  $("sizeTooltip").classList.add("hidden");
  loadFromServer(null).catch(() => {});
}

// ---------------------------------------------------------------------------
// Save, load, export and import
// ---------------------------------------------------------------------------

async function saveDesign() {
  try {
    const response = await fetch("/api/save");
    if (!response.ok) throw new Error("Could not save the design.");
    downloadBlob(await response.blob(), "design.json");
    setStatus("Design saved as design.json.");
  } catch (error) {
    setStatus(error.message, true);
  }
}

function openLoadDialog() {
  loadFile.value = ""; // Allow loading the same file again.
  loadFile.click();
}

async function loadDesignFile() {
  const file = loadFile.files[0];
  if (!file) return;

  try {
    let data;
    try {
      data = JSON.parse(await file.text());
    } catch {
      throw new Error("That file is not valid JSON.");
    }

    await api("/api/load", { method: "POST", body: JSON.stringify(data) });
    selectedIds = new Set();
    selectedId = null;
    await loadFromServer(`Loaded ${file.name}.`);
  } catch (error) {
    setStatus(error.message, true);
  }
}

async function restoreSession() {
  const stored = localStorage.getItem(SESSION_KEY);
  if (!stored) return;
  try {
    const data = JSON.parse(stored);
    await api("/api/load", { method: "POST", body: JSON.stringify(data.shapes || data) });
    selectedIds = new Set();
    selectedId = data.selectedId && findShape(data.selectedId) ? data.selectedId : null;
    await loadFromServer("Restored last session.");
  } catch (error) {
    setStatus("Could not restore the saved session.", true);
  }
  $("restoreBanner").classList.add("hidden");
}

async function exportFrame() {
  let frame = null;
  if (selectedIds.size > 0) {
    for (const id of selectedIds) {
      const shape = findShape(id);
      if (shape && shape.type === "frame") { frame = shape; break; }
    }
  }
  if (!frame) {
    const shape = currentShape();
    if (shape) frame = findShape(shape.parent);
  }
  if (!frame) {
    setStatus("Select a frame, or a shape inside it, to export.", true);
    return;
  }

  const format = $("exportFormat").value;
  const button = $("exportBtn");
  button.disabled = true;

  try {
    const response = await fetch(`/api/export/${frame.id}?format=${encodeURIComponent(format)}`);
    if (!response.ok) {
      let message = "Export failed.";
      try {
        const data = await response.json();
        message = data.error || message;
      } catch {
        // Keep the default message if the reply is not JSON.
      }
      throw new Error(message);
    }
    downloadBlob(await response.blob(), `${fileStem(frame.name)}.${format}`);
    setStatus(`${frame.name} exported as ${format === "png" ? "PNG" : "JPEG"}.`);
  } catch (error) {
    setStatus(error.message, true);
  } finally {
    button.disabled = false;
  }
}

async function exportAllFrames() {
  const allFrames = frames();
  if (allFrames.length === 0) {
    setStatus("No frames to export.", true);
    return;
  }
  const format = $("exportFormat").value;
  try {
    const blobs = await Promise.all(
      allFrames.map((frame) => fetch(`/api/export/${frame.id}?format=${format}`).then((r) => r.blob()))
    );
    blobs.forEach((blob, index) => {
      downloadBlob(blob, `${fileStem(allFrames[index].name)}.${format}`);
    });
    setStatus(`Exported ${allFrames.length} frame(s) as ${format.toUpperCase()}.`);
  } catch (error) {
    setStatus(error.message, true);
  }
}

async function exportItemScale(scale) {
  if (!selectedId) {
    setStatus("Select an item to export.");
    return;
  }
  const shape = findShape(selectedId);
  const format = $("exportFormat").value;
  try {
    const response = await fetch(`/api/export-item/${selectedId}?scale=${scale}&format=${format}`);
    if (!response.ok) throw new Error("Export failed.");
    downloadBlob(await response.blob(), `${fileStem(shape.name)}@${scale}x.${format}`);
    setStatus(`Exported ${shape.name} at ${scale}x.`);
  } catch (error) {
    setStatus(error.message, true);
  }
}

function openImportDialog() {
  importFile.value = "";
  importFile.click();
}

async function importImageFile() {
  const file = importFile.files[0];
  if (!file) return;
  const frame = targetFrame();
  if (!frame) {
    setStatus("Add a frame first, then import an image into it.", true);
    return;
  }

  try {
    const dataUrl = await new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.onerror = () => reject(new Error("Could not read the image file."));
      reader.readAsDataURL(file);
    });

    const count = childrenOf(frame.id).length;
    const offset = (count % 8) * 24;
    const width = Math.min(200, frame.width);
    const height = Math.min(140, frame.height);
    const x = Math.min(offset, frame.width - width);
    const y = Math.min(offset, frame.height - height);

    const created = await api("/api/shapes", {
      method: "POST",
      body: JSON.stringify({ type: "image", parent: frame.id, x, y, width, height, src: dataUrl }),
    });
    selectIds([created.id]);
    await loadFromServer(`Imported ${file.name} into ${frame.name}.`);
  } catch (error) {
    setStatus(error.message, true);
  }
}

// ---------------------------------------------------------------------------
// Toolbar
// ---------------------------------------------------------------------------

function setTool(tool) {
  currentTool = tool;
  for (const btn of document.querySelectorAll(".tool-btn")) {
    const active = btn.dataset.tool === tool;
    btn.classList.toggle("active", active);
  }
  setStatus(`Tool: ${TYPE_LABELS[tool] || tool.charAt(0).toUpperCase() + tool.slice(1)}`);
}

// ---------------------------------------------------------------------------
// Connect HTML controls to the functions above
// ---------------------------------------------------------------------------

function bindEvents() {
  presetSelect.addEventListener("change", () => {
    customSize.classList.toggle("hidden", presetSelect.value !== "custom");
  });

  $("addFrameBtn").addEventListener("click", addFrame);
  $("addRectBtn").addEventListener("click", () => addItem("rect"));
  $("addCircleBtn").addEventListener("click", () => addItem("circle"));
  $("addTextBtn").addEventListener("click", () => addItem("text"));
  $("saveBtn").addEventListener("click", saveDesign);
  $("loadBtn").addEventListener("click", openLoadDialog);
  loadFile.addEventListener("change", loadDesignFile);
  $("exportBtn").addEventListener("click", exportFrame);
  $("exportAllBtn").addEventListener("click", exportAllFrames);
  $("importBtn").addEventListener("click", openImportDialog);
  importFile.addEventListener("change", importImageFile);

  $("frontBtn").addEventListener("click", () => changeLayer("front"));
  $("backBtn").addEventListener("click", () => changeLayer("back"));
  $("deleteBtn").addEventListener("click", deleteSelected);
  $("deleteBtnSingle").addEventListener("click", deleteSelected);

  // Align buttons (multi-select only).
  document.querySelectorAll(".align").forEach((btn) => {
    btn.addEventListener("click", () => alignSelected(btn.dataset.align));
  });

  // The properties form must not reload the page.
  propsForm.addEventListener("submit", (event) => event.preventDefault());
  propsForm.addEventListener("keydown", (event) => {
    if (event.key === "Enter" && event.target.tagName !== "BUTTON" &&
        event.target.tagName !== "TEXTAREA") {
      event.preventDefault();
      event.target.blur(); // Leaving the input saves the new value.
    }
  });

  // X, Y, Width and Height inputs.
  const numberFields = [
    ["propX", "x"], ["propY", "y"], ["propW", "width"], ["propH", "height"],
  ];
  numberFields.forEach(([id, field]) => {
    $(id).addEventListener("change", (event) => sendNumber(field, event.target));
  });

  // Name and rotation inputs.
  $("propName").addEventListener("change", (event) => {
    if (!currentShape()) return;
    savePatch({ name: event.target.value });
  });
  $("propRotation").addEventListener("change", (event) => {
    if (!currentShape()) return;
    savePatch({ rotation: Number(event.target.value) });
  });

  // Sliders: update the preview while moving, save when the mouse is released.
  $("propRadius").addEventListener("input", (event) => {
    const shape = currentShape();
    if (!shape || shape.type === "circle") return;
    shape.radius = Number(event.target.value);
    $("radiusValue").textContent = shape.radius;
    previewSelected();
  });
  $("propRadius").addEventListener("change", (event) => {
    if (currentShape()?.type === "circle") return;
    savePatch({ radius: Number(event.target.value) });
  });

  $("propOpacity").addEventListener("input", (event) => {
    const shape = currentShape();
    if (!shape) return;
    shape.opacity = Number(event.target.value);
    $("opacityValue").textContent = `${shape.opacity}%`;
    previewSelected();
  });
  $("propOpacity").addEventListener("change", (event) => {
    savePatch({ opacity: Number(event.target.value) });
  });

  $("propClip").addEventListener("change", (event) => {
    if (!currentShape()) return;
    savePatch({ clip: event.target.checked });
  });

  // Color wheel: preview while moving, save when the picker is closed.
  $("propColorWheel").addEventListener("input", (event) => {
    const shape = currentShape();
    if (!shape) return;
    shape.color = event.target.value.toUpperCase();
    $("propColorHex").value = shape.color;
    $("colorError").classList.add("hidden");
    previewSelected();
  });
  $("propColorWheel").addEventListener("change", (event) => {
    const shape = currentShape();
    if (!shape) return;
    addRecentColor(shape.color);
    savePatch({ color: event.target.value });
  });

  // Hex text box: check the text, then save.
  $("propColorHex").addEventListener("change", (event) => {
    const shape = currentShape();
    if (!shape) return;

    const hex = normalizeHex(event.target.value);
    if (!hex) {
      $("colorError").classList.remove("hidden");
      return;
    }

    $("colorError").classList.add("hidden");
    shape.color = hex;
    $("propColorWheel").value = hex.toLowerCase();
    addRecentColor(hex);
    previewSelected();
    savePatch({ color: hex });
  });

  // Text content: preview while typing, save when the box loses focus.
  $("propText").addEventListener("input", (event) => {
    const shape = currentShape();
    if (!shape) return;
    shape.text = event.target.value;
    previewSelected();
  });
  $("propText").addEventListener("change", (event) => {
    savePatch({ text: event.target.value });
  });

  // Font size, weight and align.
  $("propFontSize").addEventListener("change", (event) => {
    const shape = currentShape();
    const value = Number(event.target.value);
    if (!shape || event.target.value.trim() === "" || !Number.isFinite(value)) {
      syncProperties();
      return;
    }
    savePatch({ font_size: clamp(Math.round(value), MIN_FONT, MAX_FONT) });
  });
  $("propFontWeight").addEventListener("change", (event) => {
    if (!currentShape()) return;
    savePatch({ font_weight: event.target.value });
  });
  $("propTextAlign").addEventListener("change", (event) => {
    if (!currentShape()) return;
    savePatch({ text_align: event.target.value });
  });

  // Text color wheel and hex box.
  $("propTextColorWheel").addEventListener("input", (event) => {
    const shape = currentShape();
    if (!shape) return;
    shape.text_color = event.target.value.toUpperCase();
    $("propTextColorHex").value = shape.text_color;
    $("textColorError").classList.add("hidden");
    previewSelected();
  });
  $("propTextColorWheel").addEventListener("change", (event) => {
    if (!currentShape()) return;
    addRecentColor(currentShape().text_color);
    savePatch({ text_color: event.target.value });
  });
  $("propTextColorHex").addEventListener("change", (event) => {
    changeTextColorHex(event.target);
  });

  // Bottom toolbar tools.
  document.querySelectorAll(".tool-btn").forEach((btn) => {
    btn.addEventListener("click", () => setTool(btn.dataset.tool));
  });
  $("zoomOutBtn").addEventListener("click", () => zoomTo(zoom / 1.25, window.innerWidth / 2, window.innerHeight / 2));
  $("zoomInBtn").addEventListener("click", () => zoomTo(zoom * 1.25, window.innerWidth / 2, window.innerHeight / 2));

  // Dev mode toggle.
  devToggle.addEventListener("change", (event) => setDevMode(event.target.checked));

  // Code panel buttons.
  $("copyHtmlBtn").addEventListener("click", () => copyCode("html"));
  $("copyCssBtn").addEventListener("click", () => copyCode("css"));
  $("applyCssBtn").addEventListener("click", () => {
    const shape = currentShape();
    if (!shape) return;
    savePatch({ css: $("codeCss").value });
  });

  // Restore last session banner.
  $("restoreBtn").addEventListener("click", restoreSession);
  $("dismissBanner").addEventListener("click", () => {
    $("restoreBanner").classList.add("hidden");
  });

  // Mouse and touch dragging on the canvas.
  canvasPanel.addEventListener("wheel", (event) => {
    if (!event.ctrlKey) return;
    event.preventDefault();
    const factor = event.deltaY > 0 ? 1 / 1.25 : 1.25;
    zoomTo(zoom * factor, event.clientX, event.clientY);
  });
  workspace.addEventListener("pointerdown", onPointerDown);
  window.addEventListener("pointermove", onPointerMove);
  window.addEventListener("pointerup", onPointerUp);
  window.addEventListener("pointercancel", onPointerCancel);
  window.addEventListener("blur", onPointerCancel);

  // Keyboard shortcuts.
  window.addEventListener("keydown", (event) => {
    keys.add(event.code);
    if (event.code === "Space" && event.target === document.body) {
      // Don't scroll the page while the canvas is the focus.
    }
    if ((event.ctrlKey || event.metaKey) && !event.altKey && !event.shiftKey) {
      if (event.key === "z") { event.preventDefault(); undoCommand(); return; }
      if (event.key === "y") { event.preventDefault(); redoCommand(); return; }
      if (event.key === "c") { event.preventDefault(); copySelected(); return; }
      if (event.key === "v") { event.preventDefault(); pasteSelected(); return; }
      if (event.key === "d") { event.preventDefault(); duplicateSelected(); return; }
    }
    if (event.key === "Delete") {
      event.preventDefault();
      deleteSelected();
      return;
    }
    const active = document.activeElement;
    const typing = active && (active.tagName === "INPUT" || active.tagName === "TEXTAREA" || active.tagName === "SELECT");
    if (!typing && selectedIds.size > 0 && event.key.startsWith("Arrow")) {
      event.preventDefault();
      const step = event.shiftKey ? 10 : 1;
      const dx = event.key === "ArrowLeft" ? -step : event.key === "ArrowRight" ? step : 0;
      const dy = event.key === "ArrowUp" ? -step : event.key === "ArrowDown" ? step : 0;
      nudge(dx, dy);
      return;
    }
    if (!typing) {
      if (event.key === "v" || event.key === "V") setTool("select");
      else if (event.key === "f" || event.key === "F") setTool("frame");
      else if (event.key === "r" || event.key === "R") setTool("rect");
      else if (event.key === "c" || event.key === "C") setTool("circle");
      else if (event.key === "t" || event.key === "T") setTool("text");
    }
  });
  window.addEventListener("keyup", (event) => {
    keys.delete(event.code);
  });
}

// Start the app.
bindEvents();
loadFromServer("Ready. Add a frame to start.").catch((error) => {
  setStatus(error.message, true);
});
// Auto-save the session to localStorage every 30 seconds.
setInterval(saveSession, 30000);
