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
DEFAULT_FRAME_COLOR = "#FFFFFF"   # White screen looks good on the dark canvas.
DEFAULT_RECT_COLOR = "#6C63FF"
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


class Brain:
    """Hold all shapes in memory and change them."""

    def __init__(self):
        self.shapes = []
        self._next_id = 1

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
        """Add a frame or a rectangle and return it."""
        if not isinstance(data, dict):
            raise ValueError("Shape data must be a JSON object.")

        kind = data.get("type")
        if kind not in ("frame", "rect"):
            raise ValueError("Type must be 'frame' or 'rect'.")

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

        else:
            # A rectangle must live inside a frame.
            if data.get("parent") is None:
                raise ValueError("Add a frame first, then add a rectangle inside it.")
            parent = _to_int(data.get("parent"), "parent")
            frame = self._find(parent)
            if frame is None or frame["type"] != "frame":
                raise ValueError("Add a frame first, then add a rectangle inside it.")

            frame_w, frame_h = frame["width"], frame["height"]
            width = _clamp(_to_int(data.get("width", min(160, frame_w)), "width"),
                           MIN_RECT_SIZE, frame_w)
            height = _clamp(_to_int(data.get("height", min(100, frame_h)), "height"),
                            MIN_RECT_SIZE, frame_h)

            # Move each new rectangle a little so they do not sit on top of each other.
            child_count = len([shape for shape in self.shapes if shape["parent"] == parent])
            offset = (child_count % 8) * 24
            x = _clamp(_to_int(data.get("x", min(40 + offset, frame_w - width)), "x"),
                       0, frame_w - width)
            y = _clamp(_to_int(data.get("y", min(40 + offset, frame_h - height)), "y"),
                       0, frame_h - height)
            default_color = DEFAULT_RECT_COLOR
            default_name = self._next_name("Rectangle")

        shape = {
            "id": self._next_id,
            "type": kind,
            "parent": parent,
            "x": x,
            "y": y,
            "width": width,
            "height": height,
            "radius": _clamp(_to_int(data.get("radius", 0), "radius"), 0, 100),
            "opacity": _clamp(_to_int(data.get("opacity", 100), "opacity"), 0, 100),
            "color": _to_color(data.get("color", default_color)),
            "z": self._top_z(parent) + 1,
            "name": _to_name(data.get("name"), default_name),
        }

        self.shapes.append(shape)
        self._next_id += 1
        return copy.deepcopy(shape)

    # ---------- Update ----------

    def update_shape(self, shape_id, changes):
        """Change some fields of a shape and return the new shape."""
        index = self._index(shape_id)
        shape = self.shapes[index]
        if not isinstance(changes, dict):
            raise ValueError("Changes must be a JSON object.")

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
        # Unknown fields are ignored.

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

            # Keep the rectangle fully inside its frame.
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

    # ---------- Delete ----------

    def delete_shape(self, shape_id):
        """Delete a shape. A frame also deletes all its rectangles."""
        index = self._index(shape_id)
        target = self.shapes[index]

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
        rectangles = []
        seen_ids = set()

        # Frames first, so rectangles can check their parent frame.
        for raw in data:
            if not isinstance(raw, dict):
                raise ValueError("Each shape must be an object.")
            kind = raw.get("type")
            if kind not in ("frame", "rect"):
                raise ValueError("Each shape type must be 'frame' or 'rect'.")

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
                }
                frames[shape_id] = frame
                loaded.append(frame)
            else:
                rectangles.append(raw)

        for raw in rectangles:
            shape_id = _to_int(raw.get("id"), "id")  # Already checked above.
            parent_id = _to_int(raw.get("parent"), "parent")
            frame = frames.get(parent_id)
            if frame is None:
                raise ValueError("Each rectangle must have a frame as its parent.")

            width = _clamp(_to_int(raw.get("width", min(160, frame["width"])), "width"),
                           MIN_RECT_SIZE, frame["width"])
            height = _clamp(_to_int(raw.get("height", min(100, frame["height"])), "height"),
                            MIN_RECT_SIZE, frame["height"])
            loaded.append({
                "id": shape_id,
                "type": "rect",
                "parent": parent_id,
                "x": _clamp(_to_int(raw.get("x", 0), "x"), 0, frame["width"] - width),
                "y": _clamp(_to_int(raw.get("y", 0), "y"), 0, frame["height"] - height),
                "width": width,
                "height": height,
                "radius": _clamp(_to_int(raw.get("radius", 0), "radius"), 0, 100),
                "opacity": _clamp(_to_int(raw.get("opacity", 100), "opacity"), 0, 100),
                "color": _to_color(raw.get("color", DEFAULT_RECT_COLOR)),
                "z": _to_int(raw.get("z", 0), "z"),
                "name": _to_name(raw.get("name"), f"Rectangle {shape_id}"),
            })

        # Everything is valid. Replace the old design now.
        self.shapes = loaded
        self._next_id = max(seen_ids, default=0) + 1
        return self.list_shapes()
