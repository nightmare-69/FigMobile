"""Shape logic for Mobile UI Editor.

This file has no Flask code. It stores shapes, checks values and changes order.
Run test_brain.py to test it without starting a web server.
"""

import copy
import re

# Sizes and defaults.
FRAME_WIDTH = 390
FRAME_HEIGHT = 844
MIN_FRAME_SIZE = 100
MAX_FRAME_SIZE = 2000
MIN_RECT_SIZE = 10
MIN_FONT_SIZE = 6
MAX_FONT_SIZE = 400
SHAPE_TYPES = ("frame", "rect", "circle", "text", "image")
GEOMETRY_FIELDS = ("x", "y", "width", "height")
DEFAULT_FRAME_COLOR = "#FFFFFF"   # White screen looks good on the light canvas.
DEFAULT_RECT_COLOR = "#6C63FF"    # Default color for new shapes.
MAX_HISTORY = 50                  # Undo steps to remember.
HEX_COLOR = re.compile(r"^#[0-9a-fA-F]{6}$")

# Frame presets for the size dropdown.
# Keys are stable ids; values have label, width, height, and group.
# Keep this in sync with the same constant in static/script.js.
FRAME_PRESETS = {
    "iphone14":   {"label": "iPhone 14 / 15", "width": 390,  "height": 844,  "group": "iPhone"},
    "iphone14p":  {"label": "iPhone 14 Pro Max", "width": 430, "height": 932, "group": "iPhone"},
    "iphonese":   {"label": "iPhone SE", "width": 375,  "height": 667,  "group": "iPhone"},
    "pixel7":     {"label": "Pixel 7", "width": 412,  "height": 915,  "group": "Android"},
    "galaxys23":  {"label": "Samsung Galaxy S23", "width": 360, "height": 780, "group": "Android"},
    "ipad":       {"label": "Tablet (iPad)", "width": 768, "height": 1024, "group": "Tablet"},
}


def _clamp(value, low, high):
    """Keep a number between low and high."""
    return max(low, min(high, value))


def _to_int(value, field):
    """Turn a JSON value into a whole number, or stop with a clear error."""
    if isinstance(value, bool):
        raise ValueError(f"{field} must be a number.")
    try:
        return int(round(float(value)))
    except (TypeError, ValueError, OverflowError):
        raise ValueError(f"{field} must be a number.")


def _to_bool(value, field):
    """Accept true or false only."""
    if isinstance(value, bool):
        return value
    if value in (0, 1):
        return bool(value)
    raise ValueError(f"{field} must be true or false.")


def _to_color(value):
    """Accept only colors like #6C63FF. Return the upper-case form."""
    if not isinstance(value, str) or not HEX_COLOR.match(value.strip()):
        raise ValueError("Color must be a hex value like #6C63FF.")
    return value.strip().upper()


def _to_name(value, fallback):
    """Use a short text name, or the fallback when the name is empty."""
    if value is None:
        return fallback
    name = str(value).strip()[:60]
    return name or fallback


def _to_text(value):
    """Text content is a short string. Empty text is allowed."""
    if value is None:
        return ""
    return str(value)[:200]


def _to_font_size(value):
    """Font size is a whole number between 6 and 400."""
    return _clamp(_to_int(value, "font_size"), MIN_FONT_SIZE, MAX_FONT_SIZE)


