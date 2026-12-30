# Mobile UI Editor

A tiny drag-and-drop mobile UI design editor. Flask serves the shapes on the
server (`brain.py`) and makes image exports with Pillow; the browser
(`static/script.js`) draws the canvas, layers and properties panels.

## Setup

1. Create a virtual environment:

   ```sh
   python -m venv venv
   .\venv\Scripts\Activate.ps1     # Windows PowerShell
   # or: source venv/bin/activate  # Mac / Linux
   ```

2. Install dependencies:

   ```sh
   pip install -r requirements.txt
   ```

3. Start the app:

   ```sh
   python app.py
   ```

4. Open: http://127.0.0.1:5000

## Folder structure

```
mobile-ui-editor/
├── app.py              # Flask server and API routes
├── brain.py            # Shape logic, history and tests run without Flask
├── test_brain.py       # Tests for brain.py (run with: python test_brain.py)
├── requirements.txt    # flask, pillow
├── static/
│   ├── style.css       # Light theme and layout
│   └── script.js       # Browser logic: canvas, layers, tools, shortcuts
├── templates/
│   └── index.html      # Single page: toolbar, canvas, panels
└── README.md
```

## Keyboard shortcuts

| Shortcut | Action |
|----------|--------|
| V | Select tool |
| F | Frame tool |
| R | Rectangle tool |
| O | Circle tool |
| T | Text tool |
| Escape | Deselect / return to Select tool |
| Ctrl + Z | Undo |
| Ctrl + Y | Redo |
| Ctrl + C | Copy the selected item |
| Ctrl + V | Paste into the selected frame |
| Ctrl + D | Duplicate the selected item |
| Ctrl + G | Group selected items |
| Ctrl + Shift + G | Ungroup |
| Ctrl + Shift + E | Export all frames |
| Ctrl + Shift + 4 | Export selected frame/item |
| Delete | Delete the selected item(s) |
| Arrow keys | Nudge the selection 1 px |
| Shift + Arrow keys | Nudge 10 px |
| Shift + click | Add to / remove from the selection (multi-select) |
| Space + drag | Pan the canvas |
| Middle mouse drag | Pan the canvas |
| Ctrl + scroll | Zoom toward the pointer |
| Alt + drag | Temporarily turn off grid snap |
| Shift + 1 | Zoom to fit |
| ? | Show shortcut help panel |

## Frame presets

The frame-size dropdown includes presets grouped by platform:

| Group | Preset | Size |
|-------|--------|------|
| iPhone | iPhone 14 / 15 | 390 × 844 |
| iPhone | iPhone 14 Pro Max | 430 × 932 |
| iPhone | iPhone SE | 375 × 667 |
| Android | Pixel 7 | 412 × 915 |
| Android | Samsung Galaxy S23 | 360 × 780 |
| Tablet | iPad | 768 × 1024 |
| Custom | Custom | Enter your own W × H |

Choosing a preset resizes the selected frame (keeping its position). Presets
are defined in `brain.py` (`FRAME_PRESETS`) and mirrored in
`static/script.js`.

## Layout grid

The Grid checkbox (top bar) enables a layout grid on the selected frame.
Grid settings live in the Properties panel > Grid section (frames only):

- **Columns**: count, gutter, margin — draws vertical guide lines.
- **Rows**: count — draws horizontal guide lines.
- **Pixel grid**: size 4 or 8 px — draws a dotted grid.
- **Include in export**: when checked, grid lines are baked into PNG/JPEG export.

Grid settings are saved with the frame and survive Save / Load. When the grid
is on, dragging and resizing snap to the pixel size (hold Alt to disable snap).

## Constraints

Constraints control how child items move and resize when their parent frame
changes size. Set them in the Properties panel > Constraints section (child
items only):

- **Left**: X stays fixed when the frame width changes.
- **Center**: X stays centered horizontally.
- **Right**: Right edge stays pinned to the frame's right edge.
- **Scale**: X and width scale proportionally with the frame width.
- Same options apply vertically (Top, Center, Bottom, Scale).

Constraints are applied automatically when you resize a frame (via the
Properties panel, bottom toolbar tools, or frame presets).

## Min / Max Size Limits

Set minimum and maximum width/height for any item in the Properties panel >
Layout section (Min W, Min H, Max W, Max H). Resizing and typed values are
clamped to these limits. Default minimum is 10 px.

## Color Variables

Color variables let you define named colors (e.g. brand-primary #0a84ff,
surface #ffffff, text #1d1d1f) and reuse them across multiple items. Manage
variables via the "Manage" button next to the Variable dropdown in the top bar.

In the Fill section, choose a variable from the dropdown instead of a hex
color. Changing a variable's value updates every item that uses it, live on
the canvas. Variables are saved with the design and survive Save / Load.

## Dark Mode

Toggle dark mode with the "Dark mode" switch in the top bar. It flips the
editor UI colors (panels, text, rulers) and also flips frame backgrounds that
use the "surface" color variable. The toggle state is saved in localStorage
and restored on startup.

## Features

- Figma-style canvas: infinite-style pan/zoom, zoom toward pointer,
  dot grid that scales with zoom, rulers, smart guides while dragging.
- Selection: #0a84ff outline with 8 white/blue handles, hover outline,
  marquee selection (drag on empty canvas), size/position label while dragging.
- Layers panel: compact rows, search box, right-click context menu
  (duplicate, delete, bring to front, send to back, group, lock),
  eye/lock icons on hover.
- Properties panel: collapsible sections (Layout, Appearance, Fill, Stroke,
  Effects, Frame, Text, Constraints), lock aspect ratio toggle, compact inputs,
  min/max size limits, constraint dropdowns.
- Light theme: canvas #f5f5f7, panels #ffffff, accent #0a84ff. Dark mode
  toggle in the top bar flips UI colors and frame backgrounds using the
  "surface" color variable.
- Top bar: editable file name, frame-size dropdown, Save, Load, Format, Export,
  variable management, dark mode toggle.
- Undo / redo history stack (server-side).
- Copy, paste (into the selected frame), duplicate, group/ungroup.
- Multi-select: move, delete and align several items at once.
- Align: left, center, right, top, middle, bottom.
- Snap to a 4 px grid while dragging (hold Alt to disable).
- Constraints: Left/Center/Right/Scale (horizontal) and Top/Center/Bottom/Scale
  (vertical) control how children resize when the parent frame changes size.
- Properties panel: position, size, rotation, name, border radius, opacity,
  fill color (swatch + wheel + hex + variable dropdown + recent colors),
  stroke color/width, drop shadow (on/off, blur), text content / size / weight /
  color / alignment, frame clip-content toggle, bring to front / send to back.
- Canvas quality: zoom with percentage, pan, rulers, live size tooltip while
  resizing, accent-colored handles, zoom to fit button.
- Export: selected frame or all frames as PNG/JPEG; single items at 1x, 2x, 3x.
- Save / load design as JSON; auto-save to localStorage every 30 seconds with
  "Saved" status and "Restore last session" banner; import a PNG/JPG as image.
- Developer mode: toggle in the top bar shows a code panel with HTML/CSS,
  editable CSS applies to the item.

## Running the tests

```sh
python test_brain.py
```

or with pytest:

```sh
python -m pytest
```

## License

This is a small learning project; use it freely.
