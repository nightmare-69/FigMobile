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
| Ctrl + Z | Undo |
| Ctrl + Y | Redo |
| Ctrl + C | Copy the selected item |
| Ctrl + V | Paste into the selected frame |
| Ctrl + D | Duplicate the selected item |
| Delete   | Delete the selected item(s) |
| Arrow keys | Nudge the selection 1 px |
| Shift + Arrow keys | Nudge 10 px |
| Shift + click | Add to / remove from the selection (multi-select) |
| Space + drag | Pan the canvas |
| Middle mouse drag | Pan the canvas |
| Ctrl + scroll | Zoom in / out |
| Alt + drag | Temporarily turn off 4 px grid snap |
| V / F / R / C / T | Switch to Select / Frame / Rectangle / Circle / Text tool |

## Features

- Layers panel with a real tree: frames are parents, children indented per level,
  frames collapse/expand with ▸ / ▾.
- Light theme: canvas #f5f5f7, panels #ffffff, accent #0a84ff.
- Floating bottom toolbar: Select, Frame, Rectangle, Circle, Text.
- Top bar: frame-size dropdown, Save, Load, Format, Export.
- Undo / redo history stack (server-side).
- Copy, paste (into the selected frame), duplicate.
- Multi-select: move, delete and align several items at once.
- Align: left, center, right, top, middle, bottom.
- Snap to a 4 px grid while dragging (hold Alt to disable).
- Properties panel: position, size, rotation, name, border radius, opacity,
  fill color (wheel + hex + recent colors), text content / size / weight /
  color / alignment, frame clip-content toggle, bring to front / send to back.
- Canvas quality: zoom with percentage, pan, rulers, live size tooltip while
  resizing, accent-colored handles.
- Export: selected frame or all frames as PNG/JPEG; single items at 1x, 2x, 3x.
- Save / load design as JSON; auto-save to localStorage every 30 seconds with
  a "Restore last session" banner; import a PNG/JPG as an image item.
- Developer mode: toggle in the top bar shows a code panel with the HTML and
  CSS of the selected item; the CSS is editable and applies to the item.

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
