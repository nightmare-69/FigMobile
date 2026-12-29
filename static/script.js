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

// Labels and icons for each shape type (used in Layers and Properties).
const TYPE_LABELS = { frame: "Frame", rect: "Rectangle", circle: "Circle", text: "Text" };
const TYPE_ICONS = { frame: "▢", rect: "▭", circle: "◯", text: "T" };

let shapes = [];       // All shapes, as Flask sends them.
let selectedId = null; // Id of the selected shape, or null.
let drag = null;       // Info about the current mouse drag or resize.
let layerDragId = null; // Id of the Layers row being dragged.

// Short helper: get an element by id.
const $ = (id) => document.getElementById(id);

const workspace = $("workspace");
const layersList = $("layersList");
const presetSelect = $("preset");
const customSize = $("customSize");
const customWidth = $("customWidth");
const customHeight = $("customHeight");
const propsForm = $("propsForm");
const noSelection = $("noSelection");
const loadFile = $("loadFile");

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
  // Wait a moment before freeing the URL, so the download can start.
  setTimeout(() => URL.revokeObjectURL(url), 1000);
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

// Add the 8 small resize handles to a selected item.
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
    (shape.id === selectedId ? " selected" : "") +
    (shape.locked ? " locked" : "");
  el.dataset.id = shape.id;
  el.title = shape.name;
  el.style.left = `${shape.x}px`;
  el.style.top = `${shape.y}px`;
  el.style.width = `${shape.width}px`;
  el.style.height = `${shape.height}px`;
  // CSS z-index starts at 1, so use the sorted position instead of raw z.
  el.style.zIndex = layerIndex + 1;

  if (shape.type === "text") {
    // Text has no box color. It shows text, font size and text color.
    el.style.fontSize = `${shape.font_size}px`;
    el.style.color = shape.text_color;
    el.style.opacity = shape.opacity / 100;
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

  if (shape.id === selectedId && !shape.locked) appendHandles(el);
  return el;
}

function buildFrame(frame, layerIndex) {
  const el = document.createElement("div");
  el.className = "frame" + (frame.id === selectedId ? " selected" : "") +
    (frame.locked ? " locked" : "");
  el.dataset.id = frame.id;
  el.style.left = `${frame.x}px`;
  el.style.top = `${frame.y}px`;
  el.style.width = `${frame.width}px`;
  el.style.height = `${frame.height}px`;
  el.style.zIndex = layerIndex + 1;

  const label = document.createElement("div");
  label.className = "frame-label";
  label.textContent = `${frame.name} · ${frame.width} × ${frame.height}`;
  el.appendChild(label);

  const body = document.createElement("div");
  body.className = "frame-body";
  body.style.borderRadius = `${frame.radius}px`;
  body.style.background = hexToRgba(frame.color, frame.opacity);

  // Shapes are inside .frame-body, so the frame clips them.
  // Hidden shapes are not drawn, but they still show in Layers.
  childrenOf(frame.id)
    .filter((child) => child.visible)
    .forEach((child, index) => body.appendChild(buildShape(child, index)));
  el.appendChild(body);

  // Frame handles sit outside .frame-body, so they are not clipped.
  if (frame.id === selectedId && !frame.locked) appendHandles(el);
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
}

function selectShape(id) {
  selectedId = id;
  render();
}

function clearSelection() {
  selectedId = null;
  render();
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
    return;
  }

  const el = workspace.querySelector(`.shape[data-id="${shape.id}"]`);
  if (!el) return;

  if (shape.type === "text") {
    el.style.fontSize = `${shape.font_size}px`;
    el.style.color = shape.text_color;
    el.style.opacity = shape.opacity / 100;
    const span = el.querySelector(".shape-text");
    if (span) span.textContent = shape.text;
  } else if (shape.type === "circle") {
    el.style.borderRadius = "50%";
    el.style.background = hexToRgba(shape.color, shape.opacity);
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

  // Keep the X, Y, Width and Height inputs in step while dragging.
  if (selectedId === shape.id) {
    $("propX").value = shape.x;
    $("propY").value = shape.y;
    $("propW").value = shape.width;
    $("propH").value = shape.height;
  }
}

// ---------------------------------------------------------------------------
// Layers panel
// ---------------------------------------------------------------------------

function renderLayers() {
  layersList.innerHTML = "";
  const allFrames = frames().slice().reverse(); // Front layer on top.

  for (const frame of allFrames) {
    layersList.appendChild(buildLayerRow(frame, false));
    const children = childrenOf(frame.id).slice().reverse();
    for (const child of children) layersList.appendChild(buildLayerRow(child, true));
  }
}

