// Mobile UI Editor - browser logic.
// The browser draws the design. Flask stores the shapes and makes exports.

// Frame sizes for the dropdown.
// Keep this in sync with FRAME_PRESETS in brain.py.
const FRAME_PRESETS = {
  iphone14:   { label: "iPhone 14 / 15",   width: 390,  height: 844,  group: "iPhone" },
  iphone14p:  { label: "iPhone 14 Pro Max", width: 430,  height: 932,  group: "iPhone" },
  iphonese:   { label: "iPhone SE",         width: 375,  height: 667,  group: "iPhone" },
  pixel7:     { label: "Pixel 7",           width: 412,  height: 915,  group: "Android" },
  galaxys23:  { label: "Samsung Galaxy S23",width: 360,  height: 780,  group: "Android" },
  ipad:       { label: "Tablet (iPad)",     width: 768,  height: 1024, group: "Tablet" },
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
let layerSearchFilter = ""; // Filters the layers list by name.
let devMode = false;
let keys = new Set();  // Holds keys currently down (e.g. "Space").
let marquee = null;    // { startX, startY, el } for marquee selection.
const SMART_GUIDE_THRESHOLD = 4; // px
let rulersVisible = false;  // Rulers are hidden by default.
// Layout grid state.
let gridOverlay = null;     // The grid overlay element (created lazily).
let gridLines = [];         // Individual grid line elements.

// Short helper: get an element by id.
const $ = (id) => document.getElementById(id);

const workspace = $("workspace");
const canvasScroll = $("canvasScroll");
const canvasPanel = $("canvasViewport");
const layersList = $("layersList");
const layerSearch = $("layerSearch");
const presetSelect = $("preset");
const fileNameInput = $("fileName");
let fileName = "Untitled";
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
const darkModeToggle = $("darkModeToggle");
let darkMode = false;
const shortcutHelp = $("shortcutHelp");
const gridToggle = $("gridToggle");
const constraintHInput = $("propConstraintH");
const constraintVInput = $("propConstraintV");
const propMinW = $("propMinW");
const propMinH = $("propMinH");
const propMaxW = $("propMaxW");
const propMaxH = $("propMaxH");
let colorVariables = [];  // List of {id, name, value} color variables
const variableSelect = $("variableSelect");
const manageVarsBtn = $("manageVarsBtn");
const propColorVar = $("propColorVar");

// Icon rail and panel references.
const iconRail = $("iconRail");
const layersSection = $("layersSection");
const assetsPanel = $("assetsPanel");
const variablesPanel = $("variablesPanel");

// Page background controls (shown when nothing is selected).
const noSelectionProps = $("noSelectionProps");
const propBgColorSwatch = $("propBgColorSwatch");
const propBgColorHex = $("propBgColorHex");
const propBgOpacity = $("propBgOpacity");
const bgOpacityValue = $("bgOpacityValue");

// Export section controls.
const propExportFormat = $("propExportFormat");
const propExportScale = $("propExportScale");
const propExportSuffix = $("propExportSuffix");
const exportSelectedBtn = $("exportSelectedBtn");

// Component controls.
const createComponentBtn = $("createComponentBtn");

// Auto Layout controls.
const propAutoLayout = $("propAutoLayout");
const autoLayoutValue = $("autoLayoutValue");
const autoLayoutFields = $("autoLayoutFields");
const propAutoLayoutDirection = $("propAutoLayoutDirection");
const propAutoLayoutGap = $("propAutoLayoutGap");
const propAutoLayoutAlign = $("propAutoLayoutAlign");
const propAutoLayoutPaddingTop = $("propAutoLayoutPaddingTop");
const propAutoLayoutPaddingRight = $("propAutoLayoutPaddingRight");
const propAutoLayoutPaddingBottom = $("propAutoLayoutPaddingBottom");
const propAutoLayoutPaddingLeft = $("propAutoLayoutPaddingLeft");
const propAutoLayoutResizingH = $("propAutoLayoutResizingH");
const propAutoLayoutResizingV = $("propAutoLayoutResizingV");

// Appearance controls.
const propBlendMode = $("propBlendMode");
const propVisible = $("propVisible");
const visibilityValue = $("visibilityValue");
const propLinkCorners = $("propLinkCorners");

// Fill controls.
const propFillType = $("propFillType");

// Stroke controls.
const propStrokePosition = $("propStrokePosition");
const propStrokeStyle = $("propStrokeStyle");
const propStrokeTop = $("propStrokeTop");
const propStrokeRight = $("propStrokeRight");
const propStrokeBottom = $("propStrokeBottom");
const propStrokeLeft = $("propStrokeLeft");

// Effects controls.
const propInnerShadow = $("propInnerShadow");
const innerShadowValue = $("innerShadowValue");
const propLayerBlur = $("propLayerBlur");
const layerBlurValue = $("layerBlurValue");
const propBackgroundBlur = $("propBackgroundBlur");
const backgroundBlurValue = $("backgroundBlurValue");

// Text controls.
const propFontFamily = $("propFontFamily");
const propLineHeight = $("propLineHeight");
const propLetterSpacing = $("propLetterSpacing");
const propTextCase = $("propTextCase");
const propTextDecoration = $("propTextDecoration");
const propTextResizing = $("propTextResizing");
const propMaxLines = $("propMaxLines");

// Current active panel in the icon rail.
let activePanel = "layers";
let pageBgColor = "#1e1e1e"; // Default canvas background color (dark canvas).
let pageBgOpacity = 100;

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
  if (!row) return;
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
    setStatus("Saved.");
    setTimeout(() => {
      const status = $("status");
      if (status.textContent === "Saved.") status.textContent = "Ready.";
    }, 1500);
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
  // Scale the dot grid with zoom so it always looks subtle.
  const gridSize = 20 * zoom;
  canvasScroll.style.backgroundSize = `${gridSize}px ${gridSize}px`;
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

// Zoom so all frames fit in the viewport with some padding.
function zoomFit() {
  const allFrames = frames();
  if (allFrames.length === 0) {
    setZoom(1);
    return;
  }
  const rect = canvasPanel.getBoundingClientRect();
  const availW = rect.width - 48; // room for rulers
  const availH = rect.height - 48;
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const frame of allFrames) {
    minX = Math.min(minX, frame.x);
    minY = Math.min(minY, frame.y);
    maxX = Math.max(maxX, frame.x + frame.width);
    maxY = Math.max(maxY, frame.y + frame.height);
  }
  const contentW = maxX - minX + 80; // padding
  const contentH = maxY - minY + 80;
  let fitZoom = Math.min(availW / contentW, availH / contentH);
  fitZoom = clamp(fitZoom, ZOOM_MIN, ZOOM_MAX);
  // Center the content after fitting.
  setZoom(fitZoom);
  const contentCx = (minX + maxX) / 2;
  const contentCy = (minY + maxY) / 2;
  const viewCx = (contentW) / 2;
  const viewCy = (contentH) / 2;
  canvasScroll.scrollLeft = contentCx * zoom - viewCx * zoom + 24;
  canvasScroll.scrollTop = contentCy * zoom - viewCy * zoom + 24;
  drawRulers();
}

// Convert screen coordinates to logical design coordinates.
// The canvas fills the panel (rulers hidden by default), so no ruler offset.
function toLogical(clientX, clientY) {
  const rect = canvasPanel.getBoundingClientRect();
  const x = (clientX - rect.left + canvasScroll.scrollLeft) / zoom;
  const y = (clientY - rect.top + canvasScroll.scrollTop) / zoom;
  return { x, y };
}

// ---------------------------------------------------------------------------
// Layout grid (drawn over the selected frame only)
// ---------------------------------------------------------------------------

// Ensure the grid overlay element exists.
function ensureGridOverlay() {
  if (!gridOverlay) {
    gridOverlay = document.createElement("div");
    gridOverlay.className = "grid-overlay";
    workspace.appendChild(gridOverlay);
  }
  return gridOverlay;
}

function clearGridLines() {
  for (const line of gridLines) {
    line.remove();
  }
  gridLines = [];
}

function addGridLine(parent, x, y, w, h, isVertical) {
  const line = document.createElement("div");
  line.className = isVertical ? "grid-line-v" : "grid-line-h";
  line.style.left = `${x}px`;
  line.style.top = `${y}px`;
  line.style.width = `${w}px`;
  line.style.height = `${h}px`;
  line.style.display = "block";
  parent.appendChild(line);
  gridLines.push(line);
}

