"""Flask server for Mobile UI Editor.

Start it with:  python app.py
Then open:      http://127.0.0.1:5000
"""

import base64
from io import BytesIO
import json
import re

from flask import Flask, Response, jsonify, render_template, request, send_file
from PIL import Image, ImageDraw, ImageFont

from brain import Brain

app = Flask(__name__)
brain = Brain()  # One design in memory for this small learning app.


# ---------------------------------------------------------------------------
# Pillow export helpers
# ---------------------------------------------------------------------------

def _hex_to_rgba(color, opacity):
    """Turn '#6C63FF' and opacity 100 into (r, g, b, 255)."""
    color = color.lstrip("#")
    red, green, blue = (int(color[i:i + 2], 16) for i in (0, 2, 4))
    return (red, green, blue, round(255 * opacity / 100))


def _draw_rounded(canvas, x, y, width, height, radius, color, opacity):
    """Draw one rounded rectangle on a separate layer, then blend it on the canvas."""
    layer = Image.new("RGBA", canvas.size, (0, 0, 0, 0))
    box = (x, y, x + width - 1, y + height - 1)
    safe_radius = min(radius, width // 2, height // 2)
    ImageDraw.Draw(layer).rounded_rectangle(
        box, radius=safe_radius, fill=_hex_to_rgba(color, opacity)
    )
    return Image.alpha_composite(canvas, layer)


def _draw_ellipse(canvas, x, y, width, height, color, opacity):
    """Draw a circle or oval on a separate layer, then blend it on the canvas."""
    layer = Image.new("RGBA", canvas.size, (0, 0, 0, 0))
    box = (x, y, x + width - 1, y + height - 1)
    ImageDraw.Draw(layer).ellipse(box, fill=_hex_to_rgba(color, opacity))
    return Image.alpha_composite(canvas, layer)


def _draw_text(canvas, x, y, text, font_size, color, opacity):
    """Draw text on a separate layer, then blend it on the canvas."""
    layer = Image.new("RGBA", canvas.size, (0, 0, 0, 0))
    try:
        font = ImageFont.load_default(size=font_size)
    except TypeError:  # Very old Pillow has no size option.
        font = ImageFont.load_default()
    ImageDraw.Draw(layer).multiline_text(
        (x, y), text, fill=_hex_to_rgba(color, opacity), font=font
    )
    return Image.alpha_composite(canvas, layer)


def _data_url_to_image(data_url):
    """Turn 'data:image/png;base64,....' into a Pillow image, or None."""
    if not data_url or "," not in data_url:
        return None
    _, b64 = data_url.split(",", 1)
    raw = base64.b64decode(b64)
    return Image.open(BytesIO(raw)).convert("RGBA")


def _draw_image(canvas, x, y, width, height, src):
    """Paste an imported image into the canvas, stretched to the item's box."""
    image = _data_url_to_image(src)
    if image is None:
        return canvas
    image = image.resize((max(1, width), max(1, height)), Image.LANCZOS)
    layer = Image.new("RGBA", canvas.size, (0, 0, 0, 0))
    layer.paste(image, (x, y))
    return Image.alpha_composite(canvas, layer)


def render_frame(frame, shapes, fmt):
    """Make a PNG or JPEG image of one frame and its shapes."""
    width, height = frame["width"], frame["height"]
    canvas = Image.new("RGBA", (width, height), (0, 0, 0, 0))

    # 1. Draw the frame background first.
    canvas = _draw_rounded(
        canvas, 0, 0, width, height,
        frame["radius"], frame["color"], frame["opacity"]
    )

    # 2. Draw visible shapes from back to front (small z first).
    children = sorted(
        (shape for shape in shapes
         if shape["parent"] == frame["id"] and shape.get("visible", True)),
        key=lambda shape: (shape["z"], shape["id"]),
    )
    for child in children:
        # Keep the drawing inside the frame even if the data has old values.
        x = max(0, min(child["x"], width - 1))
        y = max(0, min(child["y"], height - 1))
        child_width = max(1, min(child["width"], width - x))
        child_height = max(1, min(child["height"], height - y))
        if child["type"] == "circle":
            canvas = _draw_ellipse(
                canvas, x, y, child_width, child_height,
                child["color"], child["opacity"]
            )
        elif child["type"] == "text":
            canvas = _draw_text(
                canvas, x, y, child.get("text", ""),
                child.get("font_size", 16), child.get("text_color", "#000000"),
                child["opacity"]
            )
        elif child["type"] == "image":
            canvas = _draw_image(
                canvas, x, y, child_width, child_height, child.get("src", "")
            )
        else:
            canvas = _draw_rounded(
                canvas, x, y, child_width, child_height,
                child["radius"], child["color"], child["opacity"]
            )

    # Draw the layout grid over the frame if enabled and export includes it.
    if frame.get("grid_enabled") and frame.get("include_grid_export"):
        canvas = _draw_grid(canvas, frame)

    output = BytesIO()
    if fmt == "png":
        # PNG keeps transparency outside rounded corners.
        canvas.save(output, format="PNG")
    else:
        # JPEG has no transparency, so put the frame on a white background.
        white = Image.new("RGBA", canvas.size, (255, 255, 255, 255))
        flat = Image.alpha_composite(white, canvas).convert("RGB")
        flat.save(output, format="JPEG", quality=95)

    output.seek(0)
    return output


def _draw_grid(canvas, frame):
    """Draw layout grid lines over the frame canvas."""
    from PIL import ImageDraw
    width, height = frame["width"], frame["height"]
    overlay = Image.new("RGBA", canvas.size, (0, 0, 0, 0))
    draw = ImageDraw.Draw(overlay)
    g = frame
    color = (10, 132, 255, 90)  # Light blue with transparency

    if g.get("grid_type") == "columns":
        cols = max(1, int(g.get("grid_columns", 4)))
        gutter = int(g.get("grid_gutter", 20))
        margin = int(g.get("grid_margin", 20))
        available = width - 2 * margin
        if available > 0 and cols > 1:
            col_w = available / cols
            for i in range(1, cols):
                x = int(margin + i * col_w)
                draw.line([(x, 0), (x, height)], fill=color, width=1)
    elif g.get("grid_type") == "rows":
        rows = max(1, int(g.get("grid_rows", 4)))
        gutter = int(g.get("grid_gutter", 20))
        margin = int(g.get("grid_margin", 20))
        available = height - 2 * margin
        if available > 0 and rows > 1:
            row_h = available / rows
            for i in range(1, rows):
                y = int(margin + i * row_h)
                draw.line([(0, y), (width, y)], fill=color, width=1)
    elif g.get("grid_type") == "pixel":
        size = max(1, int(g.get("grid_pixel_size", 4)))
        for x in range(size, width, size):
            draw.line([(x, 0), (x, height)], fill=color, width=1)
        for y in range(size, height, size):
            draw.line([(0, y), (width, y)], fill=color, width=1)

    return Image.alpha_composite(canvas, overlay)


def _file_stem(name):
    """Make a safe file name from a frame name."""
    stem = re.sub(r"[^a-zA-Z0-9]+", "-", name).strip("-").lower()
    return stem[:40] or "frame"


def _json_object():
    """Read a JSON object from the request, or stop with a clear error."""
    data = request.get_json(silent=True)
    if not isinstance(data, dict):
        raise ValueError("Send a JSON object.")
    return data


# ---------------------------------------------------------------------------
# Errors become JSON messages that the browser can show.
# ---------------------------------------------------------------------------

@app.errorhandler(ValueError)
def handle_bad_value(error):
    return jsonify({"error": str(error)}), 400


@app.errorhandler(KeyError)
def handle_missing_shape(error):
    message = error.args[0] if error.args else "Shape not found."
    return jsonify({"error": str(message)}), 404


# ---------------------------------------------------------------------------
# Pages and API routes
# ---------------------------------------------------------------------------

@app.get("/")
def index():
    return render_template("index.html")


@app.get("/api/shapes")
def get_shapes():
    """Return all shapes, from back to front."""
    return jsonify(brain.list_shapes())


@app.post("/api/shapes")
def add_shape():
    """Add a frame or a rectangle."""
    shape = brain.add_shape(_json_object())
    return jsonify(shape), 201


@app.put("/api/shapes/<int:shape_id>")
def update_shape(shape_id):
    """Change position, size, style or name."""
    shape = brain.update_shape(shape_id, _json_object())
    return jsonify(shape)


@app.put("/api/shapes/<int:shape_id>/order")
def reorder_shape(shape_id):
    """Move a shape inside its layer group. index 0 is the back."""
    index = _json_object().get("index")
    if index is None:
        raise ValueError("Send an index number.")
    return jsonify(brain.move_shape(shape_id, index))


@app.post("/api/shapes/<int:shape_id>/front")
def bring_to_front(shape_id):
    return jsonify(brain.bring_to_front(shape_id))


@app.post("/api/shapes/<int:shape_id>/back")
def send_to_back(shape_id):
    return jsonify(brain.send_to_back(shape_id))


@app.delete("/api/shapes/<int:shape_id>")
def delete_shape(shape_id):
    deleted_ids = brain.delete_shape(shape_id)
    return jsonify({"deleted": deleted_ids})


@app.get("/api/export/<int:frame_id>")
def export_frame(frame_id):
    """Download one frame as PNG or JPEG."""
    fmt = request.args.get("format", "png").lower()
    if fmt == "jpeg":
        fmt = "jpg"
    if fmt not in ("png", "jpg"):
        raise ValueError("Format must be png or jpg.")

    frame = brain.get_shape(frame_id)
    if frame["type"] != "frame":
        raise ValueError("Only a frame can be exported.")

    image = render_frame(frame, brain.list_shapes(), fmt)
    filename = _file_stem(frame["name"]) + "." + fmt
    mimetype = "image/png" if fmt == "png" else "image/jpeg"
    return send_file(
        image, mimetype=mimetype, as_attachment=True, download_name=filename
    )


@app.get("/api/save")
def save_design():
    """Download the whole design as a JSON file."""
    payload = json.dumps({
        "version": 1,
        "color_variables": brain.list_color_variables(),
        "shapes": brain.list_shapes(),
    }, indent=2)
    return Response(
        payload,
        mimetype="application/json",
        headers={"Content-Disposition": 'attachment; filename="design.json"'},
    )


@app.post("/api/load")
def load_design():
    """Replace the design with JSON from a saved file."""
    raw = request.get_json(silent=True)
    if raw is None:
        raise ValueError("Send a JSON design file.")
    saved = brain.load_shapes(raw)
    return jsonify({
        "shapes": saved,
        "color_variables": brain.list_color_variables(),
    })


# ---------------------------------------------------------------------------
# Undo / redo
# ---------------------------------------------------------------------------

@app.post("/api/undo")
def undo_design():
    """Undo the last change."""
    shapes = brain.undo()
    if shapes is None:
        return jsonify({"shapes": brain.list_shapes(), "undone": False})
    return jsonify({"shapes": shapes, "undone": True})


@app.post("/api/redo")
def redo_design():
    """Re-do the last undone change."""
    shapes = brain.redo()
    if shapes is None:
        return jsonify({"shapes": brain.list_shapes(), "redone": False})
    return jsonify({"shapes": shapes, "redone": True})


# ---------------------------------------------------------------------------
# Copy / paste / duplicate
# ---------------------------------------------------------------------------

@app.post("/api/shapes/<int:shape_id>/copy")
def copy_shape(shape_id):
    """Copy a shape to the clipboard."""
    brain.copy_shape(shape_id)
    return jsonify({"ok": True})


@app.post("/api/duplicate/<int:shape_id>")
def duplicate_shape(shape_id):
    """Copy a shape and paste it right after the original."""
    shape = brain.duplicate_shape(shape_id)
    return jsonify(shape), 201


@app.post("/api/paste")
def paste_shape():
    """Paste the copied shape into a frame (body: {"parent": frame_id})."""
    data = _json_object()
    parent = data.get("parent")
    shape = brain.paste_into(parent)
    return jsonify(shape), 201


# ---------------------------------------------------------------------------
# Align
# ---------------------------------------------------------------------------

@app.post("/api/align")
def align_shapes():
    """Line up selected shapes (body: {"ids": [...], "alignment": "left"})."""
    data = _json_object()
    ids = data.get("ids")
    alignment = data.get("alignment")
    if not isinstance(ids, list) or not alignment:
        raise ValueError("Send 'ids' (a list) and 'alignment'.")
    shapes = brain.align_shapes(ids, alignment)
    return jsonify({"shapes": shapes})


# ---------------------------------------------------------------------------
# Group / ungroup
# ---------------------------------------------------------------------------

@app.post("/api/group")
def group_shapes():
    """Group selected shapes (body: {"ids": [...]}) so they move as one."""
    data = _json_object()
    ids = data.get("ids")
    if not isinstance(ids, list) or len(ids) < 2:
        raise ValueError("Send 'ids' with at least two shape ids.")
    shapes = brain.group_shapes(ids)
    return jsonify({"shapes": shapes})


@app.post("/api/shapes/<int:shape_id>/ungroup")
def ungroup_shape(shape_id):
    """Ungroup a shape (removes the group from every shape in it)."""
    shapes = brain.ungroup_shape(shape_id)
    return jsonify({"shapes": shapes})


# ---------------------------------------------------------------------------
# Color variables
# ---------------------------------------------------------------------------

@app.get("/api/color-variables")
def get_color_variables():
    """Return all color variables."""
    return jsonify({"color_variables": brain.list_color_variables()})


@app.post("/api/color-variables")
def add_color_variable():
    """Add a new color variable (body: {"name": "...", "value": "#...."})."""
    data = _json_object()
    name = data.get("name", "Variable")
    value = data.get("value", "#000000")
    var = brain.add_color_variable(name, value)
    return jsonify(var), 201


@app.put("/api/color-variables/<int:var_id>")
def update_color_variable(var_id):
    """Update a color variable (body: {"name": "...", "value": "#...."})."""
    data = _json_object()
    var = brain.update_color_variable(var_id, data)
    return jsonify(var)


@app.delete("/api/color-variables/<int:var_id>")
def delete_color_variable(var_id):
    """Delete a color variable."""
    var = brain.delete_color_variable(var_id)
    return jsonify(var)


# ---------------------------------------------------------------------------
# Components
# ---------------------------------------------------------------------------

@app.get("/api/components")
def get_components():
    """Return all component definitions."""
    return jsonify(brain.list_components())


@app.post("/api/components")
def create_component():
    """Create a component from a shape (body: {"name": "...", "shape_id": ...})."""
    data = _json_object()
    name = data.get("name")
    shape_id = data.get("shape_id")
    if shape_id is None:
        raise ValueError("Send 'shape_id'.")
    comp = brain.create_component(name, shape_id)
    return jsonify(comp), 201


@app.post("/api/components/instances")
def create_component_instance():
    """Create a component instance inside a frame.
    Body: {"component_id": ..., "parent": ..., "x": ..., "y": ..., "width": ..., "height": ...}."""
    data = _json_object()
    comp_id = data.get("component_id")
    parent_id = data.get("parent")
    x = data.get("x", 0)
    y = data.get("y", 0)
    width = data.get("width", 100)
    height = data.get("height", 100)
    if comp_id is None or parent_id is None:
        raise ValueError("Send 'component_id' and 'parent'.")
    shape = brain.create_instance(comp_id, parent_id, x, y, width, height)
    return jsonify(shape), 201


# ---------------------------------------------------------------------------
# Export a single item at 1x, 2x or 3x scale
# ---------------------------------------------------------------------------

@app.get("/api/export-item/<int:shape_id>")
def export_item(shape_id):
    """Download one item as PNG or JPEG, at 1x, 2x or 3x scale."""
    scale = request.args.get("scale", "1")
    if scale not in ("1", "2", "3"):
        raise ValueError("Scale must be 1, 2 or 3.")
    scale = int(scale)

    shape = brain.get_shape(shape_id)
    if shape["type"] == "frame":
        raise ValueError("Use /api/export/<id> to export a whole frame.")

    s = scale
    canvas = Image.new("RGBA", (shape["width"] * s, shape["height"] * s), (0, 0, 0, 0))
    if shape["type"] == "circle":
        canvas = _draw_ellipse(
            canvas, 0, 0, shape["width"] * s, shape["height"] * s,
            shape["color"], shape["opacity"]
        )
    elif shape["type"] == "text":
        font_size = max(1, shape.get("font_size", 16) * s)
        canvas = _draw_text(
            canvas, 0, 0, shape.get("text", ""),
            font_size, shape.get("text_color", "#000000"), shape["opacity"]
        )
    elif shape["type"] == "image":
        canvas = _draw_image(
            canvas, 0, 0, shape["width"] * s, shape["height"] * s, shape.get("src", "")
        )
    else:
        canvas = _draw_rounded(
            canvas, 0, 0, shape["width"] * s, shape["height"] * s,
            shape["radius"] * s, shape["color"], shape["opacity"]
        )

    output = BytesIO()
    fmt = request.args.get("format", "png").lower()
    if fmt == "jpeg":
        fmt = "jpg"
    if fmt not in ("png", "jpg"):
        raise ValueError("Format must be png or jpg.")
    if fmt == "png":
        canvas.save(output, format="PNG")
    else:
        white = Image.new("RGBA", canvas.size, (255, 255, 255, 255))
        flat = Image.alpha_composite(white, canvas).convert("RGB")
        flat.save(output, format="JPEG", quality=95)

    output.seek(0)
    filename = _file_stem(shape["name"]) + f"@{s}x." + fmt
    mimetype = "image/png" if fmt == "png" else "image/jpeg"
    return send_file(
        output, mimetype=mimetype, as_attachment=True, download_name=filename
    )


if __name__ == "__main__":
    # use_reloader=False avoids a second Python process in some Windows terminals.
    app.run(host="127.0.0.1", port=5000, debug=True, use_reloader=False)