function buildLayerRow(shape, isChild) {
  const row = document.createElement("div");
  row.className = "layer-row" +
    (isChild ? " child" : "") +
    (shape.id === selectedId ? " selected" : "") +
    (shape.visible ? "" : " is-hidden");
  row.dataset.id = shape.id;
  row.draggable = true;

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

  // Type icon: Frame, Rectangle, Circle or Text.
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
    if (selectedId !== shape.id) selectShape(shape.id);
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

  // The panel shows front layers first. Build that list, move the dragged row
  // to the target row's place, then turn the list back (back layer first).
  const group = (target.parent === null ? frames() : childrenOf(target.parent))
    .slice().reverse();
  const displayed = group.filter((item) => item.id !== dragged.id);
  const targetIndex = displayed.findIndex((item) => item.id === target.id);
  displayed.splice(targetIndex, 0, dragged);
  const backToFront = displayed.slice().reverse();
  const index = backToFront.findIndex((item) => item.id === dragged.id);

  try {
    // index 0 is the back layer in brain.py.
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
  if (!findShape(selectedId)) {
    selectedId = null;
  }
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
    // Show the real saved state again.
    loadFromServer(null).catch(() => {});
  }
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

async function addFrame() {
  try {
    const size = frameSizeFromToolbar();
    const created = await api("/api/shapes", {
      method: "POST",
      body: JSON.stringify({ type: "frame", width: size.width, height: size.height }),
    });
    selectedId = created.id;
    await loadFromServer(`${created.name} added.`);
    scrollToFrame(created.id);
  } catch (error) {
    setStatus(error.message, true);
  }
}

// The selected frame, or the frame of the selected shape. If nothing is
// selected, use the first visible frame.
function targetFrame() {
  const shape = currentShape();
  if (shape && shape.type === "frame") return shape;
  if (shape) {
    const parent = findShape(shape.parent);
    if (parent) return parent;
  }
  const allFrames = frames();
  return allFrames.find((frame) => frame.visible) || allFrames[0] || null;
}

// Add a Rectangle, Circle or Text inside the target frame.
async function addItem(kind) {
  const frame = targetFrame();
  if (!frame) {
    setStatus(`Add a frame first, then add a ${TYPE_LABELS[kind].toLowerCase()}.`, true);
    return;
  }

  try {
    const created = await api("/api/shapes", {
      method: "POST",
      body: JSON.stringify({ type: kind, parent: frame.id }),
    });
    selectedId = created.id;
    await loadFromServer(`${created.name} added to ${frame.name}.`);
  } catch (error) {
    setStatus(error.message, true);
  }
}

async function changeLayer(direction) {
  const shape = currentShape();
  if (!shape) return;

  try {
    await api(`/api/shapes/${shape.id}/${direction}`, { method: "POST" });
    const message = direction === "front"
      ? `${shape.name} is now in front.`
      : `${shape.name} is now at the back.`;
    await loadFromServer(message);
  } catch (error) {
    setStatus(error.message, true);
  }
}

async function deleteSelected() {
  const shape = currentShape();
  if (!shape) return;

  try {
    await api(`/api/shapes/${shape.id}`, { method: "DELETE" });
    // After deleting a shape, select its frame. A deleted frame selects nothing.
    selectedId = shape.type !== "frame" && findShape(shape.parent) ? shape.parent : null;
    await loadFromServer(`${shape.name} deleted.`);
  } catch (error) {
    setStatus(error.message, true);
  }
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
  const shape = currentShape();
  $("colorError").classList.add("hidden");
  $("textColorError").classList.add("hidden");

  if (!shape) {
    propsForm.classList.add("hidden");
    noSelection.classList.remove("hidden");
    return;
  }

  propsForm.classList.remove("hidden");
  noSelection.classList.add("hidden");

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
  $("propRadius").value = shape.radius;
  $("propRadius").disabled = isCircle; // A circle always keeps radius 50.
  $("radiusValue").textContent = shape.radius;
  $("propOpacity").value = shape.opacity;
  $("opacityValue").textContent = `${shape.opacity}%`;
  $("propColorWheel").value = shape.color.toLowerCase();
  $("propColorHex").value = shape.color;

  // Text options are shown only for a Text item.
  $("textFields").classList.toggle("hidden", !isText);
  if (isText) {
    $("propText").value = shape.text;
    $("propFontSize").value = shape.font_size;
    $("propTextColorWheel").value = shape.text_color.toLowerCase();
    $("propTextColorHex").value = shape.text_color;
  }

  // A locked item can not be moved or resized. Unlock it in Layers first.
  $("propX").disabled = shape.locked;
  $("propY").disabled = shape.locked;
  $("propW").disabled = shape.locked;
  $("propH").disabled = shape.locked;

  if (shape.locked) {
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
      // Corner handle: scale both sides by the side that moved more.
      const wScale = (right - left) / orig.width;
      const hScale = (bottom - top) / orig.height;
      const scale = Math.abs(wScale - 1) >= Math.abs(hScale - 1) ? wScale : hScale;
      const width = Math.max(1, orig.width * scale);
      const height = Math.max(1, orig.height * scale);
      if (dir.includes("w")) left = right - width; else right = left + width;
      if (dir.includes("n")) top = bottom - height; else bottom = top + height;
    } else if (horizontal) {
      // Edge handle left or right: change height too.
      const height = (right - left) / ratio;
      if (dir.includes("n")) top = bottom - height; else bottom = top + height;
    } else if (vertical) {
      // Edge handle top or bottom: change width too.
      const width = (bottom - top) * ratio;
      if (dir.includes("w")) left = right - width; else right = left + width;
    }
  }

  // Stay inside the frame (or the canvas for a frame).
  left = Math.max(0, left);
  top = Math.max(0, top);
  if (!isFrame) {
    right = Math.min(maxW, right);
    bottom = Math.min(maxH, bottom);
  }

  // Minimum size, then maximum size for frames.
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

function onPointerDown(event) {
  if (event.button !== 0) return; // Left mouse button only.

  // A property input may still have focus. Leave it first, so its "change"
  // event saves the typed value before the selection moves to another shape.
  const active = document.activeElement;
  if (active && propsForm.contains(active)) {
    active.blur();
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
    if (selectedId !== id) selectShape(id);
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

  // Clicked empty canvas: remove the selection.
  if (!shapeEl && !frameEl) {
    if (selectedId !== null) clearSelection();
    return;
  }

  // A shape is found first, so a click on a rectangle selects the rectangle.
  const id = Number((shapeEl || frameEl).dataset.id);
  const shape = findShape(id);
  if (!shape) return;

  event.preventDefault();
  if (selectedId !== id) selectShape(id);
  if (shape.locked) return; // Selected, but it can not move.

  drag = {
    mode: "move",
    id: shape.id,
    startX: event.clientX,
    startY: event.clientY,
    originX: shape.x,
    originY: shape.y,
    x: shape.x, // Latest position while dragging.
    y: shape.y,
    moved: false,
  };
  document.body.classList.add("dragging");
}

function onPointerMove(event) {
  if (!drag) return;

  const dx = event.clientX - drag.startX;
  const dy = event.clientY - drag.startY;
  if (!drag.moved && Math.abs(dx) < 3 && Math.abs(dy) < 3) return;
  drag.moved = true;

  const shape = findShape(drag.id);
  if (!shape) return;

  if (drag.mode === "resize") {
    const geom = resizeGeometry(shape, drag, dx, dy, event.shiftKey);
    drag.geom = geom;
    Object.assign(shape, geom);
    updateGeometryElement(shape);
    return;
  }

  const position = clampPosition(shape, drag.originX + dx, drag.originY + dy);
  shape.x = drag.x = position.x;
  shape.y = drag.y = position.y;
  updateGeometryElement(shape);
}

async function onPointerUp() {
  if (!drag) return;

  const finished = drag;
  drag = null;
  document.body.classList.remove("dragging");
  if (!finished.moved) return;

  const shape = findShape(finished.id);
  if (!shape) return;

  const body = finished.mode === "resize"
    ? finished.geom
    : { x: finished.x, y: finished.y };

  try {
    await api(`/api/shapes/${shape.id}`, {
      method: "PUT",
      body: JSON.stringify(body),
    });
    await loadFromServer(
      finished.mode === "resize" ? `Resized ${shape.name}.` : `Moved ${shape.name}.`
    );
  } catch (error) {
    setStatus(error.message, true);
    loadFromServer(null).catch(() => {});
  }
}

function onPointerCancel() {
  if (!drag) return;
  drag = null;
  document.body.classList.remove("dragging");
  loadFromServer(null).catch(() => {});
}

// ---------------------------------------------------------------------------
// Save, load and export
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
    selectedId = null;
    await loadFromServer(`Loaded ${file.name}.`);
  } catch (error) {
    setStatus(error.message, true);
  }
}