// Draw grid lines over the given frame, based on its saved grid settings.
function drawGrid(frame) {
  clearGridLines();
  ensureGridOverlay();
  if (!frame || !frame.grid_enabled) {
    gridOverlay.style.display = "none";
    return;
  }

  const g = frame;
  const w = frame.width;
  const h = frame.height;

  if (g.grid_type === "columns") {
    const cols = Math.max(1, g.grid_columns || 4);
    const gutter = g.grid_gutter || 20;
    const margin = g.grid_margin || 20;
    const available = w - 2 * margin;
    if (available > 0 && cols > 1) {
      const colW = available / cols;
      for (let i = 1; i < cols; i++) {
        const x = margin + i * colW;
        addGridLine(gridOverlay, x, 0, 1, h, true);
      }
    }
  } else if (g.grid_type === "rows") {
    const rows = Math.max(1, g.grid_rows || 4);
    const gutter = g.grid_gutter || 20;
    const margin = g.grid_margin || 20;
    const available = h - 2 * margin;
    if (available > 0 && rows > 1) {
      const rowH = available / rows;
      for (let i = 1; i < rows; i++) {
        const y = margin + i * rowH;
        addGridLine(gridOverlay, 0, y, w, 1, false);
      }
    }
  } else if (g.grid_type === "pixel") {
    const size = Math.max(1, g.grid_pixel_size || 4);
    for (let x = size; x < w; x += size) {
      addGridLine(gridOverlay, x, 0, 1, h, true);
    }
    for (let y = size; y < h; y += size) {
      addGridLine(gridOverlay, 0, y, w, 1, false);
    }
  }

  gridOverlay.style.left = `${frame.x}px`;
  gridOverlay.style.top = `${frame.y}px`;
  gridOverlay.style.width = `${w}px`;
  gridOverlay.style.height = `${h}px`;
  gridOverlay.style.display = "block";
}

// Hide the grid overlay.
function hideGrid() {
  clearGridLines();
  if (gridOverlay) {
    gridOverlay.style.display = "none";
  }
}

// Snap a value to the grid based on the frame's settings.
function snapToGrid(value, frame, isHorizontal) {
  if (!frame || !frame.grid_enabled) return Math.round(value);
  const g = frame;
  const size = isHorizontal ? g.grid_pixel_size : g.grid_pixel_size;
  if (g.grid_type === "pixel") {
    return Math.round(value / size) * size;
  }
  // For columns/rows, snap to the pixel size as a fallback.
  return Math.round(value / size) * size;
}

// Toggle the grid checkbox from the top bar.
function toggleGrid() {
  const enabled = gridToggle.checked;
  const shape = currentShape();
  if (!shape || shape.type !== "frame") {
    gridToggle.checked = !enabled;
    setStatus("Select a frame to enable the grid.", true);
    return;
  }
  savePatch({ grid_enabled: enabled });
}

// Toggle dark mode.
async function toggleDarkMode() {
  darkMode = darkModeToggle.checked;
  document.body.classList.toggle("dark-mode", darkMode);
  try {
    localStorage.setItem("mobile-ui-dark-mode", darkMode ? "1" : "0");
  } catch {
    // Ignore errors.
  }
  // Flip the "surface" color variable so frames using it update live.
  const surface = colorVariables.find((v) => v.name === "surface");
  if (surface) {
    try {
      await api("/api/color-variables/" + surface.id, {
        method: "PUT",
        body: JSON.stringify({ value: darkMode ? "#1a1a1a" : "#ffffff" }),
      });
      loadColorVariables();
    } catch {
      // Ignore errors.
    }
  } else {
    try {
      await api("/api/color-variables", {
        method: "POST",
        body: JSON.stringify({ name: "surface", value: darkMode ? "#1a1a1a" : "#ffffff" }),
      }).then((v) => {
        colorVariables.push(v);
        renderVariableSelect();
      });
    } catch {
      // Ignore errors.
    }
  }
}

// Toggle rulers visibility.
function toggleRulers() {
  rulersVisible = !rulersVisible;
  for (const id of ["rulerCorner", "rulerTop", "rulerLeft"]) {
    $(id).classList.toggle("hidden", !rulersVisible);
  }
  // When rulers show, the canvas scroll area starts below/right of them.
  const offset = rulersVisible ? 24 : 0;
  canvasScroll.style.top = `${offset}px`;
  canvasScroll.style.left = `${offset}px`;
  canvasScroll.style.right = rulersVisible ? "0" : "0";
  canvasScroll.style.bottom = rulersVisible ? "0" : "0";
  drawRulers();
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
    el.style.background = hexToRgba(resolveColor(shape), shape.opacity);
  } else {
    el.style.borderRadius = `${shape.radius}px`;
    el.style.background = hexToRgba(resolveColor(shape), shape.opacity);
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
  body.style.background = hexToRgba(resolveColor(frame), frame.opacity);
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
  // Draw grid over the selected frame (if any).
  const shape = currentShape();
  if (shape && shape.type === "frame") {
    drawGrid(shape);
  } else {
    hideGrid();
  }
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
    el.style.background = hexToRgba(resolveColor(shape), shape.opacity);
  } else if (shape.type === "image") {
    el.style.backgroundImage = `url(${shape.src || ""})`;
  } else {
    el.style.borderRadius = `${shape.radius}px`;
    el.style.background = hexToRgba(resolveColor(shape), shape.opacity);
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

  // Redraw grid over the frame when it moves or resizes.
  if (shape.type === "frame" && shape.id === selectedId) {
    drawGrid(shape);
  } else if (shape.type !== "frame" && selectedId) {
    const selFrame = findShape(selectedId);
    if (selFrame && selFrame.type === "frame") drawGrid(selFrame);
  }
}

// ---------------------------------------------------------------------------
// Layers panel (real tree: frames are parents, children indented)
// ---------------------------------------------------------------------------

