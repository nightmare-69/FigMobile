// Mobile UI Editor - browser logic.
// The browser draws the design. Flask stores the shapes and makes exports.

// Frame sizes for the dropdown.
const FRAME_PRESETS = {
  iphone14: { width: 390, height: 844 },
  android: { width: 412, height: 915 },
};
const MIN_FRAME = 100;
const MAX_FRAME = 2000;
const MIN_RECT = 10;

let shapes = [];       // All shapes, as Flask sends them.
let selectedId = null; // Id of the selected shape, or null.
let drag = null;       // Info about the current mouse drag.

// Short helper: get an element by id.
const $ = (id) => document.getElementById(id);

const workspace = $("workspace");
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

function frames() {
  return shapes.filter((shape) => shape.type === "frame").sort(byLayer);
}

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

function buildShape(shape, layerIndex) {
  const el = document.createElement("div");
  el.className = "shape" + (shape.id === selectedId ? " selected" : "");
  el.dataset.id = shape.id;
  el.title = shape.name;
  el.style.left = `${shape.x}px`;
  el.style.top = `${shape.y}px`;
  el.style.width = `${shape.width}px`;
  el.style.height = `${shape.height}px`;
  el.style.borderRadius = `${shape.radius}px`;
  el.style.background = hexToRgba(shape.color, shape.opacity);
  // CSS z-index starts at 1, so use the sorted position instead of raw z.
  el.style.zIndex = layerIndex + 1;
  return el;
}

function buildFrame(frame, layerIndex) {
  const el = document.createElement("div");
  el.className = "frame" + (frame.id === selectedId ? " selected" : "");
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
  childrenOf(frame.id).forEach((child, index) => {
    body.appendChild(buildShape(child, index));
  });
  el.appendChild(body);
  return el;
}

// Draw every frame and shape again from the shapes list.
function render() {
  workspace.querySelectorAll(".frame").forEach((el) => el.remove());

  const allFrames = frames();
  $("emptyHint").classList.toggle("hidden", allFrames.length > 0);
  allFrames.forEach((frame, index) => workspace.appendChild(buildFrame(frame, index)));

  updateWorkspaceSize();
  syncProperties();
}

// Only change the highlight. This avoids redrawing during a mouse click.
function updateSelectionClasses() {
  workspace.querySelectorAll(".frame, .shape").forEach((el) => {
    el.classList.toggle("selected", Number(el.dataset.id) === selectedId);
  });
}

function selectShape(id) {
  selectedId = id;
  updateSelectionClasses();
  syncProperties();
}

function clearSelection() {
  selectedId = null;
  updateSelectionClasses();
  syncProperties();
}

// Change one element while dragging or moving a slider, without a full redraw.
function previewSelected() {
  const shape = currentShape();
  if (!shape) return;

  let el;
  if (shape.type === "frame") {
    const frameEl = workspace.querySelector(`.frame[data-id="${shape.id}"]`);
    el = frameEl ? frameEl.querySelector(".frame-body") : null;
  } else {
    el = workspace.querySelector(`.shape[data-id="${shape.id}"]`);
  }
  if (!el) return;

  el.style.borderRadius = `${shape.radius}px`;
  el.style.background = hexToRgba(shape.color, shape.opacity);
}