async function exportFrame() {
  const shape = currentShape();
  let frame = null;
  if (shape) {
    frame = shape.type === "frame" ? shape : findShape(shape.parent);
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

// ---------------------------------------------------------------------------
// Connect HTML controls to the functions above
// ---------------------------------------------------------------------------

// Check and save a text color from the hex box.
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

  $("frontBtn").addEventListener("click", () => changeLayer("front"));
  $("backBtn").addEventListener("click", () => changeLayer("back"));
  $("deleteBtn").addEventListener("click", deleteSelected);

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

  // Font size: preview while typing, save on change.
  $("propFontSize").addEventListener("change", (event) => {
    const shape = currentShape();
    const value = Number(event.target.value);
    if (!shape || event.target.value.trim() === "" || !Number.isFinite(value)) {
      syncProperties();
      return;
    }
    savePatch({ font_size: clamp(Math.round(value), MIN_FONT, MAX_FONT) });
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
    savePatch({ text_color: event.target.value });
  });
  $("propTextColorHex").addEventListener("change", (event) => {
    changeTextColorHex(event.target);
  });

  // Mouse and touch dragging on the canvas.
  workspace.addEventListener("pointerdown", onPointerDown);
  window.addEventListener("pointermove", onPointerMove);
  window.addEventListener("pointerup", onPointerUp);
  window.addEventListener("pointercancel", onPointerCancel);
  window.addEventListener("blur", onPointerCancel);
}

// Start the app.
bindEvents();
loadFromServer("Ready. Add a frame to start.").catch((error) => {
  setStatus(error.message, true);
});