function renderLayers() {
  layersList.innerHTML = "";
  const allFrames = frames().slice().reverse(); // Front layer on top.
  const filter = layerSearchFilter.toLowerCase();

  for (const frame of allFrames) {
    const frameMatch = frame.name.toLowerCase().includes(filter);
    if (frameMatch || !filter) {
      layersList.appendChild(buildLayerRow(frame, false));
      if (!collapsed.has(frame.id)) {
        const children = childrenOf(frame.id).slice().reverse();
        for (const child of children) {
          if (child.name.toLowerCase().includes(filter) || !filter) {
            layersList.appendChild(buildLayerRow(child, true));
          }
        }
      }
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

  // Right-click context menu on a layer row.
  row.addEventListener("contextmenu", (event) => {
    event.preventDefault();
    if (!event.target.closest("button, input")) {
      selectShape(shape.id);
      showLayerContextMenu(event.clientX, event.clientY, shape.id);
    }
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

// ---------- Layers context menu ----------

let ctxMenuTargetId = null;

function showLayerContextMenu(x, y, shapeId) {
  ctxMenuTargetId = shapeId;
  const menu = $("layerContextMenu");
  const groupBtn = menu.querySelector('[data-action="group"]');
  const shape = findShape(shapeId);
  // Group is only available when 2+ items are selected.
  if (groupBtn) {
    groupBtn.style.display = selectedIds.size >= 2 ? "block" : "none";
  }
  menu.style.left = `${x}px`;
  menu.style.top = `${y}px`;
  menu.classList.remove("hidden");
}

function hideLayerContextMenu() {
  $("layerContextMenu").classList.add("hidden");
  ctxMenuTargetId = null;
}

async function runLayerAction(action) {
  const id = ctxMenuTargetId;
  if (!id) return;
  const shape = findShape(id);
  if (!shape) return;
  try {
    switch (action) {
      case "duplicate":
        await api(`/api/duplicate/${id}`, { method: "POST" });
        await loadFromServer("Duplicated.");
        break;
      case "bringFront":
        await api(`/api/shapes/${id}/front`, { method: "POST" });
        await loadFromServer("Brought to front.");
        break;
      case "sendBack":
        await api(`/api/shapes/${id}/back`, { method: "POST" });
        await loadFromServer("Sent to back.");
        break;
      case "group":
        if (selectedIds.size >= 2) {
          await api("/api/group", { method: "POST", body: JSON.stringify({ ids: [...selectedIds] }) });
          await loadFromServer("Grouped.");
        }
        break;
      case "delete":
        await api(`/api/shapes/${id}`, { method: "DELETE" });
        await loadFromServer("Deleted.");
        break;
      case "lock":
        await api(`/api/shapes/${id}`, {
          method: "PUT",
          body: JSON.stringify({ locked: !shape.locked }),
        });
        await loadFromServer(shape.locked ? "Unlocked." : "Locked.");
        break;
    }
  } catch (error) {
    setStatus(error.message, true);
  }
  hideLayerContextMenu();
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
  // Also fetch color variables.
  loadColorVariables();
}

// Fetch color variables from the server.
async function loadColorVariables() {
  try {
    const response = await fetch("/api/color-variables");
    if (response.ok) {
      colorVariables = await response.json();
      renderVariableSelect();
    }
  } catch {
    // Ignore errors - variables are optional.
  }
}

// Render the variable dropdown in the Fill section and top bar.
function renderVariableSelect() {
  const sel = variableSelect;
  if (!sel) return;
  sel.innerHTML = '<option value="">None (use hex)</option>';
  for (const v of colorVariables) {
    const opt = document.createElement("option");
    opt.value = v.id;
    opt.textContent = `${v.name} (${v.value})`;
    sel.appendChild(opt);
  }
}

// Render the Variables panel list inside the left sidebar.
function renderVariableList() {
  const list = $("variablesList");
  if (!list) return;
  list.innerHTML = "";
  for (const v of colorVariables) {
    const row = document.createElement("div");
    row.className = "layer-row";
    row.style.padding = "4px 8px";
    row.style.gap = "6px";
    const swatch = document.createElement("div");
    swatch.style.width = "16px";
    swatch.style.height = "16px";
    swatch.style.backgroundColor = v.value;
    swatch.style.border = "1px solid var(--line)";
    swatch.style.borderRadius = "3px";
    const name = document.createElement("span");
    name.textContent = v.name;
    name.style.fontSize = "12px";
    name.style.flex = "1";
    name.style.overflow = "hidden";
    name.style.textOverflow = "ellipsis";
    row.append(swatch, name);
    list.appendChild(row);
  }
}

// Render the Components list inside the Assets panel.
function renderComponentList() {
  const list = $("assetsList");
  if (!list) return;
  list.innerHTML = "";
  fetch("/api/components")
    .then((r) => r.json())
    .then((components) => {
      for (const comp of components) {
        const row = document.createElement("div");
        row.className = "layer-row";
        row.style.padding = "4px 8px";
        row.style.gap = "6px";
        row.style.cursor = "pointer";
        row.title = `Insert "${comp.name}"`;
        const swatch = document.createElement("div");
        swatch.style.width = "16px";
        swatch.style.height = "16px";
        swatch.style.backgroundColor = comp.source.color || "#cccccc";
        swatch.style.border = "1px solid var(--line)";
        swatch.style.borderRadius = "3px";
        const name = document.createElement("span");
        name.textContent = comp.name;
        name.style.fontSize = "12px";
        name.style.flex = "1";
        name.style.overflow = "hidden";
        name.style.textOverflow = "ellipsis";
        row.append(swatch, name);
        row.addEventListener("click", () => {
          insertComponent(comp.id);
        });
        list.appendChild(row);
      }
    })
    .catch(() => {
      // Ignore errors - components are optional.
    });
}

// Insert a component instance into the selected frame (or first frame).
function insertComponent(compId) {
  const frame = targetFrame();
  if (!frame) {
    setStatus("Add a frame first, then insert a component.", true);
    return;
  }
  fetch("/api/components/instances", {
    method: "POST",
    body: JSON.stringify({
      component_id: compId,
      parent: frame.id,
      x: 50,
      y: 50,
      width: 100,
      height: 50,
    }),
  })
    .then((r) => {
      if (!r.ok) throw new Error("Failed to create instance.");
      return r.json();
    })
    .then((shape) => {
      selectIds([shape.id]);
      return loadFromServer(`Component instance added to ${frame.name}.`);
    })
    .catch((error) => {
      setStatus(error.message, true);
    });
}

// Resolve the effective color for a shape, considering color variables.
function resolveColor(shape) {
  if (!shape) return "#000000";
  if (shape.color_var) {
    const v = colorVariables.find((v) => v.id === shape.color_var);
    if (v) return v.value;
  }
  return shape.color;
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

// Apply a frame preset to the selected frame, keeping its position.
async function applyPresetToSelected(presetKey) {
  const preset = FRAME_PRESETS[presetKey];
  if (!preset) return;
  const shape = currentShape();
  if (!shape || shape.type !== "frame") {
    setStatus("Select a frame to apply a preset size.", true);
    return;
  }
  try {
    await api(`/api/shapes/${shape.id}`, {
      method: "PUT",
      body: JSON.stringify({ width: preset.width, height: preset.height }),
    });
    await loadFromServer(`Resized ${shape.name} to ${preset.width} × ${preset.height}.`);
  } catch (error) {
    setStatus(error.message, true);
  }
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

// Add an item at a specific position inside a specific frame (used when clicking
// a frame body with a drawing tool active).
async function addItemAt(parentId, kind, x, y, width, height) {
  const frame = findShape(parentId);
  if (!frame || frame.type !== "frame") {
    setStatus("Add a frame first, then add a shape inside it.", true);
    return;
  }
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

async function groupSelected() {
  const ids = [...selectedIds];
  if (ids.length < 2) {
    setStatus("Select at least two items to group.");
    return;
  }
  try {
    await api("/api/group", { method: "POST", body: JSON.stringify({ ids }) });
    await loadFromServer("Grouped.");
  } catch (error) {
    setStatus(error.message, true);
  }
}

async function ungroupSelected() {
  const id = selectedId;
  if (!id) return;
  try {
    await api(`/api/shapes/${id}/ungroup`, { method: "POST" });
    await loadFromServer("Ungrouped.");
  } catch (error) {
    setStatus(error.message, true);
  }
}

function toggleShortcutHelp() {
  const el = $("shortcutHelp");
  if (!el) return;
  const showing = !el.classList.contains("hidden");
  el.classList.toggle("hidden");
  if (!showing) {
    // Focus the panel so Escape closes it.
    el.querySelector("button")?.focus();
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
    // Nothing selected: show page background controls instead of the hint.
    noSelection.classList.add("hidden");
    noSelectionProps.classList.remove("hidden");
    propBgColorSwatch.value = pageBgColor;
    propBgColorHex.value = pageBgColor;
    propBgOpacity.value = pageBgOpacity;
    bgOpacityValue.textContent = `${pageBgOpacity}%`;
    // Apply the page background to the canvas panel.
    canvasPanel.style.backgroundColor = pageBgColor;
    canvasScroll.style.backgroundColor = pageBgColor;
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
  $("propLinkCorners").classList.toggle("active", shape.link_corners === true);
  $("propOpacity").value = shape.opacity;
  $("opacityValue").textContent = `${shape.opacity}%`;
  $("propBlendMode").value = shape.blend_mode || "normal";
  $("propVisible").checked = shape.visible !== false;
  $("visibilityValue").textContent = shape.visible !== false ? "on" : "off";
  // Resolve effective color (variable or direct).
  const effColor = resolveColor(shape);
  $("propColorVar").value = shape.color_var || "";
  $("propColorSwatch").value = effColor.toLowerCase();
  $("propColorWheel").value = effColor.toLowerCase();
  $("propColorHex").value = effColor;
  $("propFillType").value = shape.fill_type || "solid";

  // Stroke.
  $("propStrokeColorWheel").value = shape.stroke_color.toLowerCase();
  $("propStrokeColorHex").value = shape.stroke_color;
  $("propStrokeWidth").value = shape.stroke_width;
  $("propStrokePosition").value = shape.stroke_position || "inside";
  $("propStrokeStyle").value = shape.stroke_style || "solid";
  $("propStrokeTop").checked = shape.stroke_top !== false;
  $("propStrokeRight").checked = shape.stroke_right !== false;
  $("propStrokeBottom").checked = shape.stroke_bottom !== false;
  $("propStrokeLeft").checked = shape.stroke_left !== false;

  // Effects / shadow.
  $("propShadow").checked = shape.shadow === true;
  $("shadowValue").textContent = shape.shadow === true ? "on" : "off";
  $("propShadowBlur").value = shape.shadow_blur;
  $("shadowBlurValue").textContent = shape.shadow_blur;
  $("propInnerShadow").checked = shape.inner_shadow === true;
  $("innerShadowValue").textContent = shape.inner_shadow === true ? "on" : "off";
  $("propLayerBlur").value = shape.layer_blur || 0;
  $("layerBlurValue").textContent = shape.layer_blur || 0;
  $("propBackgroundBlur").value = shape.background_blur || 0;
  $("backgroundBlurValue").textContent = shape.background_blur || 0;

  $("propClip").checked = shape.clip !== false;
  $("clipValue").textContent = shape.clip === false ? "off" : "on";
  $("frameFields").classList.toggle("hidden", !isFrame);

  // Grid section (frames only).
  const gridFields = $("gridFields");
  if (gridFields) {
    gridFields.classList.toggle("hidden", !isFrame);
    if (isFrame) {
      $("propGridType").value = shape.grid_type;
      $("propGridColumns").value = shape.grid_columns;
      $("propGridGutter").value = shape.grid_gutter;
      $("propGridMargin").value = shape.grid_margin;
      $("propGridRows").value = shape.grid_rows;
      $("propGridPixelSize").value = shape.grid_pixel_size;
      $("propIncludeGridExport").checked = shape.include_grid_export === true;
      $("includeGridExportValue").textContent = shape.include_grid_export === true ? "on" : "off";
      // Show/hide type-specific rows.
      const type = shape.grid_type;
      $("gridColumnsRow").style.display = type === "columns" ? "" : "none";
      $("gridRowsRow").style.display = type === "rows" ? "" : "none";
      $("gridPixelRow").style.display = type === "pixel" ? "" : "none";
    }
  }

  // Constraints section (child items only).
  const constraintFields = $("constraintFields");
  if (constraintFields) {
    constraintFields.classList.toggle("hidden", isFrame);
    if (!isFrame) {
      $("propConstraintH").value = shape.constraint_h || "left";
      $("propConstraintV").value = shape.constraint_v || "top";
    }
  }

  // Auto Layout section (frames only).
  const isFrameAutoLayout = isFrame;
  autoLayoutFields.classList.toggle("hidden", !isFrameAutoLayout);
  if (isFrameAutoLayout) {
    propAutoLayout.checked = shape.auto_layout_enabled === true;
    autoLayoutValue.textContent = shape.auto_layout_enabled === true ? "on" : "off";
    propAutoLayoutDirection.value = shape.auto_layout_direction || "vertical";
    propAutoLayoutGap.value = shape.auto_layout_gap || 10;
    propAutoLayoutAlign.value = shape.auto_layout_align || "start";
    propAutoLayoutPaddingTop.value = shape.auto_layout_padding_top || 0;
    propAutoLayoutPaddingRight.value = shape.auto_layout_padding_right || 0;
    propAutoLayoutPaddingBottom.value = shape.auto_layout_padding_bottom || 0;
    propAutoLayoutPaddingLeft.value = shape.auto_layout_padding_left || 0;
    propAutoLayoutResizingH.value = shape.auto_layout_resizing_h || "fixed";
    propAutoLayoutResizingV.value = shape.auto_layout_resizing_v || "fixed";
  }

  // Min/max size limits (all items).
  $("propMinW").value = shape.min_w || MIN_RECT_SIZE;
  $("propMinH").value = shape.min_h || MIN_RECT_SIZE;
  $("propMaxW").value = shape.max_w || MAX_FRAME_SIZE;
  $("propMaxH").value = shape.max_h || MAX_FRAME_SIZE;

  // Text options are shown only for a Text item.
  $("textFields").classList.toggle("hidden", !isText);
  if (isText) {
    $("propText").value = shape.text;
    $("propFontFamily").value = shape.font_family || "Segoe UI";
    $("propFontSize").value = shape.font_size;
    $("propFontWeight").value = shape.font_weight || "normal";
    $("propLineHeight").value = shape.line_height || "";
    $("propLetterSpacing").value = shape.letter_spacing || "";
    $("propTextAlign").value = shape.text_align || "left";
    $("propTextCase").value = shape.text_case || "none";
    $("propTextDecoration").value = shape.text_decoration || "none";
    $("propTextResizing").value = shape.text_resizing || "auto";
    $("propMaxLines").value = shape.max_lines || "";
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
  $("propColorSwatch").disabled = locked;
  $("propColorWheel").disabled = locked;
  $("propColorHex").disabled = locked;
  $("propStrokeColorWheel").disabled = locked;
  $("propStrokeColorHex").disabled = locked;
  $("propStrokeWidth").disabled = locked;
  $("propShadow").disabled = locked;
  $("propShadowBlur").disabled = locked;
  $("propClip").disabled = locked;

  // Update the preset dropdown to match the selected frame's size.
  if (isFrame && presetSelect) {
    let matched = null;
    for (const [key, p] of Object.entries(FRAME_PRESETS)) {
      if (p.width === shape.width && p.height === shape.height) {
        matched = key;
        break;
      }
    }
    presetSelect.value = matched || "custom";
    customSize.classList.toggle("hidden", presetSelect.value !== "custom");
  }

  // Grid toggle reflects the selected frame's grid state.
  if (gridToggle) {
    if (isFrame) {
      gridToggle.checked = shape.grid_enabled === true;
      gridToggle.disabled = locked;
    } else {
      gridToggle.checked = false;
      gridToggle.disabled = true;
    }
  }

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
    parts.push(`background: ${hexToRgba(resolveColor(shape), shape.opacity)}`);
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

function toggleSection(header) {
  const section = header.parentElement;
  section.classList.toggle("hidden");
  const arrow = header.querySelector(".prop-section-arrow");
  if (arrow) {
    arrow.textContent = section.classList.contains("hidden") ? "▸" : "▾";
  }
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
  const minW = isFrame ? Math.max(MIN_FRAME, shape.min_w || MIN_RECT_SIZE) : Math.max(MIN_SHAPE, shape.min_w || MIN_RECT_SIZE);
  const minH = isFrame ? Math.max(MIN_FRAME, shape.min_h || MIN_RECT_SIZE) : Math.max(MIN_SHAPE, shape.min_h || MIN_RECT_SIZE);
  const maxW = isFrame ? Math.min(MAX_FRAME, shape.max_w || MAX_FRAME_SIZE) : Math.min(frame ? frame.width : MAX_FRAME, shape.max_w || MAX_FRAME_SIZE);
  const maxH = isFrame ? Math.min(MAX_FRAME, shape.max_h || MAX_FRAME_SIZE) : Math.min(frame ? frame.height : MAX_FRAME, shape.max_h || MAX_FRAME_SIZE);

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

// Show pink smart-guide lines when a shape's edge nears another item's edge.
let smartGuides = [];

function clearSmartGuides() {
  for (const g of smartGuides) {
    g.remove();
  }
  smartGuides = [];
}

function addSmartGuide(el, x, y, w, h, isVertical) {
  el.style.left = `${x}px`;
  el.style.top = `${y}px`;
  el.style.width = `${w}px`;
  el.style.height = `${h}px`;
  el.style.display = "block";
  workspace.appendChild(el);
  smartGuides.push(el);
}

function updateSmartGuides(shape, selectedIds) {
  clearSmartGuides();
  if (!shape) return;
  const selIds = new Set(selectedIds || []);
  const threshold = SMART_GUIDE_THRESHOLD;

  // Collect edges of all other shapes (not selected, not in same group).
  const edges = [];
  for (const s of shapes) {
    if (s.id === shape.id) continue;
    if (selIds.has(s.id)) continue;
    // Skip shapes in the same group as the dragged shape.
    if (shape.group && s.group === shape.group) continue;
    edges.push({
      id: s.id,
      left: s.x, right: s.x + s.width,
      top: s.y, bottom: s.y + s.height,
    });
  }

  const sx = shape.x;
  const sy = shape.y;
  const sx2 = shape.x + shape.width;
  const sy2 = shape.y + shape.height;

  // Vertical guides: align left/right edges.
  for (const e of edges) {
    if (Math.abs(sx - e.left) <= threshold) {
      const g = document.createElement("div");
      g.className = "smart-guide v";
      addSmartGuide(g, e.left, 0, 1, 9999, true);
    }
    if (Math.abs(sx - e.right) <= threshold) {
      const g = document.createElement("div");
      g.className = "smart-guide v";
      addSmartGuide(g, e.right, 0, 1, 9999, true);
    }
    if (Math.abs(sx2 - e.left) <= threshold) {
      const g = document.createElement("div");
      g.className = "smart-guide v";
      addSmartGuide(g, e.left, 0, 1, 9999, true);
    }
    if (Math.abs(sx2 - e.right) <= threshold) {
      const g = document.createElement("div");
      g.className = "smart-guide v";
      addSmartGuide(g, e.right, 0, 1, 9999, true);
    }
  }
  // Horizontal guides: align top/bottom edges.
  for (const e of edges) {
    if (Math.abs(sy - e.top) <= threshold) {
      const g = document.createElement("div");
      g.className = "smart-guide h";
      addSmartGuide(g, 0, e.top, 9999, 1, false);
    }
    if (Math.abs(sy - e.bottom) <= threshold) {
      const g = document.createElement("div");
      g.className = "smart-guide h";
      addSmartGuide(g, 0, e.bottom, 9999, 1, false);
    }
    if (Math.abs(sy2 - e.top) <= threshold) {
      const g = document.createElement("div");
      g.className = "smart-guide h";
      addSmartGuide(g, 0, e.top, 9999, 1, false);
    }
    if (Math.abs(sy2 - e.bottom) <= threshold) {
      const g = document.createElement("div");
      g.className = "smart-guide h";
      addSmartGuide(g, 0, e.bottom, 9999, 1, false);
    }
  }
}

function onPointerDown(event) {
  if (event.button === 1) {
    // Middle mouse button: pan.
    startPan(event);
    return;
  }
  if (event.button !== 0) return; // Left mouse button only.

  // Comment tool is a placeholder: it does nothing when clicking or dragging.
  if (currentTool === "comment") return;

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
  const labelEl = event.target.closest(".frame-label");

  // Clicked empty canvas.
  if (!shapeEl && !frameEl) {
    if (currentTool === "select") {
      // Start a marquee drag on empty canvas.
      startMarquee(event);
    } else {
      // Start a drag-to-draw for drawing tools.
      startDraw(event);
    }
    return;
  }

  // A shape is found first, so a click on a rectangle selects the rectangle.
  const id = Number((shapeEl || frameEl).dataset.id);
  const shape = findShape(id);
  if (!shape) return;

  event.preventDefault();
  // Clicking an item always selects it.
  if (event.shiftKey) toggleSelect(id);
  else selectShape(id);
  if (shape.locked) return; // Selected, but it can not move.

  // Only clicking the frame label (its name) starts dragging.
  if (labelEl) {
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
    return;
  }

  // Clicked a frame or shape body with a drawing tool: draw inside the parent frame.
  if (currentTool !== "select") {
    const parentFrame = shape.type === "frame" ? shape : findShape(shape.parent);
    if (!parentFrame) {
      setStatus("Add a frame first, then add a shape inside it.", true);
      return;
    }
    // Draw a default-size item inside the target frame at the clicked spot.
    const point = toLogical(event.clientX, event.clientY);
    const px = Math.round(Math.max(0, Math.min(point.x, parentFrame.width - MIN_SHAPE)));
    const py = Math.round(Math.max(0, Math.min(point.y, parentFrame.height - MIN_SHAPE)));
    // Clamp so the default-size item fits.
    let w, h;
    if (currentTool === "rect") {
      w = Math.min(160, parentFrame.width); h = Math.min(100, parentFrame.height);
    } else if (currentTool === "circle") {
      w = h = Math.min(120, parentFrame.width, parentFrame.height);
    } else {
      w = Math.min(160, parentFrame.width); h = Math.min(40, parentFrame.height);
    }
    const x = Math.min(px, parentFrame.width - w);
    const y = Math.min(py, parentFrame.height - h);
    addItemAt(parentFrame.id, currentTool, x, y, w, h);
    return;
  }

  // Select tool on a body: select only. Dragging requires clicking the frame label.
  // Keep a drag object with a deadzone so accidental small moves don't drag.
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

function startMarquee(event) {
  const point = toLogical(event.clientX, event.clientY);
  const el = $("marquee");
  el.style.display = "block";
  el.style.left = `${point.x}px`;
  el.style.top = `${point.y}px`;
  el.style.width = "0px";
  el.style.height = "0px";
  marquee = {
    startX: point.x,
    startY: point.y,
    el,
  };
  document.body.classList.add("dragging");
  event.preventDefault();
}

function startDraw(event) {
  const point = toLogical(event.clientX, event.clientY);
  const el = $("marquee");
  el.style.display = "block";
  el.style.left = `${point.x}px`;
  el.style.top = `${point.y}px`;
  el.style.width = "0px";
  el.style.height = "0px";
  el.style.border = "1px dashed var(--accent)";
  el.style.background = "rgba(10, 132, 255, 0.08)";
  marquee = {
    startX: point.x,
    startY: point.y,
    el,
    tool: currentTool,
  };
  drag = {
    mode: "draw",
    startX: event.clientX,
    startY: event.clientY,
    tool: currentTool,
    moved: false,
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

  if (drag.mode === "marquee" || drag.mode === "draw") {
    const point = toLogical(event.clientX, event.clientY);
    const start = toLogical(drag.startX, drag.startY);
    const x = Math.min(start.x, point.x);
    const y = Math.min(start.y, point.y);
    const w = Math.abs(point.x - start.x);
    const h = Math.abs(point.y - start.y);
    marquee.el.style.left = `${x}px`;
    marquee.el.style.top = `${y}px`;
    marquee.el.style.width = `${w}px`;
    marquee.el.style.height = `${h}px`;
    if (drag.mode === "marquee") updateSmartGuides(null);
    return;
  }

  if (drag.mode === "resize") {
    const shape = findShape(drag.id);
    if (!shape) return;
    // Snap to grid if the grid is on (Alt disables snap).
    let snap = event.altKey ? 1 : GRID;
    if (shape.grid_enabled && shape.grid_type === "pixel") {
      snap = Math.max(1, shape.grid_pixel_size);
    }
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
  const primary = findShape(drag.ids[0]);
  for (const id of drag.ids) {
    const shape = findShape(id);
    if (!shape) continue;
    const origin = drag.origins[id];
    // Snap to grid if the grid is on (Alt disables snap).
    let snap = event.altKey ? 1 : GRID;
    if (shape.grid_enabled && shape.grid_type === "pixel") {
      snap = Math.max(1, shape.grid_pixel_size);
    }
    const sx = Math.round(logicalDx / snap) * snap;
    const sy = Math.round(logicalDy / snap) * snap;
    const position = clampPosition(shape, origin.x + sx, origin.y + sy);
    shape.x = drag.x[id] = position.x;
    shape.y = drag.y[id] = position.y;
    updateGeometryElement(shape);
  }
  // Show size/position tooltip while dragging.
  if (primary) {
    const w = primary.width;
    const h = primary.height;
    const tip = $("sizeTooltip");
    tip.textContent = `${w} × ${h}`;
    tip.classList.remove("hidden");
    tip.style.left = `${event.clientX}px`;
    tip.style.top = `${event.clientY}px`;
    if (sizeTooltipTimer) clearTimeout(sizeTooltipTimer);
    sizeTooltipTimer = setTimeout(() => { tip.classList.add("hidden"); }, 1500);
    // Show smart guides when a selected edge nears another item's edge.
    updateSmartGuides(primary, drag.ids);
  } else {
    updateSmartGuides(null);
  }
}

async function onPointerUp() {
  if (!drag) return;

  const finished = drag;
  drag = null;
  document.body.classList.remove("dragging");
  $("sizeTooltip").classList.add("hidden");
  clearSmartGuides();
  if (sizeTooltipTimer) { clearTimeout(sizeTooltipTimer); sizeTooltipTimer = null; }

  // Marquee selection: select all shapes whose box intersects the marquee box.
  if (finished.mode === "marquee") {
    const m = $("marquee");
    m.style.display = "none";
    marquee = null;
    if (!finished.moved) return;
    const mx = parseFloat(m.style.left) || 0;
    const my = parseFloat(m.style.top) || 0;
    const mw = parseFloat(m.style.width) || 0;
    const mh = parseFloat(m.style.height) || 0;
    const mx2 = mx + mw;
    const my2 = my + mh;
    const found = [];
    for (const shape of shapes) {
      if (shape.type !== "frame") continue; // marquee selects frames and their direct children
      const sx = shape.x, sy = shape.y, sx2 = shape.x + shape.width, sy2 = shape.y + shape.height;
      if (sx < mx2 && sx2 > mx && sy < my2 && sy2 > my) {
        found.push(shape.id);
        // Also select direct children of this frame.
        for (const child of childrenOf(shape.id)) {
          found.push(child.id);
        }
      }
    }
    if (found.length > 0) {
      selectIds(found);
    }
    return;
  }

  // Draw drag: create the item with the dragged size.
  if (finished.mode === "draw") {
    const m = $("marquee");
    m.style.display = "none";
    marquee = null;
    if (!finished.moved) {
      // Single click without dragging: create a default-size item.
      const point = toLogical(finished.startX, finished.startY);
      const tool = finished.tool;
      if (tool === "frame") addFrameAt(Math.round(point.x), Math.round(point.y));
      else addItem(tool);
      return;
    }
    const mx = parseFloat(m.style.left) || 0;
    const my = parseFloat(m.style.top) || 0;
    const mw = Math.max(MIN_SHAPE, parseFloat(m.style.width) || 0);
    const mh = Math.max(MIN_SHAPE, parseFloat(m.style.height) || 0);
    const x = Math.round(mx);
    const y = Math.round(my);
    const tool = finished.tool;

  async function createDrawnItem() {
    if (tool === "frame") {
      await api("/api/shapes", {
        method: "POST",
        body: JSON.stringify({ type: "frame", parent: null, x, y, width: mw, height: mh }),
      }).then((created) => {
        selectIds([created.id]);
        return loadFromServer(`${created.name} added.`);
      }).catch((error) => {
        setStatus(error.message, true);
      });
    } else {
      // Rect, circle, text: create inside the target frame.
      const frame = targetFrame();
      if (!frame) {
        setStatus("Add a frame first, then add a shape inside it.", true);
        return;
      }
      // Clamp to frame bounds.
      const clampedX = Math.max(0, Math.min(x, frame.width - mw));
      const clampedY = Math.max(0, Math.min(y, frame.height - mh));
      const clampedW = Math.min(mw, frame.width - clampedX);
      const clampedH = Math.min(mh, frame.height - clampedY);
      if (clampedW < MIN_SHAPE || clampedH < MIN_SHAPE) return;
      await api("/api/shapes", {
        method: "POST",
        body: JSON.stringify({ type: tool, parent: frame.id, x: clampedX, y: clampedY, width: clampedW, height: clampedH }),
      }).then((created) => {
        selectIds([created.id]);
        return loadFromServer(`${created.name} added to ${frame.name}.`);
      }).catch((error) => {
        setStatus(error.message, true);
      });
    }
    // Switch back to Select tool and select the new item.
    setTool("select");
  }

  createDrawnItem();
  return;
  }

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
  clearSmartGuides();
  if (marquee) {
    marquee.el.style.display = "none";
    marquee = null;
  }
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
    if (presetSelect.value !== "custom") {
      applyPresetToSelected(presetSelect.value);
    }
  });

  // Layer search filter.
  layerSearch.addEventListener("input", (event) => {
    layerSearchFilter = event.target.value;
    renderLayers();
  });

  // Editable file name.
  fileNameInput.addEventListener("change", (event) => {
    fileName = event.target.value.trim() || "Untitled";
    fileNameInput.value = fileName;
    document.title = `${fileName} - Mobile UI Editor`;
    setStatus(`File: ${fileName}.`);
  });

  $("saveBtn").addEventListener("click", saveDesign);
  $("loadBtn").addEventListener("click", openLoadDialog);
  loadFile.addEventListener("change", loadDesignFile);
  $("exportBtn").addEventListener("click", exportFrame);
  $("exportAllBtn").addEventListener("click", exportAllFrames);
  $("importBtn").addEventListener("click", openImportDialog);
  importFile.addEventListener("change", importImageFile);

  // Share button: copy current design JSON to clipboard.
  $("shareBtn").addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText(JSON.stringify(shapes, null, 2));
      setStatus("Design copied to clipboard.");
    } catch (error) {
      setStatus("Copy failed.", true);
    }
  });

  // "+ Page" button: add a new frame (page).
  $("pageAddBtn").addEventListener("click", addFrame);

  // Page rows: click to switch the active page (canvas context).
  document.querySelectorAll(".page-row").forEach((row) => {
    row.addEventListener("click", () => {
      document.querySelectorAll(".page-row").forEach((r) => r.classList.remove("active"));
      row.classList.add("active");
      setStatus(`Switched to ${row.textContent.trim()}.`);
    });
  });

  // + Fill button: toggle a fill color on the selected shape.
  $("addFillBtn").addEventListener("click", () => {
    const shape = currentShape();
    if (!shape) return;
    savePatch({ color: shape.color || "#0a84ff" });
    setStatus("Fill applied.");
  });

  // + Stroke button: add a stroke to the selected shape.
  $("addStrokeBtn").addEventListener("click", () => {
    const shape = currentShape();
    if (!shape) return;
    savePatch({ stroke_width: 2, stroke_color: "#000000" });
    setStatus("Stroke added.");
  });

  // + Effect button: add a drop shadow to the selected shape.
  $("addEffectBtn").addEventListener("click", () => {
    const shape = currentShape();
    if (!shape) return;
    savePatch({ shadow: true, shadow_blur: 8 });
    setStatus("Effect added.");
  });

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
    const hex = event.target.value.toUpperCase();
    if (shape.color_var) {
      // Update the variable, affecting all shapes using it.
      api("/api/color-variables/" + shape.color_var, {
        method: "PUT",
        body: JSON.stringify({ value: hex }),
      }).then(() => {
        loadColorVariables();
        setStatus("Variable updated.");
      }).catch((error) => {
        setStatus(error.message, true);
      });
    } else {
      addRecentColor(hex);
      savePatch({ color: hex });
    }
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
    if (shape.color_var) {
      api("/api/color-variables/" + shape.color_var, {
        method: "PUT",
        body: JSON.stringify({ value: hex }),
      }).then(() => {
        loadColorVariables();
        setStatus("Variable updated.");
      }).catch((error) => {
        setStatus(error.message, true);
      });
    } else {
      shape.color = hex;
      $("propColorWheel").value = hex.toLowerCase();
      $("propColorSwatch").value = hex.toLowerCase();
      addRecentColor(hex);
      previewSelected();
      savePatch({ color: hex });
    }
  });

  // Color variable dropdown: apply selected variable's color to the shape.
  propColorVar.addEventListener("change", (event) => {
    const shape = currentShape();
    if (!shape) return;
    const varId = event.target.value ? Number(event.target.value) : null;
    const patch = { color_var: varId };
    if (varId) {
      const v = colorVariables.find((v) => v.id === varId);
      if (v) patch.color = v.value;
    }
    savePatch(patch);
  });

  // Manage variables button: add a new color variable.
  manageVarsBtn.addEventListener("click", () => {
    const name = prompt("New variable name:");
    if (!name) return;
    const value = prompt("Hex color (e.g. #0a84ff):", "#0a84ff");
    if (!value) return;
    const hex = normalizeHex(value);
    if (!hex) {
      setStatus("Invalid hex color.", true);
      return;
    }
    api("/api/color-variables", {
      method: "POST",
      body: JSON.stringify({ name, value: hex }),
    }).then((var_) => {
      colorVariables.push(var_);
      renderVariableSelect();
      setStatus(`Variable "${var_.name}" added.`);
    }).catch((error) => {
      setStatus(error.message, true);
    });
  });

  // Color swatch mirrors the main color wheel.
  $("propColorSwatch").addEventListener("input", (event) => {
    const shape = currentShape();
    if (!shape) return;
    shape.color = event.target.value.toUpperCase();
    $("propColorWheel").value = shape.color;
    $("propColorHex").value = shape.color;
    $("colorError").classList.add("hidden");
    previewSelected();
  });
  $("propColorSwatch").addEventListener("change", (event) => {
    const shape = currentShape();
    if (!shape) return;
    addRecentColor(shape.color);
    savePatch({ color: event.target.value });
  });

  // Stroke color wheel / hex.
  $("propStrokeColorWheel").addEventListener("input", (event) => {
    const shape = currentShape();
    if (!shape) return;
    shape.stroke_color = event.target.value.toUpperCase();
    $("propStrokeColorHex").value = shape.stroke_color;
    $("strokeError").classList.add("hidden");
    previewSelected();
  });
  $("propStrokeColorWheel").addEventListener("change", (event) => {
    if (!currentShape()) return;
    savePatch({ stroke_color: event.target.value });
  });
  $("propStrokeColorHex").addEventListener("change", (event) => {
    const shape = currentShape();
    if (!shape) return;
    const hex = normalizeHex(event.target.value);
    if (!hex) {
      $("strokeError").classList.remove("hidden");
      return;
    }
    $("strokeError").classList.add("hidden");
    shape.stroke_color = hex;
    $("propStrokeColorWheel").value = hex.toLowerCase();
    previewSelected();
    savePatch({ stroke_color: hex });
  });

  // Stroke width.
  $("propStrokeWidth").addEventListener("change", (event) => {
    if (!currentShape()) return;
    savePatch({ stroke_width: Number(event.target.value) });
  });

  // Shadow toggle.
  $("propShadow").addEventListener("change", (event) => {
    if (!currentShape()) return;
    savePatch({ shadow: event.target.checked });
  });

  // Shadow blur.
  $("propShadowBlur").addEventListener("input", (event) => {
    const shape = currentShape();
    if (!shape) return;
    shape.shadow_blur = Number(event.target.value);
    $("shadowBlurValue").textContent = shape.shadow_blur;
    previewSelected();
  });
  $("propShadowBlur").addEventListener("change", (event) => {
    if (!currentShape()) return;
    savePatch({ shadow_blur: Number(event.target.value) });
  });

  // Lock aspect ratio toggle.
  let aspectLocked = false;
  $("propLockAspect").addEventListener("click", () => {
    aspectLocked = !aspectLocked;
    $("propLockAspect").classList.toggle("active", aspectLocked);
  });

  // Grid type: show/hide type-specific inputs.
  $("propGridType").addEventListener("change", (event) => {
    const type = event.target.value;
    const colsRow = $("gridColumnsRow");
    const rowsRow = $("gridRowsRow");
    const pixelRow = $("gridPixelRow");
    if (colsRow) colsRow.style.display = type === "columns" ? "" : "none";
    if (rowsRow) rowsRow.style.display = type === "rows" ? "" : "none";
    if (pixelRow) pixelRow.style.display = type === "pixel" ? "" : "none";
    if (!currentShape()) return;
    savePatch({ grid_type: type });
  });

  // Grid numeric inputs.
  const gridNumberFields = [
    ["propGridColumns", "grid_columns"],
    ["propGridGutter", "grid_gutter"],
    ["propGridMargin", "grid_margin"],
    ["propGridRows", "grid_rows"],
  ];
  gridNumberFields.forEach(([id, field]) => {
    $(id).addEventListener("change", (event) => {
      if (!currentShape()) return;
      savePatch({ [field]: Number(event.target.value) });
    });
  });

  // Grid pixel size.
  $("propGridPixelSize").addEventListener("change", (event) => {
    if (!currentShape()) return;
    savePatch({ grid_pixel_size: Number(event.target.value) });
  });

  // Constraint inputs.
  $("propConstraintH").addEventListener("change", (event) => {
    if (!currentShape()) return;
    savePatch({ constraint_h: event.target.value });
  });
  $("propConstraintV").addEventListener("change", (event) => {
    if (!currentShape()) return;
    savePatch({ constraint_v: event.target.value });
  });

  // Auto Layout controls.
  propAutoLayout.addEventListener("change", (event) => {
    const shape = currentShape();
    if (!shape || shape.type !== "frame") return;
    savePatch({ auto_layout_enabled: event.target.checked });
  });
  propAutoLayoutDirection.addEventListener("change", (event) => {
    const shape = currentShape();
    if (!shape || shape.type !== "frame") return;
    savePatch({ auto_layout_direction: event.target.value });
  });
  propAutoLayoutGap.addEventListener("change", (event) => {
    const shape = currentShape();
    if (!shape || shape.type !== "frame") return;
    savePatch({ auto_layout_gap: Number(event.target.value) });
  });
  propAutoLayoutAlign.addEventListener("change", (event) => {
    const shape = currentShape();
    if (!shape || shape.type !== "frame") return;
    savePatch({ auto_layout_align: event.target.value });
  });
  ["propAutoLayoutPaddingTop", "propAutoLayoutPaddingRight",
   "propAutoLayoutPaddingBottom", "propAutoLayoutPaddingLeft"].forEach((id) => {
    $(id).addEventListener("change", (event) => {
      const shape = currentShape();
      if (!shape || shape.type !== "frame") return;
      const field = id.replace("propAutoLayoutPadding", "auto_layout_padding_").toLowerCase();
      savePatch({ [field]: Number(event.target.value) });
    });
  });
  propAutoLayoutResizingH.addEventListener("change", (event) => {
    const shape = currentShape();
    if (!shape) return;
    savePatch({ auto_layout_resizing_h: event.target.value });
  });
  propAutoLayoutResizingV.addEventListener("change", (event) => {
    const shape = currentShape();
    if (!shape) return;
    savePatch({ auto_layout_resizing_v: event.target.value });
  });

  // Create component button.
  createComponentBtn.addEventListener("click", async () => {
    const shape = currentShape();
    if (!shape) {
      setStatus("Select an item to create a component.", true);
      return;
    }
    const name = prompt("Component name:", `Component ${shape.type}`);
    if (!name) return;
    try {
      const response = await fetch("/api/components", {
        method: "POST",
        body: JSON.stringify({ name, shape_id: shape.id }),
      });
      if (!response.ok) {
        const data = await response.json();
        throw new Error(data.error || "Failed to create component.");
      }
      const comp = await response.json();
      setStatus(`Component "${comp.name}" created.`);
      renderComponentList();
    } catch (error) {
      setStatus(error.message, true);
    }
  });

  // Min/max size limits.
  const limitFields = [
    ["propMinW", "min_w"], ["propMinH", "min_h"],
    ["propMaxW", "max_w"], ["propMaxH", "max_h"],
  ];
  limitFields.forEach(([id, field]) => {
    $(id).addEventListener("change", (event) => {
      if (!currentShape()) return;
      savePatch({ [field]: Number(event.target.value) });
    });
  });

  // Include grid in export.
  $("propIncludeGridExport").addEventListener("change", (event) => {
    if (!currentShape()) return;
    savePatch({ include_grid_export: event.target.checked });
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

  // Change text color from hex input.
  function changeTextColorHex(input) {
  const shape = currentShape();
  if (!shape) return;
  const hex = normalizeHex(input.value);
  if (!hex) {
    $("textColorError").classList.remove("hidden");
    return;
  }
  $("textColorError").classList.add("hidden");
  shape.text_color = hex;
  $("propTextColorWheel").value = hex.toLowerCase();
  previewSelected();
  savePatch({ text_color: hex });
}

  // Appearance controls.
  propBlendMode.addEventListener("change", (event) => {
    if (!currentShape()) return;
    savePatch({ blend_mode: event.target.value });
  });
  propVisible.addEventListener("change", (event) => {
    if (!currentShape()) return;
    savePatch({ visible: event.target.checked });
  });
  let cornersLinked = false;
  propLinkCorners.addEventListener("click", () => {
    cornersLinked = !cornersLinked;
    propLinkCorners.classList.toggle("active", cornersLinked);
  });

  // Fill type.
  propFillType.addEventListener("change", (event) => {
    if (!currentShape()) return;
    savePatch({ fill_type: event.target.value });
  });

  // Stroke controls.
  propStrokePosition.addEventListener("change", (event) => {
    if (!currentShape()) return;
    savePatch({ stroke_position: event.target.value });
  });
  propStrokeStyle.addEventListener("change", (event) => {
    if (!currentShape()) return;
    savePatch({ stroke_style: event.target.value });
  });
  ["propStrokeTop", "propStrokeRight", "propStrokeBottom", "propStrokeLeft"].forEach((id) => {
    $(id).addEventListener("change", (event) => {
      if (!currentShape()) return;
      const field = id.replace("propStroke", "stroke_").toLowerCase();
      savePatch({ [field]: event.target.checked });
    });
  });

  // Effects controls.
  propInnerShadow.addEventListener("change", (event) => {
    if (!currentShape()) return;
    savePatch({ inner_shadow: event.target.checked });
  });
  propLayerBlur.addEventListener("input", (event) => {
    const shape = currentShape();
    if (!shape) return;
    shape.layer_blur = Number(event.target.value);
    $("layerBlurValue").textContent = shape.layer_blur;
    previewSelected();
  });
  propLayerBlur.addEventListener("change", (event) => {
    if (!currentShape()) return;
    savePatch({ layer_blur: Number(event.target.value) });
  });
  propBackgroundBlur.addEventListener("input", (event) => {
    const shape = currentShape();
    if (!shape) return;
    shape.background_blur = Number(event.target.value);
    $("backgroundBlurValue").textContent = shape.background_blur;
    previewSelected();
  });
  propBackgroundBlur.addEventListener("change", (event) => {
    if (!currentShape()) return;
    savePatch({ background_blur: Number(event.target.value) });
  });

  // Text controls.
  propFontFamily.addEventListener("change", (event) => {
    if (!currentShape()) return;
    savePatch({ font_family: event.target.value });
  });
  propLineHeight.addEventListener("change", (event) => {
    if (!currentShape()) return;
    savePatch({ line_height: event.target.value === "" ? null : Number(event.target.value) });
  });
  propLetterSpacing.addEventListener("change", (event) => {
    if (!currentShape()) return;
    savePatch({ letter_spacing: event.target.value === "" ? null : Number(event.target.value) });
  });
  propTextCase.addEventListener("change", (event) => {
    if (!currentShape()) return;
    savePatch({ text_case: event.target.value });
  });
  propTextDecoration.addEventListener("change", (event) => {
    if (!currentShape()) return;
    savePatch({ text_decoration: event.target.value });
  });
  propTextResizing.addEventListener("change", (event) => {
    if (!currentShape()) return;
    savePatch({ text_resizing: event.target.value });
  });
  propMaxLines.addEventListener("change", (event) => {
    if (!currentShape()) return;
    savePatch({ max_lines: event.target.value === "" ? null : Number(event.target.value) });
  });

  // Bottom toolbar tools.
  document.querySelectorAll(".tool-btn").forEach((btn) => {
    btn.addEventListener("click", () => setTool(btn.dataset.tool));
  });
  $("zoomOutBtn").addEventListener("click", () => zoomTo(zoom / 1.25, window.innerWidth / 2, window.innerHeight / 2));
  $("zoomInBtn").addEventListener("click", () => zoomTo(zoom * 1.25, window.innerWidth / 2, window.innerHeight / 2));
  $("zoomFitBtn").addEventListener("click", zoomFit);

  // Dev mode toggle.
  devToggle.addEventListener("change", (event) => setDevMode(event.target.checked));

  // View toggle: show/hide rulers.
  $("viewToggle").addEventListener("click", toggleRulers);

  // Dark mode toggle.
  darkModeToggle.addEventListener("change", toggleDarkMode);

  // Grid toggle: enable/disable grid on the selected frame.
  gridToggle.addEventListener("change", toggleGrid);

  // Shortcut help panel.
  $("closeHelp").addEventListener("click", () => toggleShortcutHelp());

  // Layers context menu.
  const ctxMenu = $("layerContextMenu");
  ctxMenu.querySelectorAll(".ctx-item").forEach((btn) => {
    btn.addEventListener("click", () => runLayerAction(btn.dataset.action));
  });
  // Close context menu when clicking elsewhere.
  window.addEventListener("mousedown", (event) => {
    if (!ctxMenu.classList.contains("hidden") && !ctxMenu.contains(event.target)) {
      hideLayerContextMenu();
    }
  });

  // Icon rail: switch between Layers, Assets, Variables, Tools panels.
  iconRail.querySelectorAll(".icon-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      const panel = btn.dataset.panel;
      // Update active state.
      iconRail.querySelectorAll(".icon-btn").forEach((b) => {
        b.classList.toggle("active", b === btn);
      });
      // Show/hide panels.
      layersSection.classList.toggle("hidden", panel !== "layers");
      assetsPanel.classList.toggle("hidden", panel !== "assets");
      variablesPanel.classList.toggle("hidden", panel !== "variables");
      activePanel = panel;
      if (panel === "variables") {
        renderVariableList();
      }
      if (panel === "assets") {
        renderComponentList();
      }
    });
  });

  // Page background color swatch.
  propBgColorSwatch.addEventListener("input", (event) => {
    pageBgColor = event.target.value.toUpperCase();
    propBgColorHex.value = pageBgColor;
    canvasPanel.style.backgroundColor = pageBgColor;
    canvasScroll.style.backgroundColor = pageBgColor;
  });
  propBgColorSwatch.addEventListener("change", () => {
    savePatch({ color: pageBgColor }); // Store on a pseudo-shape if needed later
  });

  // Page background hex text.
  propBgColorHex.addEventListener("change", (event) => {
    const hex = normalizeHex(event.target.value);
    if (!hex) return;
    pageBgColor = hex;
    propBgColorSwatch.value = pageBgColor.toLowerCase();
    canvasPanel.style.backgroundColor = pageBgColor;
    canvasScroll.style.backgroundColor = pageBgColor;
  });

  // Page background opacity slider.
  propBgOpacity.addEventListener("input", (event) => {
    pageBgOpacity = Number(event.target.value);
    bgOpacityValue.textContent = `${pageBgOpacity}%`;
  });
  propBgOpacity.addEventListener("change", () => {
    bgOpacityValue.textContent = `${pageBgOpacity}%`;
  });

  // Export selected item.
  exportSelectedBtn.addEventListener("click", () => {
    const shape = currentShape();
    if (!shape) {
      setStatus("Select an item to export.", true);
      return;
    }
    const scale = Number(propExportScale.value);
    const fmt = propExportFormat.value;
    const suffix = propExportSuffix.value.trim();
    const suffixParam = suffix ? `&suffix=${encodeURIComponent(suffix)}` : "";
    window.location.href = `/api/export-item/${shape.id}?scale=${scale}&format=${fmt}${suffixParam}`;
  });

  // Comment tool keyboard shortcut (C).
  // Handled in the keyboard listener below.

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
      else if (event.key === "o" || event.key === "O") setTool("circle");
      else if (event.key === "t" || event.key === "T") setTool("text");
      else if (event.key === "c" || event.key === "C") setTool("comment");
      if (event.shiftKey && event.key === "1") {
        event.preventDefault();
        zoomFit();
      }
    }

    // Escape: deselect and return to Select tool.
    if (event.key === "Escape") {
      event.preventDefault();
      clearSelection();
      setTool("select");
      return;
    }

    // Ctrl+G group, Ctrl+Shift+G ungroup.
    if ((event.ctrlKey || event.metaKey) && !event.altKey) {
      if (event.key === "g" && !event.shiftKey) {
        event.preventDefault();
        if (selectedIds.size >= 2) {
          groupSelected();
        }
        return;
      }
      if (event.key === "g" && event.shiftKey) {
        event.preventDefault();
        if (selectedId) {
          ungroupSelected();
        }
        return;
      }
    }

    // Ctrl+Shift+E export all frames, Ctrl+Shift+4 export selection.
    if ((event.ctrlKey || event.metaKey) && event.shiftKey) {
      if (event.key === "e") {
        event.preventDefault();
        exportAllFrames();
        return;
      }
      if (event.key === "4") {
        event.preventDefault();
        exportFrame();
        return;
      }
    }

    // ? opens shortcut help.
    if (event.key === "?") {
      event.preventDefault();
      toggleShortcutHelp();
      return;
    }
  });
  window.addEventListener("keyup", (event) => {
    keys.delete(event.code);
  });
}

// Start the app.
bindEvents();

// Restore dark mode from localStorage.
try {
  const saved = localStorage.getItem("mobile-ui-dark-mode");
  if (saved === "1") {
    darkMode = true;
    darkModeToggle.checked = true;
    document.body.classList.add("dark-mode");
  }
} catch {
  // Ignore errors.
}

loadFromServer("Ready. Add a frame to start.").catch((error) => {
  setStatus(error.message, true);
});
// Auto-save the session to localStorage every 30 seconds.
setInterval(saveSession, 30000);