function moveShapeElement(shape) {
  if (shape.type === "frame") {
    const frameEl = workspace.querySelector(`.frame[data-id="${shape.id}"]`);
    if (frameEl) {
      frameEl.style.left = `${shape.x}px`;
      frameEl.style.top = `${shape.y}px`;
    }
    updateWorkspaceSize();
  } else {
    const el = workspace.querySelector(`.shape[data-id="${shape.id}"]`);
    if (el) {
      el.style.left = `${shape.x}px`;
      el.style.top = `${shape.y}px`;
    }
  }

  // Keep the X and Y inputs in step while dragging.
  if (selectedId === shape.id) {
    $("propX").value = shape.x;
    $("propY").value = shape.y;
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
  // If a reload happens during a drag, keep the dragged shape at its mouse position.
  if (drag) {
    const dragged = findShape(drag.id);
    if (dragged) {
      dragged.x = drag.x;
      dragged.y = drag.y;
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

// The selected frame, or the frame of the selected rectangle. If nothing is
// selected, use the first frame.
function targetFrame() {
  const shape = currentShape();
  if (shape && shape.type === "frame") return shape;
  if (shape) {
    const parent = findShape(shape.parent);
    if (parent) return parent;
  }
  return frames()[0] || null;
}

async function addRectangle() {
  const frame = targetFrame();
  if (!frame) {
    setStatus("Add a frame first, then add a rectangle.", true);
    return;
  }

  try {
    const created = await api("/api/shapes", {
      method: "POST",
      body: JSON.stringify({ type: "rect", parent: frame.id }),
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
    // After deleting a rectangle, select its frame. A deleted frame selects nothing.
    selectedId = shape.type === "rect" && findShape(shape.parent) ? shape.parent : null;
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

  if (!shape) {
    propsForm.classList.add("hidden");
    noSelection.classList.remove("hidden");
    return;
  }

  propsForm.classList.remove("hidden");
  noSelection.classList.add("hidden");

  const isFrame = shape.type === "frame";
  $("selectedType").textContent = isFrame ? "Frame" : "Rectangle";
  $("selectedName").textContent = shape.name;
  $("selectedName").title = shape.name;

  $("propX").value = shape.x;
  $("propY").value = shape.y;
  $("propW").value = shape.width;
  $("propH").value = shape.height;
  $("propRadius").value = shape.radius;
  $("radiusValue").textContent = shape.radius;
  $("propOpacity").value = shape.opacity;
  $("opacityValue").textContent = `${shape.opacity}%`;
  $("propColorWheel").value = shape.color.toLowerCase();
  $("propColorHex").value = shape.color;

  if (isFrame) {
    setLimit("propX", 0, null);
    setLimit("propY", 0, null);
    setLimit("propW", MIN_FRAME, MAX_FRAME);
    setLimit("propH", MIN_FRAME, MAX_FRAME);
    $("sizeHint").textContent =
      "Click the frame or its label to select it. Drag it on the dark canvas to move it.";
  } else {
    const frame = findShape(shape.parent);
    const frameWidth = frame ? frame.width : MAX_FRAME;
    const frameHeight = frame ? frame.height : MAX_FRAME;
    setLimit("propX", 0, frameWidth - shape.width);
    setLimit("propY", 0, frameHeight - shape.height);
    setLimit("propW", MIN_RECT, frameWidth);
    setLimit("propH", MIN_RECT, frameHeight);
    $("sizeHint").textContent =
      `Inside ${frame ? frame.name : "its frame"}. X and Y start at the frame's top-left corner.`;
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
// Select and drag on the canvas
// ---------------------------------------------------------------------------

// Keep a dragged shape inside the canvas (for a frame) or its frame (for a rectangle).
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

function onPointerDown(event) {
  if (event.button !== 0) return; // Left mouse button only.

  // A property input may still have focus. Leave it first, so its "change"
  // event saves the typed value before the selection moves to another shape.
  const active = document.activeElement;
  if (active && propsForm.contains(active)) {
    active.blur();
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

  drag = {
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

  const position = clampPosition(shape, drag.originX + dx, drag.originY + dy);
  shape.x = drag.x = position.x;
  shape.y = drag.y = position.y;
  moveShapeElement(shape);
}

async function onPointerUp() {
  if (!drag) return;

  const finished = drag;
  drag = null;
  document.body.classList.remove("dragging");
  if (!finished.moved) return;

  const shape = findShape(finished.id);
  if (!shape) return;

  try {
    await api(`/api/shapes/${shape.id}`, {
      method: "PUT",
      body: JSON.stringify({ x: finished.x, y: finished.y }),
    });
    await loadFromServer(`Moved ${shape.name}.`);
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
    setStatus("Select a frame, or a rectangle inside it, to export.", true);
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

function bindEvents() {
  presetSelect.addEventListener("change", () => {
    customSize.classList.toggle("hidden", presetSelect.value !== "custom");
  });

  $("addFrameBtn").addEventListener("click", addFrame);
  $("addRectBtn").addEventListener("click", addRectangle);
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
    if (event.key === "Enter" && event.target.tagName !== "BUTTON") {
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
    if (!shape) return;
    shape.radius = Number(event.target.value);
    $("radiusValue").textContent = shape.radius;
    previewSelected();
  });
  $("propRadius").addEventListener("change", (event) => {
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