class Brain:
    """Hold all shapes in memory and change them."""

    def __init__(self):
        self.shapes = []
        self._next_id = 1
        self._next_var_id = 1
        # Color variables: list of {id, name, value}. Shapes can reference
        # a variable instead of storing a direct hex color.
        self.color_variables = []
        # Components: list of {id, name, source_shape}. Component definitions
        # that can be instantiated as component instances.
        self.components = []
        self._next_comp_id = 1
        # Component instance overrides: dict mapping instance_id -> {field: value}
        # Overrides allow instances to customize text, fill color, etc.
        self.instance_overrides = {}
        # Undo / redo stacks. Each entry is (shapes_copy, next_id) of a past state.
        self._history = []      # Past states, most recent last.
        self._redo_stack = []   # Undone states, most recent last.
        self._clipboard = None  # One copied shape, without an id.

    # ---------- History ----------

    def _push_history(self):
        """Remember the current state before a change, so it can be undone."""
        self._history.append((copy.deepcopy(self.shapes), self._next_id))
        if len(self._history) > MAX_HISTORY:
            self._history.pop(0)
        self._redo_stack = []

    def undo(self):
        """Go back one step. Returns the new shapes list, or None."""
        if not self._history:
            return None
        # Keep the current state so it can be re-done, then restore the past one.
        self._redo_stack.append((copy.deepcopy(self.shapes), self._next_id))
        shapes, next_id = self._history.pop()
        self.shapes = copy.deepcopy(shapes)
        self._next_id = next_id
        return self.list_shapes()

    def redo(self):
        """Re-do the last undone step. Returns the new shapes list, or None."""
        if not self._redo_stack:
            return None
        self._history.append((copy.deepcopy(self.shapes), self._next_id))
        shapes, next_id = self._redo_stack.pop()
        self.shapes = copy.deepcopy(shapes)
        self._next_id = next_id
        return self.list_shapes()

    # ---------- Clipboard ----------

    def copy_shape(self, shape_id):
        """Copy a shape so it can be pasted or duplicated later."""
        shape = self.get_shape(shape_id)
        data = copy.deepcopy(shape)
        data.pop("id", None)
        self._clipboard = data
        return data

    def paste_into(self, parent_id):
        """Add the copied shape inside the given frame (or as a new frame)."""
        if self._clipboard is None:
            raise ValueError("Nothing has been copied yet.")
        data = copy.deepcopy(self._clipboard)
        data["parent"] = parent_id
        return self.add_shape(data)

    def duplicate_shape(self, shape_id):
        """Copy a shape and paste it right after the original."""
        shape = self.get_shape(shape_id)
        data = copy.deepcopy(shape)
        data.pop("id", None)
        data.pop("name", None)  # The duplicate gets a fresh generated name.
        if shape["type"] == "frame":
            # A duplicated frame becomes a new top-level frame.
            return self.add_shape(data)
        self._clipboard = data
        return self.paste_into(shape["parent"])

    # ---------- Read ----------

    def list_shapes(self):
        """Return copies of all shapes, from back to front."""
        ordered = sorted(self.shapes, key=lambda shape: (shape["z"], shape["id"]))
        return copy.deepcopy(ordered)

    def get_shape(self, shape_id):
        """Return one shape by id."""
        shape = self.shapes[self._index(shape_id)]
        return copy.deepcopy(shape)

    def _index(self, shape_id):
        """Find the list position of a shape. Raise KeyError when it is missing."""
        for index, shape in enumerate(self.shapes):
            if shape["id"] == shape_id:
                return index
        raise KeyError("Shape not found.")

    def _find(self, shape_id):
        """Return the real shape dictionary, or None when it is missing."""
        for shape in self.shapes:
            if shape["id"] == shape_id:
                return shape
        return None

    def _siblings(self, parent):
        """Shapes with the same parent share a layer order."""
        return [shape for shape in self.shapes if shape["parent"] == parent]

    def _ordered_siblings(self, parent):
        """Siblings from back to front (small z first)."""
        return sorted(self._siblings(parent), key=lambda shape: (shape["z"], shape["id"]))

    def _next_name(self, prefix):
        """Make a name like 'Screen 1' that is not used yet."""
        used = {shape["name"] for shape in self.shapes}
        number = 1
        while f"{prefix} {number}" in used:
            number += 1
        return f"{prefix} {number}"

    def _top_z(self, parent):
        """The highest layer number in this group."""
        return max((shape["z"] for shape in self._siblings(parent)), default=-1)

    # ---------- Add ----------

    def add_shape(self, data):
        """Add a frame, rectangle, circle or text and return it."""
        if not isinstance(data, dict):
            raise ValueError("Shape data must be a JSON object.")

        kind = data.get("type")
        if kind not in SHAPE_TYPES:
            raise ValueError("Type must be 'frame', 'rect', 'circle' or 'text'.")

        if kind == "frame":
            width = _clamp(_to_int(data.get("width", FRAME_WIDTH), "width"),
                           MIN_FRAME_SIZE, MAX_FRAME_SIZE)
            height = _clamp(_to_int(data.get("height", FRAME_HEIGHT), "height"),
                            MIN_FRAME_SIZE, MAX_FRAME_SIZE)

            # Put a new frame to the right of the old frames.
            frames = [shape for shape in self.shapes if shape["type"] == "frame"]
            next_x = max((shape["x"] + shape["width"] for shape in frames), default=0) + 80
            x = max(0, _to_int(data.get("x", next_x), "x"))
            y = max(0, _to_int(data.get("y", 80), "y"))
            parent = None
            default_color = DEFAULT_FRAME_COLOR
            default_name = self._next_name("Screen")
            default_radius = 0
            default_width, default_height = width, height

        else:
            # A shape must live inside a frame.
            if data.get("parent") is None:
                raise ValueError("Add a frame first, then add a shape inside it.")
            parent = _to_int(data.get("parent"), "parent")
            frame = self._find(parent)
            if frame is None or frame["type"] != "frame":
                raise ValueError("Add a frame first, then add a shape inside it.")

            frame_w, frame_h = frame["width"], frame["height"]
            if kind == "rect":
                default_name = self._next_name("Rectangle")
                default_width, default_height = min(160, frame_w), min(100, frame_h)
                default_radius, default_color = 0, DEFAULT_RECT_COLOR
            elif kind == "circle":
                default_name = self._next_name("Circle")
                default_width = default_height = min(120, frame_w, frame_h)
                default_radius, default_color = 50, DEFAULT_RECT_COLOR
            elif kind == "text":
                default_name = self._next_name("Text")
                default_width, default_height = min(160, frame_w), min(40, frame_h)
                default_radius, default_color = 0, "#FFFFFF"  # Color is not used for text.
            else:  # image
                default_name = self._next_name("Image")
                default_width, default_height = min(160, frame_w), min(100, frame_h)
                default_radius, default_color = 0, "#FFFFFF"  # Color is not used for images.

            # Move each new shape a little so they do not sit on top of each other.
            child_count = len([shape for shape in self.shapes if shape["parent"] == parent])
            offset = (child_count % 8) * 24
            default_x = min(40 + offset, frame_w - default_width)
            default_y = min(40 + offset, frame_h - default_height)

            width = _clamp(_to_int(data.get("width", default_width), "width"),
                           MIN_RECT_SIZE, frame_w)
            height = _clamp(_to_int(data.get("height", default_height), "height"),
                            MIN_RECT_SIZE, frame_h)
            x = _clamp(_to_int(data.get("x", default_x), "x"), 0, frame_w - width)
            y = _clamp(_to_int(data.get("y", default_y), "y"), 0, frame_h - height)

        # A circle always keeps radius 50 (which CSS shows as a circle or oval).
        if kind == "circle":
            radius = 50
        else:
            radius = _clamp(_to_int(data.get("radius", default_radius), "radius"), 0, 100)

        shape = {
            "id": self._next_id,
            "type": kind,
            "parent": parent,
            "x": x,
            "y": y,
            "width": width,
            "height": height,
            "radius": radius,
            "opacity": _clamp(_to_int(data.get("opacity", 100), "opacity"), 0, 100),
            "color": _to_color(data.get("color", default_color)),
            "z": self._top_z(parent) + 1,
            "name": _to_name(data.get("name"), default_name),
            # New fields for every item.
            "rotation": _to_int(data.get("rotation", 0), "rotation"),
            "visible": _to_bool(data.get("visible", True), "visible"),
            "locked": _to_bool(data.get("locked", False), "locked"),
            "font_size": _to_font_size(data.get("font_size", 16)),
            "text": _to_text(data.get("text", "Text" if kind == "text" else "")),
            "text_color": _to_color(data.get("text_color", "#000000")),
            "text_align": data.get("text_align", "left") if data.get("text_align") in ("left", "center", "right") else "left",
            "font_weight": data.get("font_weight", "normal") if data.get("font_weight") in ("normal", "bold") else "normal",
            "clip": _to_bool(data.get("clip", True), "clip"),
            "css": str(data.get("css", ""))[:2000],
            "group": None,  # Group id when shapes are grouped, else None.
            # Stroke and shadow (Figma-style appearance).
            "stroke_color": _to_color(data.get("stroke_color", "#000000")),
            "stroke_width": _clamp(_to_int(data.get("stroke_width", 0), "stroke_width"), 0, 50),
            "shadow": _to_bool(data.get("shadow", False), "shadow"),
            "shadow_blur": _clamp(_to_int(data.get("shadow_blur", 4), "shadow_blur"), 0, 50),
            # Layout grid settings (stored on frames only).
            "grid_enabled": _to_bool(data.get("grid_enabled", False), "grid_enabled"),
            "grid_type": data.get("grid_type", "columns") if data.get("grid_type") in ("columns", "rows", "pixel") else "columns",
            "grid_columns": _clamp(_to_int(data.get("grid_columns", 4), "grid_columns"), 1, 100),
            "grid_gutter": _clamp(_to_int(data.get("grid_gutter", 20), "grid_gutter"), 0, 200),
            "grid_margin": _clamp(_to_int(data.get("grid_margin", 20), "grid_margin"), 0, 200),
            "grid_rows": _clamp(_to_int(data.get("grid_rows", 4), "grid_rows"), 1, 100),
            "grid_pixel_size": _clamp(_to_int(data.get("grid_pixel_size", 4), "grid_pixel_size"), 1, 50),
            "include_grid_export": _to_bool(data.get("include_grid_export", False), "include_grid_export"),
            # Constraints: how a child moves/resizes when its parent frame changes size.
            "constraint_h": data.get("constraint_h", "left") if data.get("constraint_h") in ("left", "center", "right", "scale") else "left",
            "constraint_v": data.get("constraint_v", "top") if data.get("constraint_v") in ("top", "center", "bottom", "scale") else "top",
            # Min/max size limits (10px default min).
            "min_w": _clamp(_to_int(data.get("min_w", MIN_RECT_SIZE), "min_w"), MIN_RECT_SIZE, MAX_FRAME_SIZE),
            "min_h": _clamp(_to_int(data.get("min_h", MIN_RECT_SIZE), "min_h"), MIN_RECT_SIZE, MAX_FRAME_SIZE),
            "max_w": _clamp(_to_int(data.get("max_w", MAX_FRAME_SIZE), "max_w"), MIN_RECT_SIZE, MAX_FRAME_SIZE),
            "max_h": _clamp(_to_int(data.get("max_h", MAX_FRAME_SIZE), "max_h"), MIN_RECT_SIZE, MAX_FRAME_SIZE),
            # Color variable reference: if set, this shape uses the variable's
            # color instead of its own "color" field.
            "color_var": data.get("color_var", None),
            # Group A: Position and Transform
            "flip_h": _to_bool(data.get("flip_h", False), "flip_h"),
            "flip_v": _to_bool(data.get("flip_v", False), "flip_v"),
            "parent_align_h": data.get("parent_align_h", "left") if data.get("parent_align_h") in ("left", "center", "right") else "left",
            "parent_align_v": data.get("parent_align_v", "top") if data.get("parent_align_v") in ("top", "center", "bottom") else "top",
            # Appearance
            "blend_mode": data.get("blend_mode", "normal") if data.get("blend_mode") in ("normal", "multiply", "screen", "overlay", "darken", "lighten") else "normal",
            "link_corners": _to_bool(data.get("link_corners", False), "link_corners"),
            "fill_type": data.get("fill_type", "solid") if data.get("fill_type") in ("solid", "linear", "radial") else "solid",
            # Stroke
            "stroke_position": data.get("stroke_position", "inside") if data.get("stroke_position") in ("inside", "center", "outside") else "inside",
            "stroke_style": data.get("stroke_style", "solid") if data.get("stroke_style") in ("solid", "dashed") else "solid",
            "stroke_top": _to_bool(data.get("stroke_top", True), "stroke_top"),
            "stroke_right": _to_bool(data.get("stroke_right", True), "stroke_right"),
            "stroke_bottom": _to_bool(data.get("stroke_bottom", True), "stroke_bottom"),
            "stroke_left": _to_bool(data.get("stroke_left", True), "stroke_left"),
            # Effects
            "inner_shadow": _to_bool(data.get("inner_shadow", False), "inner_shadow"),
            "layer_blur": _clamp(_to_int(data.get("layer_blur", 0), "layer_blur"), 0, 50),
            "background_blur": _clamp(_to_int(data.get("background_blur", 0), "background_blur"), 0, 50),
            # Text
            "font_family": data.get("font_family", "Segoe UI") if data.get("font_family") in ("Segoe UI", "Inter", "Roboto", "Helvetica", "Arial", "Georgia", "Times New Roman", "Courier New") else "Segoe UI",
            "line_height": _clamp(_to_int(data.get("line_height", 0), "line_height"), 0, 500) if data.get("line_height") is not None else None,
            "letter_spacing": _clamp(_to_int(data.get("letter_spacing", 0), "letter_spacing"), -100, 100) if data.get("letter_spacing") is not None else None,
            "text_case": data.get("text_case", "none") if data.get("text_case") in ("none", "upper", "lower", "title") else "none",
            "text_decoration": data.get("text_decoration", "none") if data.get("text_decoration") in ("none", "underline", "line-through") else "none",
            "text_resizing": data.get("text_resizing", "auto") if data.get("text_resizing") in ("auto", "fixed") else "auto",
            "max_lines": _clamp(_to_int(data.get("max_lines", 0), "max_lines"), 1, 100) if data.get("max_lines") is not None else None,
            # Auto Layout
            "auto_layout_enabled": _to_bool(data.get("auto_layout_enabled", False), "auto_layout_enabled"),
            "auto_layout_direction": data.get("auto_layout_direction", "vertical") if data.get("auto_layout_direction") in ("vertical", "horizontal") else "vertical",
            "auto_layout_gap": _clamp(_to_int(data.get("auto_layout_gap", 10), "auto_layout_gap"), 0, 500),
            "auto_layout_padding_top": _clamp(_to_int(data.get("auto_layout_padding_top", 0), "auto_layout_padding_top"), 0, 500),
            "auto_layout_padding_right": _clamp(_to_int(data.get("auto_layout_padding_right", 0), "auto_layout_padding_right"), 0, 500),
            "auto_layout_padding_bottom": _clamp(_to_int(data.get("auto_layout_padding_bottom", 0), "auto_layout_padding_bottom"), 0, 500),
            "auto_layout_padding_left": _clamp(_to_int(data.get("auto_layout_padding_left", 0), "auto_layout_padding_left"), 0, 500),
            "auto_layout_align": data.get("auto_layout_align", "start") if data.get("auto_layout_align") in ("start", "center", "end") else "start",
            # Child sizing mode inside auto-layout frames
            "auto_layout_resizing_h": data.get("auto_layout_resizing_h", "fixed") if data.get("auto_layout_resizing_h") in ("fixed", "hug", "fill") else "fixed",
            "auto_layout_resizing_v": data.get("auto_layout_resizing_v", "fixed") if data.get("auto_layout_resizing_v") in ("fixed", "hug", "fill") else "fixed",
            # Component instance fields
            "component_id": data.get("component_id", None),
            "overrides": data.get("overrides", None),
        }

        # Remember the state before this change, so the user can undo it.
        self._push_history()
        self.shapes.append(shape)
        self._next_id += 1
        # Apply auto-layout if this shape is inside an auto-layout frame.
        if shape.get("parent"):
            parent = self._find(shape["parent"])
            if parent and parent.get("auto_layout_enabled"):
                self.apply_auto_layout(parent["id"])
        return copy.deepcopy(shape)

    # ---------- Update ----------

    def update_shape(self, shape_id, changes, record=True):
        """Change some fields of a shape and return the new shape."""
        index = self._index(shape_id)
        shape = self.shapes[index]
        if not isinstance(changes, dict):
            raise ValueError("Changes must be a JSON object.")
        if record:
            # Remember the state before this change, so the user can undo it.
            self._push_history()

        # A locked item can be unlocked, but not moved or resized.
        if shape["locked"] and any(field in changes for field in GEOMETRY_FIELDS):
            raise ValueError("This shape is locked. Unlock it before you move or resize it.")

        updated = copy.deepcopy(shape)  # Work on a copy, so a bad value changes nothing.

        # Simple fields.
        if "name" in changes:
            updated["name"] = _to_name(changes["name"], updated["name"])
        if "color" in changes:
            updated["color"] = _to_color(changes["color"])
        if "color_var" in changes:
            updated["color_var"] = changes["color_var"]
        if "radius" in changes:
            updated["radius"] = _clamp(_to_int(changes["radius"], "radius"), 0, 100)
        if "opacity" in changes:
            updated["opacity"] = _clamp(_to_int(changes["opacity"], "opacity"), 0, 100)
        if "z" in changes:
            updated["z"] = _to_int(changes["z"], "z")
        if "rotation" in changes:
            updated["rotation"] = _to_int(changes["rotation"], "rotation")
        if "visible" in changes:
            updated["visible"] = _to_bool(changes["visible"], "visible")
        if "locked" in changes:
            updated["locked"] = _to_bool(changes["locked"], "locked")
        if "font_size" in changes:
            updated["font_size"] = _to_font_size(changes["font_size"])
        if "text" in changes:
            updated["text"] = _to_text(changes["text"])
        if "text_color" in changes:
            updated["text_color"] = _to_color(changes["text_color"])
        if "text_align" in changes:
            value = changes["text_align"]
            updated["text_align"] = value if value in ("left", "center", "right") else updated["text_align"]
        if "font_weight" in changes:
            value = changes["font_weight"]
            updated["font_weight"] = value if value in ("normal", "bold") else updated["font_weight"]
        if "clip" in changes:
            updated["clip"] = _to_bool(changes["clip"], "clip")
        if "css" in changes:
            updated["css"] = str(changes["css"])[:2000]
        if "stroke_color" in changes:
            updated["stroke_color"] = _to_color(changes["stroke_color"])
        if "stroke_width" in changes:
            updated["stroke_width"] = _clamp(_to_int(changes["stroke_width"], "stroke_width"), 0, 50)
        if "shadow" in changes:
            updated["shadow"] = _to_bool(changes["shadow"], "shadow")
        if "shadow_blur" in changes:
            updated["shadow_blur"] = _clamp(_to_int(changes["shadow_blur"], "shadow_blur"), 0, 50)
        # Grid fields (frames only).
        if "grid_enabled" in changes:
            updated["grid_enabled"] = _to_bool(changes["grid_enabled"], "grid_enabled")
        if "grid_type" in changes:
            value = changes["grid_type"]
            updated["grid_type"] = value if value in ("columns", "rows", "pixel") else updated["grid_type"]
        if "grid_columns" in changes:
            updated["grid_columns"] = _clamp(_to_int(changes["grid_columns"], "grid_columns"), 1, 100)
        if "grid_gutter" in changes:
            updated["grid_gutter"] = _clamp(_to_int(changes["grid_gutter"], "grid_gutter"), 0, 200)
        if "grid_margin" in changes:
            updated["grid_margin"] = _clamp(_to_int(changes["grid_margin"], "grid_margin"), 0, 200)
        if "grid_rows" in changes:
            updated["grid_rows"] = _clamp(_to_int(changes["grid_rows"], "grid_rows"), 1, 100)
        if "grid_pixel_size" in changes:
            updated["grid_pixel_size"] = _clamp(_to_int(changes["grid_pixel_size"], "grid_pixel_size"), 1, 50)
        if "include_grid_export" in changes:
            updated["include_grid_export"] = _to_bool(changes["include_grid_export"], "include_grid_export")
        if "constraint_h" in changes:
            value = changes["constraint_h"]
            updated["constraint_h"] = value if value in ("left", "center", "right", "scale") else updated["constraint_h"]
        if "constraint_v" in changes:
            value = changes["constraint_v"]
            updated["constraint_v"] = value if value in ("top", "center", "bottom", "scale") else updated["constraint_v"]
        if "min_w" in changes:
            updated["min_w"] = _clamp(_to_int(changes["min_w"], "min_w"), MIN_RECT_SIZE, MAX_FRAME_SIZE)
        if "min_h" in changes:
            updated["min_h"] = _clamp(_to_int(changes["min_h"], "min_h"), MIN_RECT_SIZE, MAX_FRAME_SIZE)
        if "max_w" in changes:
            updated["max_w"] = _clamp(_to_int(changes["max_w"], "max_w"), MIN_RECT_SIZE, MAX_FRAME_SIZE)
        if "max_h" in changes:
            updated["max_h"] = _clamp(_to_int(changes["max_h"], "max_h"), MIN_RECT_SIZE, MAX_FRAME_SIZE)
        # Group A: Position and Transform
        if "flip_h" in changes:
            updated["flip_h"] = _to_bool(changes["flip_h"], "flip_h")
        if "flip_v" in changes:
            updated["flip_v"] = _to_bool(changes["flip_v"], "flip_v")
        if "parent_align_h" in changes:
            value = changes["parent_align_h"]
            updated["parent_align_h"] = value if value in ("left", "center", "right") else updated["parent_align_h"]
        if "parent_align_v" in changes:
            value = changes["parent_align_v"]
            updated["parent_align_v"] = value if value in ("top", "center", "bottom") else updated["parent_align_v"]
        # Appearance
        if "blend_mode" in changes:
            value = changes["blend_mode"]
            updated["blend_mode"] = value if value in ("normal", "multiply", "screen", "overlay", "darken", "lighten") else updated["blend_mode"]
        if "link_corners" in changes:
            updated["link_corners"] = _to_bool(changes["link_corners"], "link_corners")
        if "fill_type" in changes:
            value = changes["fill_type"]
            updated["fill_type"] = value if value in ("solid", "linear", "radial") else updated["fill_type"]
        # Stroke
        if "stroke_position" in changes:
            value = changes["stroke_position"]
            updated["stroke_position"] = value if value in ("inside", "center", "outside") else updated["stroke_position"]
        if "stroke_style" in changes:
            value = changes["stroke_style"]
            updated["stroke_style"] = value if value in ("solid", "dashed") else updated["stroke_style"]
        if "stroke_top" in changes:
            updated["stroke_top"] = _to_bool(changes["stroke_top"], "stroke_top")
        if "stroke_right" in changes:
            updated["stroke_right"] = _to_bool(changes["stroke_right"], "stroke_right")
        if "stroke_bottom" in changes:
            updated["stroke_bottom"] = _to_bool(changes["stroke_bottom"], "stroke_bottom")
        if "stroke_left" in changes:
            updated["stroke_left"] = _to_bool(changes["stroke_left"], "stroke_left")
        # Effects
        if "inner_shadow" in changes:
            updated["inner_shadow"] = _to_bool(changes["inner_shadow"], "inner_shadow")
        if "layer_blur" in changes:
            updated["layer_blur"] = _clamp(_to_int(changes["layer_blur"], "layer_blur"), 0, 50)
        if "background_blur" in changes:
            updated["background_blur"] = _clamp(_to_int(changes["background_blur"], "background_blur"), 0, 50)
        # Text
        if "font_family" in changes:
            value = changes["font_family"]
            updated["font_family"] = value if value in ("Segoe UI", "Inter", "Roboto", "Helvetica", "Arial", "Georgia", "Times New Roman", "Courier New") else updated["font_family"]
        if "line_height" in changes:
            updated["line_height"] = _clamp(_to_int(changes["line_height"], "line_height"), 0, 500) if changes["line_height"] is not None else None
        if "letter_spacing" in changes:
            updated["letter_spacing"] = _clamp(_to_int(changes["letter_spacing"], "letter_spacing"), -100, 100) if changes["letter_spacing"] is not None else None
        if "text_case" in changes:
            value = changes["text_case"]
            updated["text_case"] = value if value in ("none", "upper", "lower", "title") else updated["text_case"]
        if "text_decoration" in changes:
            value = changes["text_decoration"]
            updated["text_decoration"] = value if value in ("none", "underline", "line-through") else updated["text_decoration"]
        if "text_resizing" in changes:
            value = changes["text_resizing"]
            updated["text_resizing"] = value if value in ("auto", "fixed") else updated["text_resizing"]
        if "max_lines" in changes:
            updated["max_lines"] = _clamp(_to_int(changes["max_lines"], "max_lines"), 1, 100) if changes["max_lines"] is not None else None
        # Auto Layout
        if "auto_layout_enabled" in changes:
            updated["auto_layout_enabled"] = _to_bool(changes["auto_layout_enabled"], "auto_layout_enabled")
        if "auto_layout_direction" in changes:
            value = changes["auto_layout_direction"]
            updated["auto_layout_direction"] = value if value in ("vertical", "horizontal") else updated["auto_layout_direction"]
        if "auto_layout_gap" in changes:
            updated["auto_layout_gap"] = _clamp(_to_int(changes["auto_layout_gap"], "auto_layout_gap"), 0, 500)
        if "auto_layout_padding_top" in changes:
            updated["auto_layout_padding_top"] = _clamp(_to_int(changes["auto_layout_padding_top"], "auto_layout_padding_top"), 0, 500)
        if "auto_layout_padding_right" in changes:
            updated["auto_layout_padding_right"] = _clamp(_to_int(changes["auto_layout_padding_right"], "auto_layout_padding_right"), 0, 500)
        if "auto_layout_padding_bottom" in changes:
            updated["auto_layout_padding_bottom"] = _clamp(_to_int(changes["auto_layout_padding_bottom"], "auto_layout_padding_bottom"), 0, 500)
        if "auto_layout_padding_left" in changes:
            updated["auto_layout_padding_left"] = _clamp(_to_int(changes["auto_layout_padding_left"], "auto_layout_padding_left"), 0, 500)
        if "auto_layout_align" in changes:
            value = changes["auto_layout_align"]
            updated["auto_layout_align"] = value if value in ("start", "center", "end") else updated["auto_layout_align"]
        if "auto_layout_resizing_h" in changes:
            value = changes["auto_layout_resizing_h"]
            updated["auto_layout_resizing_h"] = value if value in ("fixed", "hug", "fill") else updated["auto_layout_resizing_h"]
        if "auto_layout_resizing_v" in changes:
            value = changes["auto_layout_resizing_v"]
            updated["auto_layout_resizing_v"] = value if value in ("fixed", "hug", "fill") else updated["auto_layout_resizing_v"]
        # Component instance fields
        if "component_id" in changes:
            updated["component_id"] = changes["component_id"]
        if "overrides" in changes:
            updated["overrides"] = changes["overrides"]
        # Unknown fields are ignored.

        # A circle always keeps radius 50.
        if updated["type"] == "circle":
            updated["radius"] = 50

        # Size fields come before position fields, so the order in the JSON does not matter.
        if shape["type"] == "frame":
            if "width" in changes:
                updated["width"] = _clamp(_to_int(changes["width"], "width"),
                                          MIN_FRAME_SIZE, MAX_FRAME_SIZE)
                updated["width"] = _clamp(updated["width"], updated["min_w"], updated["max_w"])
            if "height" in changes:
                updated["height"] = _clamp(_to_int(changes["height"], "height"),
                                           MIN_FRAME_SIZE, MAX_FRAME_SIZE)
                updated["height"] = _clamp(updated["height"], updated["min_h"], updated["max_h"])
            if "x" in changes:
                updated["x"] = max(0, _to_int(changes["x"], "x"))
            if "y" in changes:
                updated["y"] = max(0, _to_int(changes["y"], "y"))
        else:
            frame = self._find(updated["parent"])
            if frame is None:
                raise ValueError("The parent frame is missing.")
            if "width" in changes:
                updated["width"] = _clamp(_to_int(changes["width"], "width"),
                                          MIN_RECT_SIZE, frame["width"])
            if "height" in changes:
                updated["height"] = _clamp(_to_int(changes["height"], "height"),
                                           MIN_RECT_SIZE, frame["height"])

            # Apply min/max size limits.
            if "width" in changes:
                updated["width"] = _clamp(updated["width"], updated["min_w"], updated["max_w"])
            if "height" in changes:
                updated["height"] = _clamp(updated["height"], updated["min_h"], updated["max_h"])

            # Keep the shape fully inside its frame.
            updated["x"] = _clamp(updated["x"], 0, frame["width"] - updated["width"])
            updated["y"] = _clamp(updated["y"], 0, frame["height"] - updated["height"])
            if "x" in changes:
                updated["x"] = _clamp(_to_int(changes["x"], "x"),
                                      0, frame["width"] - updated["width"])
            if "y" in changes:
                updated["y"] = _clamp(_to_int(changes["y"], "y"),
                                      0, frame["height"] - updated["height"])

        self.shapes[index] = updated

        # Apply constraints to children when the frame is resized.
        if shape["type"] == "frame" and ("width" in changes or "height" in changes):
            old_w = shape["width"]
            old_h = shape["height"]
            new_w = updated["width"]
            new_h = updated["height"]
            for child in self.shapes:
                if child["parent"] != updated["id"]:
                    continue
                ch = copy.deepcopy(child)
                # Horizontal constraint.
                if ch["constraint_h"] == "right":
                    ch["x"] = child["x"] + (new_w - old_w)
                elif ch["constraint_h"] == "center":
                    ch["x"] = child["x"] + (new_w - old_w) / 2
                elif ch["constraint_h"] == "scale":
                    scale_x = new_w / old_w if old_w > 0 else 1
                    ch["x"] = child["x"] * scale_x
                    ch["width"] = child["width"] * scale_x
                # "left": x stays the same.
                # Vertical constraint.
                if ch["constraint_v"] == "bottom":
                    ch["y"] = child["y"] + (new_h - old_h)
                elif ch["constraint_v"] == "center":
                    ch["y"] = child["y"] + (new_h - old_h) / 2
                elif ch["constraint_v"] == "scale":
                    scale_y = new_h / old_h if old_h > 0 else 1
                    ch["y"] = child["y"] * scale_y
                    ch["height"] = child["height"] * scale_y
                # "top": y stays the same.
                # Round and clamp inside the frame.
                ch["x"] = max(0, min(round(ch["x"]), max(0, new_w - max(1, round(ch["width"])))))
                ch["y"] = max(0, min(round(ch["y"]), max(0, new_h - max(1, round(ch["height"])))))
                ch["width"] = max(MIN_RECT_SIZE, min(round(ch["width"]), new_w))
                ch["height"] = max(MIN_RECT_SIZE, min(round(ch["height"]), new_h))
                self.update_shape(child["id"], {
                    "x": ch["x"], "y": ch["y"],
                    "width": ch["width"], "height": ch["height"],
                }, record=False)

        # If a frame gets smaller, keep its children inside it.
        if shape["type"] == "frame":
            for child in self.shapes:
                if child["parent"] != updated["id"]:
                    continue
                child["width"] = min(child["width"], updated["width"])
                child["height"] = min(child["height"], updated["height"])
                child["x"] = min(child["x"], updated["width"] - child["width"])
                child["y"] = min(child["y"], updated["height"] - child["height"])

        # Apply auto-layout to children if the frame has auto-layout enabled.
        if record and updated["type"] == "frame" and updated.get("auto_layout_enabled"):
            self.apply_auto_layout(updated["id"])
        # Apply auto-layout to the parent frame if this child is inside one.
        if record:
            parent_id = updated.get("parent")
            if parent_id:
                parent = self._find(parent_id)
                if parent and parent.get("auto_layout_enabled"):
                    self.apply_auto_layout(parent_id)

        return copy.deepcopy(updated)

    def apply_auto_layout(self, frame_id):
        """Position children inside an auto-layout frame based on direction, gap, padding, alignment."""
        frame = self._find(frame_id)
        if not frame or not frame.get("auto_layout_enabled"):
            return

        direction = frame["auto_layout_direction"]
        gap = frame["auto_layout_gap"]
        pad_t = frame["auto_layout_padding_top"]
        pad_r = frame["auto_layout_padding_right"]
        pad_b = frame["auto_layout_padding_bottom"]
        pad_l = frame["auto_layout_padding_left"]
        align = frame["auto_layout_align"]

        children = sorted(
            [s for s in self.shapes if s["parent"] == frame_id and s.get("visible", True)],
            key=lambda s: (s["z"], s["id"]),
        )
        if not children:
            return

        if direction == "vertical":
            # Stack children vertically.
            y = pad_t
            max_width = 0
            for child in children:
                # Apply hug/fill resizing.
                w = child["width"]
                h = child["height"]
                if child.get("auto_layout_resizing_h") == "fill":
                    w = frame["width"] - pad_l - pad_r
                if child.get("auto_layout_resizing_v") == "hug":
                    h = child["height"]  # Keep as-is (hug contents).

                # Horizontal alignment.
                if align == "center":
                    x = pad_l + (frame["width"] - pad_l - pad_r - w) // 2
                elif align == "end":
                    x = pad_l + (frame["width"] - pad_l - pad_r - w)
                else:  # start
                    x = pad_l

                x = max(pad_l, min(x, frame["width"] - pad_r - w))
                y = max(pad_t, min(y, frame["height"] - pad_b - h))

                self.update_shape(child["id"], {
                    "x": x, "y": y, "width": w, "height": h,
                }, record=False)
                y += h + gap
                max_width = max(max_width, w)

        else:  # horizontal
            # Stack children horizontally.
            x = pad_l
            max_height = 0
            for child in children:
                w = child["width"]
                h = child["height"]
                if child.get("auto_layout_resizing_v") == "fill":
                    h = frame["height"] - pad_t - pad_b
                if child.get("auto_layout_resizing_h") == "hug":
                    w = child["width"]  # Keep as-is.

                # Vertical alignment.
                if align == "center":
                    y = pad_t + (frame["height"] - pad_t - pad_b - h) // 2
                elif align == "end":
                    y = pad_t + (frame["height"] - pad_t - pad_b - h)
                else:  # start
                    y = pad_t

                x = max(pad_l, min(x, frame["width"] - pad_r - w))
                y = max(pad_t, min(y, frame["height"] - pad_b - h))

                self.update_shape(child["id"], {
                    "x": x, "y": y, "width": w, "height": h,
                }, record=False)
                x += w + gap
                max_height = max(max_height, h)

    # ---------- Layer order ----------

    def move_shape(self, shape_id, index):
        """Move a shape to a new place among its siblings. Index 0 is the back."""
        shape = self.shapes[self._index(shape_id)]
        siblings = self._ordered_siblings(shape["parent"])
        index = _clamp(_to_int(index, "index"), 0, len(siblings) - 1)
        siblings.remove(shape)
        siblings.insert(index, shape)
        for z, sibling in enumerate(siblings):
            sibling["z"] = z
        return copy.deepcopy(shape)

    def bring_to_front(self, shape_id):
        """Put a shape above the other shapes with the same parent."""
        shape = self.shapes[self._index(shape_id)]
        shape["z"] = self._top_z(shape["parent"]) + 1
        return copy.deepcopy(shape)

    def send_to_back(self, shape_id):
        """Put a shape below the other shapes with the same parent."""
        shape = self.shapes[self._index(shape_id)]
        shape["z"] = min(other["z"] for other in self._siblings(shape["parent"])) - 1
        return copy.deepcopy(shape)

    # ---------- Align ----------

    def align_shapes(self, shape_ids, alignment):
        """Line up the selected shapes. alignment: left, center, right, top, middle, bottom.
        Returns the updated shapes (deep copies)."""
        valid = ("left", "center", "right", "top", "middle", "bottom")
        if alignment not in valid:
            raise ValueError("alignment must be 'left', 'center', 'right', 'top', 'middle' or 'bottom'.")
        if not isinstance(shape_ids, list) or not shape_ids:
            raise ValueError("Send a list of shape ids.")
        for shape_id in shape_ids:
            self.get_shape(shape_id)  # Raise KeyError if a shape is missing.

        # Shapes with the same parent are aligned together.
        groups = {}
        for shape_id in shape_ids:
            groups.setdefault(self._find(shape_id)["parent"], []).append(shape_id)

        self._push_history()
        for parent_id, ids in groups.items():
            group = [self._find(shape_id) for shape_id in ids]
            min_x = min(shape["x"] for shape in group)
            max_x = max(shape["x"] + shape["width"] for shape in group)
            min_y = min(shape["y"] for shape in group)
            max_y = max(shape["y"] + shape["height"] for shape in group)

            for shape in group:
                changes = {}
                if alignment in ("left", "center", "right"):
                    if alignment == "left":
                        changes["x"] = min_x
                    elif alignment == "right":
                        changes["x"] = max_x - shape["width"]
                    else:  # center
                        changes["x"] = round((min_x + max_x) / 2) - round(shape["width"] / 2)
                if alignment in ("top", "middle", "bottom"):
                    if alignment == "top":
                        changes["y"] = min_y
                    elif alignment == "bottom":
                        changes["y"] = max_y - shape["height"]
                    else:  # middle
                        changes["y"] = round((min_y + max_y) / 2) - round(shape["height"] / 2)
                self.update_shape(shape["id"], changes, record=False)
        return self.list_shapes()

    # ---------- Groups ----------

    def group_shapes(self, shape_ids):
        """Group selected shapes so they move as one. Needs at least 2 shapes."""
        if not isinstance(shape_ids, list) or len(shape_ids) < 2:
            raise ValueError("Select at least two shapes to group.")
        for shape_id in shape_ids:
            self.get_shape(shape_id)  # Raise KeyError if a shape is missing.
        group_id = self._next_id
        self._next_id += 1
        self._push_history()
        for shape_id in shape_ids:
            shape = self._find(shape_id)
            if shape:
                shape["group"] = group_id
        return self.list_shapes()

    def ungroup_shape(self, shape_id):
        """Remove the group from a shape. Ungroups every shape in that group."""
        shape = self._find(shape_id)
        if not shape:
            raise KeyError("Shape not found.")
        group_id = shape.get("group")
        if not group_id:
            return self.list_shapes()  # Already ungrouped.
        self._push_history()
        for s in self.shapes:
            if s.get("group") == group_id:
                s["group"] = None
        return self.list_shapes()

    # ---------- Color variables ----------

    def list_color_variables(self):
        """Return all color variables."""
        return copy.deepcopy(self.color_variables)

    def add_color_variable(self, name, value):
        """Add a named color variable. Returns the new variable."""
        var = {
            "id": self._next_var_id,
            "name": _to_name(name, f"Variable {self._next_var_id}"),
            "value": _to_color(value),
        }
        self._next_var_id += 1
        self.color_variables.append(var)
        return copy.deepcopy(var)

    def update_color_variable(self, var_id, changes):
        """Update a color variable's name or value. Returns updated shapes that use it."""
        var = None
        for v in self.color_variables:
            if v["id"] == var_id:
                var = v
                break
        if var is None:
            raise KeyError("Color variable not found.")

        if "name" in changes:
            var["name"] = _to_name(changes["name"], var["name"])
        if "value" in changes:
            var["value"] = _to_color(changes["value"])

        return copy.deepcopy(var)

    def delete_color_variable(self, var_id):
        """Delete a color variable. Shapes referencing it fall back to their own color."""
        var = None
        for v in self.color_variables:
            if v["id"] == var_id:
                var = v
                break
        if var is None:
            raise KeyError("Color variable not found.")
        self.color_variables = [v for v in self.color_variables if v["id"] != var_id]
        # Shapes referencing this variable keep color_var but the variable is gone;
        # get_color_value() will fall back to the shape's own color field.
        return copy.deepcopy(var)

    # ---------- Components ----------

    def list_components(self):
        """Return all component definitions."""
        return copy.deepcopy(self.components)

    def create_component(self, name, shape_id):
        """Create a component definition from an existing shape.
        The source shape becomes a component instance."""
        shape = self.get_shape(shape_id)
        if not shape:
            raise KeyError("Shape not found.")
        comp = {
            "id": self._next_comp_id,
            "name": name or f"Component {self._next_comp_id}",
            "source": copy.deepcopy(shape),
        }
        self._next_comp_id += 1
        self.components.append(comp)
        # Mark the source shape as a component instance.
        self.update_shape(shape_id, {
            "component_id": comp["id"],
        }, record=False)
        return copy.deepcopy(comp)

    def delete_component(self, comp_id):
        """Delete a component and unlink all its instances."""
        comp = None
        for c in self.components:
            if c["id"] == comp_id:
                comp = c
                break
        if comp is None:
            raise KeyError("Component not found.")
        # Unlink all instances of this component.
        for shape in self.shapes:
            if shape.get("component_id") == comp_id:
                shape["component_id"] = None
                shape["overrides"] = None
        self.components = [c for c in self.components if c["id"] != comp_id]
        return copy.deepcopy(comp)

    def create_instance(self, comp_id, parent_id, x, y, width, height):
        """Create a component instance inside a frame."""
        comp = None
        for c in self.components:
            if c["id"] == comp_id:
                comp = c
                break
        if comp is None:
            raise KeyError("Component not found.")
        parent = self._find(parent_id)
        if parent is None or parent["type"] != "frame":
            raise ValueError("Parent must be a frame.")
        # Use the component source as a template, override position/parent.
        data = copy.deepcopy(comp["source"])
        data["parent"] = parent_id
        data["x"] = x
        data["y"] = y
        data["width"] = width
        data["height"] = height
        data["component_id"] = comp_id
        data["overrides"] = None
        return self.add_shape(data)

    def apply_override(self, instance_id, field, value):
        """Apply an override to a component instance (e.g. text, fill color)."""
        shape = self.get_shape(instance_id)
        if not shape or not shape.get("component_id"):
            raise KeyError("Not a component instance.")
        overrides = shape.get("overrides") or {}
        overrides[field] = value
        return self.update_shape(instance_id, {"overrides": overrides})

    def get_color_value(self, shape):
        """Resolve the effective color for a shape.
        If the shape references a color variable, return that variable's value.
        Otherwise return the shape's own color field."""
        var_id = shape.get("color_var")
        if var_id:
            for v in self.color_variables:
                if v["id"] == var_id:
                    return v["value"]
        return shape.get("color", "#000000")

    # ---------- Delete ----------

    def delete_shape(self, shape_id):
        """Delete a shape. A frame also deletes all its children."""
        index = self._index(shape_id)
        target = self.shapes[index]
        # Remember the state before this change, so the user can undo it.
        self._push_history()

        if target["type"] == "frame":
            deleted_ids = [target["id"]] + [
                shape["id"] for shape in self.shapes if shape["parent"] == target["id"]
            ]
            self.shapes = [shape for shape in self.shapes if shape["id"] not in deleted_ids]
        else:
            deleted_ids = [target["id"]]
            del self.shapes[index]

        return deleted_ids

    # ---------- Save and load ----------

    def load_shapes(self, data):
        """Replace all shapes with a saved design. Accept a list or {'shapes': [...]}."""
        # Restore color variables (if present in saved data).
        raw_vars = None
        if isinstance(data, dict):
            raw_vars = data.get("color_variables")
            data = data.get("shapes")
        if not isinstance(data, list):
            raise ValueError("Design must contain a 'shapes' list.")

        loaded = []
        frames = {}
        others = []
        seen_ids = set()

        if isinstance(raw_vars, list):
            self.color_variables = []
            for raw_var in raw_vars:
                if isinstance(raw_var, dict):
                    var = {
                        "id": _to_int(raw_var.get("id"), "id"),
                        "name": _to_name(raw_var.get("name"), f"Variable {raw_var.get('id')}"),
                        "value": _to_color(raw_var.get("value", "#000000")),
                    }
                    self.color_variables.append(var)
                    self._next_var_id = max(self._next_var_id, var["id"] + 1)

        # Frames first, so shapes can check their parent frame.
        for raw in data:
            if not isinstance(raw, dict):
                raise ValueError("Each shape must be an object.")
            kind = raw.get("type")
            if kind not in SHAPE_TYPES:
                raise ValueError("Each shape type must be 'frame', 'rect', 'circle' or 'text'.")

            shape_id = _to_int(raw.get("id"), "id")
            if shape_id < 1 or shape_id in seen_ids:
                raise ValueError("Shape ids must be positive and unique.")
            seen_ids.add(shape_id)

            if kind == "frame":
                frame = {
                    "id": shape_id,
                    "type": "frame",
                    "parent": None,
                    "x": max(0, _to_int(raw.get("x", 80), "x")),
                    "y": max(0, _to_int(raw.get("y", 80), "y")),
                    "width": _clamp(_to_int(raw.get("width", FRAME_WIDTH), "width"),
                                    MIN_FRAME_SIZE, MAX_FRAME_SIZE),
                    "height": _clamp(_to_int(raw.get("height", FRAME_HEIGHT), "height"),
                                     MIN_FRAME_SIZE, MAX_FRAME_SIZE),
                    "radius": _clamp(_to_int(raw.get("radius", 0), "radius"), 0, 100),
                    "opacity": _clamp(_to_int(raw.get("opacity", 100), "opacity"), 0, 100),
                    "color": _to_color(raw.get("color", DEFAULT_FRAME_COLOR)),
                    "z": _to_int(raw.get("z", 0), "z"),
                    "name": _to_name(raw.get("name"), f"Screen {shape_id}"),
                    "rotation": _to_int(raw.get("rotation", 0), "rotation"),
                    "visible": _to_bool(raw.get("visible", True), "visible"),
                    "locked": _to_bool(raw.get("locked", False), "locked"),
                    "font_size": _to_font_size(raw.get("font_size", 16)),
                    "text": _to_text(raw.get("text", "")),
                    "text_color": _to_color(raw.get("text_color", "#000000")),
                    "text_align": raw.get("text_align", "left") if raw.get("text_align") in ("left", "center", "right") else "left",
                    "font_weight": raw.get("font_weight", "normal") if raw.get("font_weight") in ("normal", "bold") else "normal",
                    "clip": _to_bool(raw.get("clip", True), "clip"),
                    "css": str(raw.get("css", ""))[:2000],
                    "group": raw.get("group", None),
                    "stroke_color": _to_color(raw.get("stroke_color", "#000000")),
                    "stroke_width": _clamp(_to_int(raw.get("stroke_width", 0), "stroke_width"), 0, 50),
                    "shadow": _to_bool(raw.get("shadow", False), "shadow"),
                    "shadow_blur": _clamp(_to_int(raw.get("shadow_blur", 4), "shadow_blur"), 0, 50),
                    "grid_enabled": _to_bool(raw.get("grid_enabled", False), "grid_enabled"),
                    "grid_type": raw.get("grid_type", "columns") if raw.get("grid_type") in ("columns", "rows", "pixel") else "columns",
                    "grid_columns": _clamp(_to_int(raw.get("grid_columns", 4), "grid_columns"), 1, 100),
                    "grid_gutter": _clamp(_to_int(raw.get("grid_gutter", 20), "grid_gutter"), 0, 200),
                    "grid_margin": _clamp(_to_int(raw.get("grid_margin", 20), "grid_margin"), 0, 200),
                    "grid_rows": _clamp(_to_int(raw.get("grid_rows", 4), "grid_rows"), 1, 100),
                    "grid_pixel_size": _clamp(_to_int(raw.get("grid_pixel_size", 4), "grid_pixel_size"), 1, 50),
                    "include_grid_export": _to_bool(raw.get("include_grid_export", False), "include_grid_export"),
                    "constraint_h": raw.get("constraint_h", "left") if raw.get("constraint_h") in ("left", "center", "right", "scale") else "left",
                    "constraint_v": raw.get("constraint_v", "top") if raw.get("constraint_v") in ("top", "center", "bottom", "scale") else "top",
                    "min_w": _clamp(_to_int(raw.get("min_w", MIN_RECT_SIZE), "min_w"), MIN_RECT_SIZE, MAX_FRAME_SIZE),
                    "min_h": _clamp(_to_int(raw.get("min_h", MIN_RECT_SIZE), "min_h"), MIN_RECT_SIZE, MAX_FRAME_SIZE),
                    "max_w": _clamp(_to_int(raw.get("max_w", MAX_FRAME_SIZE), "max_w"), MIN_RECT_SIZE, MAX_FRAME_SIZE),
                    "max_h": _clamp(_to_int(raw.get("max_h", MAX_FRAME_SIZE), "max_h"), MIN_RECT_SIZE, MAX_FRAME_SIZE),
                    "color_var": raw.get("color_var", None),
                    # Group A: Position and Transform
                    "flip_h": _to_bool(raw.get("flip_h", False), "flip_h"),
                    "flip_v": _to_bool(raw.get("flip_v", False), "flip_v"),
                    "parent_align_h": raw.get("parent_align_h", "left") if raw.get("parent_align_h") in ("left", "center", "right") else "left",
                    "parent_align_v": raw.get("parent_align_v", "top") if raw.get("parent_align_v") in ("top", "center", "bottom") else "top",
                    # Appearance
                    "blend_mode": raw.get("blend_mode", "normal") if raw.get("blend_mode") in ("normal", "multiply", "screen", "overlay", "darken", "lighten") else "normal",
                    "link_corners": _to_bool(raw.get("link_corners", False), "link_corners"),
                    "fill_type": raw.get("fill_type", "solid") if raw.get("fill_type") in ("solid", "linear", "radial") else "solid",
                    # Stroke
                    "stroke_position": raw.get("stroke_position", "inside") if raw.get("stroke_position") in ("inside", "center", "outside") else "inside",
                    "stroke_style": raw.get("stroke_style", "solid") if raw.get("stroke_style") in ("solid", "dashed") else "solid",
                    "stroke_top": _to_bool(raw.get("stroke_top", True), "stroke_top"),
                    "stroke_right": _to_bool(raw.get("stroke_right", True), "stroke_right"),
                    "stroke_bottom": _to_bool(raw.get("stroke_bottom", True), "stroke_bottom"),
                    "stroke_left": _to_bool(raw.get("stroke_left", True), "stroke_left"),
                    # Effects
                    "inner_shadow": _to_bool(raw.get("inner_shadow", False), "inner_shadow"),
                    "layer_blur": _clamp(_to_int(raw.get("layer_blur", 0), "layer_blur"), 0, 50),
                    "background_blur": _clamp(_to_int(raw.get("background_blur", 0), "background_blur"), 0, 50),
                    # Text
                    "font_family": raw.get("font_family", "Segoe UI") if raw.get("font_family") in ("Segoe UI", "Inter", "Roboto", "Helvetica", "Arial", "Georgia", "Times New Roman", "Courier New") else "Segoe UI",
                    "line_height": _clamp(_to_int(raw.get("line_height", 0), "line_height"), 0, 500) if raw.get("line_height") is not None else None,
                    "letter_spacing": _clamp(_to_int(raw.get("letter_spacing", 0), "letter_spacing"), -100, 100) if raw.get("letter_spacing") is not None else None,
                    "text_case": raw.get("text_case", "none") if raw.get("text_case") in ("none", "upper", "lower", "title") else "none",
                    "text_decoration": raw.get("text_decoration", "none") if raw.get("text_decoration") in ("none", "underline", "line-through") else "none",
                    "text_resizing": raw.get("text_resizing", "auto") if raw.get("text_resizing") in ("auto", "fixed") else "auto",
                    "max_lines": _clamp(_to_int(raw.get("max_lines", 0), "max_lines"), 1, 100) if raw.get("max_lines") is not None else None,
                    # Auto Layout
                    "auto_layout_enabled": _to_bool(raw.get("auto_layout_enabled", False), "auto_layout_enabled"),
                    "auto_layout_direction": raw.get("auto_layout_direction", "vertical") if raw.get("auto_layout_direction") in ("vertical", "horizontal") else "vertical",
                    "auto_layout_gap": _clamp(_to_int(raw.get("auto_layout_gap", 10), "auto_layout_gap"), 0, 500),
                    "auto_layout_padding_top": _clamp(_to_int(raw.get("auto_layout_padding_top", 0), "auto_layout_padding_top"), 0, 500),
                    "auto_layout_padding_right": _clamp(_to_int(raw.get("auto_layout_padding_right", 0), "auto_layout_padding_right"), 0, 500),
                    "auto_layout_padding_bottom": _clamp(_to_int(raw.get("auto_layout_padding_bottom", 0), "auto_layout_padding_bottom"), 0, 500),
                    "auto_layout_padding_left": _clamp(_to_int(raw.get("auto_layout_padding_left", 0), "auto_layout_padding_left"), 0, 500),
                    "auto_layout_align": raw.get("auto_layout_align", "start") if raw.get("auto_layout_align") in ("start", "center", "end") else "start",
                    "auto_layout_resizing_h": raw.get("auto_layout_resizing_h", "fixed") if raw.get("auto_layout_resizing_h") in ("fixed", "hug", "fill") else "fixed",
                    "auto_layout_resizing_v": raw.get("auto_layout_resizing_v", "fixed") if raw.get("auto_layout_resizing_v") in ("fixed", "hug", "fill") else "fixed",
                    # Component instance fields
                    "component_id": raw.get("component_id", None),
                    "overrides": raw.get("overrides", None),
                }
                frames[shape_id] = frame
                loaded.append(frame)
            else:
                others.append(raw)

        for raw in others:
            shape_id = _to_int(raw.get("id"), "id")  # Already checked above.
            kind = raw["type"]
            parent_id = _to_int(raw.get("parent"), "parent")
            frame = frames.get(parent_id)
            if frame is None:
                raise ValueError("Each shape must have a frame as its parent.")

            if kind == "rect":
                fallback = f"Rectangle {shape_id}"
                default_color = DEFAULT_RECT_COLOR
                default_width, default_height = min(160, frame["width"]), min(100, frame["height"])
            elif kind == "circle":
                fallback = f"Circle {shape_id}"
                default_color = DEFAULT_RECT_COLOR
                default_width = default_height = min(120, frame["width"], frame["height"])
            else:  # text
                fallback = f"Text {shape_id}"
                default_color = "#FFFFFF"
                default_width, default_height = min(160, frame["width"]), min(40, frame["height"])

            width = _clamp(_to_int(raw.get("width", default_width), "width"),
                           MIN_RECT_SIZE, frame["width"])
            height = _clamp(_to_int(raw.get("height", default_height), "height"),
                            MIN_RECT_SIZE, frame["height"])
            radius = 50 if kind == "circle" else _clamp(
                _to_int(raw.get("radius", 0), "radius"), 0, 100)
            loaded.append({
                "id": shape_id,
                "type": kind,
                "parent": parent_id,
                "x": _clamp(_to_int(raw.get("x", 0), "x"), 0, frame["width"] - width),
                "y": _clamp(_to_int(raw.get("y", 0), "y"), 0, frame["height"] - height),
                "width": width,
                "height": height,
                "radius": radius,
                "opacity": _clamp(_to_int(raw.get("opacity", 100), "opacity"), 0, 100),
                "color": _to_color(raw.get("color", default_color)),
                "z": _to_int(raw.get("z", 0), "z"),
                "name": _to_name(raw.get("name"), fallback),
                "rotation": _to_int(raw.get("rotation", 0), "rotation"),
                "visible": _to_bool(raw.get("visible", True), "visible"),
                "locked": _to_bool(raw.get("locked", False), "locked"),
                "font_size": _to_font_size(raw.get("font_size", 16)),
                "text": _to_text(raw.get("text", "Text" if kind == "text" else "")),
                "text_color": _to_color(raw.get("text_color", "#000000")),
                "text_align": raw.get("text_align", "left") if raw.get("text_align") in ("left", "center", "right") else "left",
                "font_weight": raw.get("font_weight", "normal") if raw.get("font_weight") in ("normal", "bold") else "normal",
                "clip": _to_bool(raw.get("clip", True), "clip"),
                "css": str(raw.get("css", ""))[:2000],
                "group": raw.get("group", None),
                "stroke_color": _to_color(raw.get("stroke_color", "#000000")),
                "stroke_width": _clamp(_to_int(raw.get("stroke_width", 0), "stroke_width"), 0, 50),
                "shadow": _to_bool(raw.get("shadow", False), "shadow"),
                "shadow_blur": _clamp(_to_int(raw.get("shadow_blur", 4), "shadow_blur"), 0, 50),
                "grid_enabled": _to_bool(raw.get("grid_enabled", False), "grid_enabled"),
                "grid_type": raw.get("grid_type", "columns") if raw.get("grid_type") in ("columns", "rows", "pixel") else "columns",
                "grid_columns": _clamp(_to_int(raw.get("grid_columns", 4), "grid_columns"), 1, 100),
                "grid_gutter": _clamp(_to_int(raw.get("grid_gutter", 20), "grid_gutter"), 0, 200),
                "grid_margin": _clamp(_to_int(raw.get("grid_margin", 20), "grid_margin"), 0, 200),
                "grid_rows": _clamp(_to_int(raw.get("grid_rows", 4), "grid_rows"), 1, 100),
                "grid_pixel_size": _clamp(_to_int(raw.get("grid_pixel_size", 4), "grid_pixel_size"), 1, 50),
                "include_grid_export": _to_bool(raw.get("include_grid_export", False), "include_grid_export"),
                "constraint_h": raw.get("constraint_h", "left") if raw.get("constraint_h") in ("left", "center", "right", "scale") else "left",
                "constraint_v": raw.get("constraint_v", "top") if raw.get("constraint_v") in ("top", "center", "bottom", "scale") else "top",
                "min_w": _clamp(_to_int(raw.get("min_w", MIN_RECT_SIZE), "min_w"), MIN_RECT_SIZE, MAX_FRAME_SIZE),
                "min_h": _clamp(_to_int(raw.get("min_h", MIN_RECT_SIZE), "min_h"), MIN_RECT_SIZE, MAX_FRAME_SIZE),
                "max_w": _clamp(_to_int(raw.get("max_w", MAX_FRAME_SIZE), "max_w"), MIN_RECT_SIZE, MAX_FRAME_SIZE),
                "max_h": _clamp(_to_int(raw.get("max_h", MAX_FRAME_SIZE), "max_h"), MIN_RECT_SIZE, MAX_FRAME_SIZE),
                "color_var": raw.get("color_var", None),
                # Group A: Position and Transform
                "flip_h": _to_bool(raw.get("flip_h", False), "flip_h"),
                "flip_v": _to_bool(raw.get("flip_v", False), "flip_v"),
                "parent_align_h": raw.get("parent_align_h", "left") if raw.get("parent_align_h") in ("left", "center", "right") else "left",
                "parent_align_v": raw.get("parent_align_v", "top") if raw.get("parent_align_v") in ("top", "center", "bottom") else "top",
                    # Appearance
                    "blend_mode": raw.get("blend_mode", "normal") if raw.get("blend_mode") in ("normal", "multiply", "screen", "overlay", "darken", "lighten") else "normal",
                    "link_corners": _to_bool(raw.get("link_corners", False), "link_corners"),
                    "fill_type": raw.get("fill_type", "solid") if raw.get("fill_type") in ("solid", "linear", "radial") else "solid",
                    # Stroke
                    "stroke_position": raw.get("stroke_position", "inside") if raw.get("stroke_position") in ("inside", "center", "outside") else "inside",
                    "stroke_style": raw.get("stroke_style", "solid") if raw.get("stroke_style") in ("solid", "dashed") else "solid",
                    "stroke_top": _to_bool(raw.get("stroke_top", True), "stroke_top"),
                    "stroke_right": _to_bool(raw.get("stroke_right", True), "stroke_right"),
                    "stroke_bottom": _to_bool(raw.get("stroke_bottom", True), "stroke_bottom"),
                    "stroke_left": _to_bool(raw.get("stroke_left", True), "stroke_left"),
                    # Effects
                    "inner_shadow": _to_bool(raw.get("inner_shadow", False), "inner_shadow"),
                    "layer_blur": _clamp(_to_int(raw.get("layer_blur", 0), "layer_blur"), 0, 50),
                    "background_blur": _clamp(_to_int(raw.get("background_blur", 0), "background_blur"), 0, 50),
                    # Text
                    "font_family": raw.get("font_family", "Segoe UI") if raw.get("font_family") in ("Segoe UI", "Inter", "Roboto", "Helvetica", "Arial", "Georgia", "Times New Roman", "Courier New") else "Segoe UI",
                    "line_height": _clamp(_to_int(raw.get("line_height", 0), "line_height"), 0, 500) if raw.get("line_height") is not None else None,
                    "letter_spacing": _clamp(_to_int(raw.get("letter_spacing", 0), "letter_spacing"), -100, 100) if raw.get("letter_spacing") is not None else None,
                    "text_case": raw.get("text_case", "none") if raw.get("text_case") in ("none", "upper", "lower", "title") else "none",
                    "text_decoration": raw.get("text_decoration", "none") if raw.get("text_decoration") in ("none", "underline", "line-through") else "none",
                    "text_resizing": raw.get("text_resizing", "auto") if raw.get("text_resizing") in ("auto", "fixed") else "auto",
                    "max_lines": _clamp(_to_int(raw.get("max_lines", 0), "max_lines"), 1, 100) if raw.get("max_lines") is not None else None,
                    # Auto Layout
                    "auto_layout_enabled": _to_bool(raw.get("auto_layout_enabled", False), "auto_layout_enabled"),
                    "auto_layout_direction": raw.get("auto_layout_direction", "vertical") if raw.get("auto_layout_direction") in ("vertical", "horizontal") else "vertical",
                    "auto_layout_gap": _clamp(_to_int(raw.get("auto_layout_gap", 10), "auto_layout_gap"), 0, 500),
                    "auto_layout_padding_top": _clamp(_to_int(raw.get("auto_layout_padding_top", 0), "auto_layout_padding_top"), 0, 500),
                    "auto_layout_padding_right": _clamp(_to_int(raw.get("auto_layout_padding_right", 0), "auto_layout_padding_right"), 0, 500),
                    "auto_layout_padding_bottom": _clamp(_to_int(raw.get("auto_layout_padding_bottom", 0), "auto_layout_padding_bottom"), 0, 500),
                    "auto_layout_padding_left": _clamp(_to_int(raw.get("auto_layout_padding_left", 0), "auto_layout_padding_left"), 0, 500),
                    "auto_layout_align": raw.get("auto_layout_align", "start") if raw.get("auto_layout_align") in ("start", "center", "end") else "start",
                    "auto_layout_resizing_h": raw.get("auto_layout_resizing_h", "fixed") if raw.get("auto_layout_resizing_h") in ("fixed", "hug", "fill") else "fixed",
                    "auto_layout_resizing_v": raw.get("auto_layout_resizing_v", "fixed") if raw.get("auto_layout_resizing_v") in ("fixed", "hug", "fill") else "fixed",
                    # Component instance fields
                    "component_id": raw.get("component_id", None),
                    "overrides": raw.get("overrides", None),
                })

        # Everything is valid. Replace the old design now.
        self.shapes = loaded
        self._next_id = max(seen_ids, default=0) + 1
        self._history = []
        self._redo_stack = []
        return self.list_shapes()
