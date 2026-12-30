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
        }

        # Remember the state before this change, so the user can undo it.
        self._push_history()
        self.shapes.append(shape)
        self._next_id += 1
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
        # Unknown fields are ignored.

        # A circle always keeps radius 50.
        if updated["type"] == "circle":
            updated["radius"] = 50

        # Size fields come before position fields, so the order in the JSON does not matter.
        if shape["type"] == "frame":
            if "width" in changes:
                updated["width"] = _clamp(_to_int(changes["width"], "width"),
                                          MIN_FRAME_SIZE, MAX_FRAME_SIZE)
            if "height" in changes:
                updated["height"] = _clamp(_to_int(changes["height"], "height"),
                                           MIN_FRAME_SIZE, MAX_FRAME_SIZE)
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

        # If a frame gets smaller, keep its children inside it.
        if shape["type"] == "frame":
            for child in self.shapes:
                if child["parent"] != updated["id"]:
                    continue
                child["width"] = min(child["width"], updated["width"])
                child["height"] = min(child["height"], updated["height"])
                child["x"] = min(child["x"], updated["width"] - child["width"])
                child["y"] = min(child["y"], updated["height"] - child["height"])

        return copy.deepcopy(updated)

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
        if isinstance(data, dict):
            data = data.get("shapes")
        if not isinstance(data, list):
            raise ValueError("Design must contain a 'shapes' list.")

        loaded = []
        frames = {}
        others = []
        seen_ids = set()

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
            })

        # Everything is valid. Replace the old design now.
        self.shapes = loaded
        self._next_id = max(seen_ids, default=0) + 1
        self._history = []
        self._redo_stack = []
        return self.list_shapes()
