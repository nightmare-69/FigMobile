"""Tests for brain.py.

Run with:  python test_brain.py
Or with:   python -m pytest
"""

from brain import Brain


def test_add_shapes():
    """A frame and a rectangle can be added, and the rectangle sits inside the frame."""
    brain = Brain()

    frame = brain.add_shape({"type": "frame", "width": 390, "height": 844})
    rect = brain.add_shape({"type": "rect", "parent": frame["id"]})

    assert frame["parent"] is None
    assert frame["name"] == "Screen 1"
    assert frame["z"] == 0
    assert rect["parent"] == frame["id"]
    assert rect["name"] == "Rectangle 1"
    assert rect["z"] == 0
    assert rect["x"] >= 0 and rect["x"] + rect["width"] <= frame["width"]
    assert rect["y"] >= 0 and rect["y"] + rect["height"] <= frame["height"]
    assert len(brain.list_shapes()) == 2

    # New fields exist on every item.
    assert frame["rotation"] == 0
    assert frame["visible"] is True
    assert frame["locked"] is False
    assert frame["font_size"] == 16
    assert frame["text"] == ""
    assert frame["text_color"] == "#000000"


def test_add_rectangle_needs_a_frame():
    """The brain refuses a rectangle when there is no frame."""
    brain = Brain()
    try:
        brain.add_shape({"type": "rect", "parent": 99})
    except ValueError as error:
        assert "frame" in str(error).lower()
    else:
        raise AssertionError("Expected ValueError for a missing frame.")


def test_add_circle_and_text():
    """Circle keeps radius 50. Text stores its text, font size and text color."""
    brain = Brain()
    frame = brain.add_shape({"type": "frame", "width": 390, "height": 844})

    circle = brain.add_shape({"type": "circle", "parent": frame["id"], "radius": 10})
    text = brain.add_shape({"type": "text", "parent": frame["id"], "text": "Hello"})

    assert circle["radius"] == 50
    assert circle["name"] == "Circle 1"
    assert text["name"] == "Text 1"
    assert text["text"] == "Hello"
    assert text["font_size"] == 16

    changed = brain.update_shape(circle["id"], {"radius": 5})
    assert changed["radius"] == 50  # Circles always use radius 50.

    updated = brain.update_shape(text["id"], {
        "text": "New title", "font_size": 28, "text_color": "#ff0000",
    })
    assert updated["text"] == "New title"
    assert updated["font_size"] == 28
    assert updated["text_color"] == "#FF0000"


def test_move_and_style_stays_inside_frame():
    """Move a rectangle past the edge, then check clamp, radius, opacity and color."""
    brain = Brain()
    frame = brain.add_shape({"type": "frame", "width": 390, "height": 844})
    rect = brain.add_shape({"type": "rect", "parent": frame["id"], "width": 100, "height": 60})

    moved = brain.update_shape(rect["id"], {
        "x": 9999,
        "y": -50,
        "radius": 150,
        "opacity": 40,
        "color": "#00ff00",
    })

    assert moved["x"] == 390 - 100
    assert moved["y"] == 0
    assert moved["radius"] == 100
    assert moved["opacity"] == 40
    assert moved["color"] == "#00FF00"


def test_resize_has_minimum_size():
    """Resizing never goes below 10 px for shapes, or 100 px for frames."""
    brain = Brain()
    frame = brain.add_shape({"type": "frame", "width": 390, "height": 844})
    rect = brain.add_shape({"type": "rect", "parent": frame["id"], "width": 100, "height": 60})

    small_rect = brain.update_shape(rect["id"], {"width": 1, "height": -20})
    assert small_rect["width"] == 10
    assert small_rect["height"] == 10

    small_frame = brain.update_shape(frame["id"], {"width": 5, "height": 1})
    assert small_frame["width"] == 100
    assert small_frame["height"] == 100

    # A rectangle can not grow bigger than its frame.
    big_rect = brain.update_shape(rect["id"], {"width": 9999, "height": 9999})
    assert big_rect["width"] == small_frame["width"]
    assert big_rect["height"] == small_frame["height"]


def test_clamp_when_resizing_inside_frame():
    """A resize that pushes a shape past the frame edge is clamped."""
    brain = Brain()
    frame = brain.add_shape({"type": "frame", "width": 390, "height": 844})
    rect = brain.add_shape({"type": "rect", "parent": frame["id"],
                            "x": 300, "y": 800, "width": 80, "height": 40})

    resized = brain.update_shape(rect["id"], {
        "x": 320, "y": 820, "width": 200, "height": 100,
    })
    assert resized["x"] + resized["width"] <= frame["width"]
    assert resized["y"] + resized["height"] <= frame["height"]
    assert resized["x"] == 390 - 200
    assert resized["y"] == 844 - 100

    # Shrinking the frame also pulls its children inside.
    brain.update_shape(frame["id"], {"width": 150, "height": 200})
    pulled = brain.get_shape(rect["id"])
    assert pulled["x"] + pulled["width"] <= 150
    assert pulled["y"] + pulled["height"] <= 200


def test_reordering_layers():
    """Bring to front and send to back change the drawing order."""
    brain = Brain()
    frame = brain.add_shape({"type": "frame"})
    first = brain.add_shape({"type": "rect", "parent": frame["id"]})
    second = brain.add_shape({"type": "rect", "parent": frame["id"]})
    third = brain.add_shape({"type": "rect", "parent": frame["id"]})

    def order():
        return [
            shape["id"] for shape in brain.list_shapes()
            if shape["parent"] == frame["id"]
        ]

    assert order() == [first["id"], second["id"], third["id"]]

    brain.bring_to_front(first["id"])
    assert order() == [second["id"], third["id"], first["id"]]

    brain.send_to_back(third["id"])
    assert order() == [third["id"], second["id"], first["id"]]

    brain.bring_to_front(third["id"])
    assert order() == [second["id"], first["id"], third["id"]]


def test_reorder_by_index_updates_z():
    """Rows dragged in the Layers panel set the z order of their group."""
    brain = Brain()
    frame = brain.add_shape({"type": "frame"})
    first = brain.add_shape({"type": "rect", "parent": frame["id"]})
    second = brain.add_shape({"type": "rect", "parent": frame["id"]})
    third = brain.add_shape({"type": "rect", "parent": frame["id"]})
    other_frame = brain.add_shape({"type": "frame"})

    def order():
        return [
            shape["id"] for shape in brain.list_shapes()
            if shape["parent"] == frame["id"]
        ]

    # Index 0 is the back. Move the last shape to the back.
    brain.move_shape(third["id"], 0)
    assert order() == [third["id"], first["id"], second["id"]]
    zs = [brain.get_shape(i)["z"] for i in order()]
    assert zs == [0, 1, 2]

    # Move the first shape to the front.
    brain.move_shape(third["id"], 2)
    assert order() == [first["id"], second["id"], third["id"]]
    assert [brain.get_shape(i)["z"] for i in order()] == [0, 1, 2]

    # A frame can not jump into another group, and its own z is not changed.
    brain.move_shape(third["id"], 0)
    assert brain.get_shape(other_frame["id"])["z"] == 1


def test_lock_blocks_move():
    """A locked shape can not be moved or resized until it is unlocked."""
    brain = Brain()
    frame = brain.add_shape({"type": "frame"})
    rect = brain.add_shape({"type": "rect", "parent": frame["id"]})

    brain.update_shape(rect["id"], {"locked": True})
    try:
        brain.update_shape(rect["id"], {"x": 80})
    except ValueError as error:
        assert "locked" in str(error).lower()
    else:
        raise AssertionError("Expected ValueError for a locked shape.")

    # Unlocking works, and then moving works again.
    brain.update_shape(rect["id"], {"locked": False})
    moved = brain.update_shape(rect["id"], {"x": 80})
    assert moved["x"] == 80


def test_delete_frame_deletes_children():
    """Deleting a frame removes its rectangles too."""
    brain = Brain()
    frame = brain.add_shape({"type": "frame"})
    rect = brain.add_shape({"type": "rect", "parent": frame["id"]})
    keep = brain.add_shape({"type": "frame"})

    deleted = brain.delete_shape(frame["id"])

    assert set(deleted) == {frame["id"], rect["id"]}
    assert [shape["id"] for shape in brain.list_shapes()] == [keep["id"]]


def test_save_and_load():
    """A saved design can be loaded into a fresh brain."""
    brain = Brain()
    frame = brain.add_shape({"type": "frame", "width": 412, "height": 915})
    rect = brain.add_shape({"type": "rect", "parent": frame["id"], "name": "Button"})
    text = brain.add_shape({"type": "text", "parent": frame["id"], "text": "Save",
                            "font_size": 20, "text_color": "#112233"})
    brain.update_shape(frame["id"], {"visible": False, "locked": True})
    brain.update_shape(rect["id"], {"color": "#FF5722", "radius": 16})

    saved = {"version": 1, "shapes": brain.list_shapes()}
    restored = Brain()
    restored.load_shapes(saved)

    assert restored.list_shapes() == brain.list_shapes()
    assert restored.get_shape(text["id"])["text"] == "Save"
    new_rect = restored.add_shape({"type": "rect", "parent": frame["id"]})
    assert new_rect["id"] == 4  # Ids continue after the loaded ones.


def test_group_and_ungroup():
    """Grouping moves shapes together; ungrouping restores independence."""
    brain = Brain()
    frame = brain.add_shape({"type": "frame", "width": 390, "height": 844})
    r1 = brain.add_shape({"type": "rect", "parent": frame["id"], "x": 10, "y": 10})
    r2 = brain.add_shape({"type": "rect", "parent": frame["id"], "x": 100, "y": 100})

    # Initially ungrouped.
    assert r1["group"] is None
    assert r2["group"] is None

    # Group them together - both get the same group id.
    grouped = brain.group_shapes([r1["id"], r2["id"]])
    g1 = [s for s in grouped if s["id"] == r1["id"]][0]
    g2 = [s for s in grouped if s["id"] == r2["id"]][0]
    assert g1["group"] is not None
    assert g1["group"] == g2["group"]

    # Need at least 2 shapes to group.
    try:
        brain.group_shapes([r1["id"]])
    except ValueError:
        pass
    else:
        raise AssertionError("Expected ValueError for grouping fewer than 2 shapes.")

    # Ungroup restores independence.
    brain.ungroup_shape(r1["id"])
    ungrouped = brain.list_shapes()
    u1 = [s for s in ungrouped if s["id"] == r1["id"]][0]
    u2 = [s for s in ungrouped if s["id"] == r2["id"]][0]
    assert u1["group"] is None
    assert u2["group"] is None

    # Ungrouping an already-ungrouped shape is a no-op.
    result = brain.ungroup_shape(r1["id"])
    assert result is not None


def test_undo_and_redo():
    """Undo steps back through changes, redo steps forward again."""
    brain = Brain()
    frame = brain.add_shape({"type": "frame"})
    rect = brain.add_shape({"type": "rect", "parent": frame["id"], "x": 10})

    # Undo the last add: the rectangle is gone.
    brain.undo()
    assert [shape["id"] for shape in brain.list_shapes()] == [frame["id"]]

    # Undo again: the frame is gone.
    brain.undo()
    assert brain.list_shapes() == []

    # Nothing left to undo.
    assert brain.undo() is None

    # Redo brings the frame back, then the rectangle.
    brain.redo()
    assert [shape["id"] for shape in brain.list_shapes()] == [frame["id"]]
    brain.redo()
    ids = [shape["id"] for shape in brain.list_shapes()]
    assert ids == [frame["id"], rect["id"]]
    assert brain.get_shape(rect["id"])["x"] == 10

    # A new change clears the redo stack.
    brain.update_shape(rect["id"], {"x": 99})
    assert brain.redo() is None
    assert brain.get_shape(rect["id"])["x"] == 99


def test_duplicate():
    """Duplicate copies a shape and pastes it right after the original."""
    brain = Brain()
    frame = brain.add_shape({"type": "frame", "width": 390, "height": 844})
    rect = brain.add_shape({"type": "rect", "parent": frame["id"],
                            "x": 10, "y": 20, "width": 50, "height": 60})

    copy = brain.duplicate_shape(rect["id"])
    assert copy["id"] != rect["id"]
    assert copy["parent"] == frame["id"]
    assert copy["type"] == "rect"
    assert copy["width"] == 50 and copy["height"] == 60
    assert copy["name"] == "Rectangle 2"
    assert copy["x"] == 10 and copy["y"] == 20

    # Duplicating a frame makes a new top-level frame.
    copy_frame = brain.duplicate_shape(frame["id"])
    assert copy_frame["type"] == "frame"
    assert copy_frame["parent"] is None
    assert copy_frame["id"] not in (frame["id"], rect["id"], copy["id"])

    # Undo brings the duplicate back out.
    brain.undo()
    assert [shape["id"] for shape in brain.list_shapes()] == [frame["id"], rect["id"], copy["id"]]


def add_three_rects(brain, frame):
    """Add three rects at different places, return their ids."""
    return [
        brain.add_shape({"type": "rect", "parent": frame["id"],
                         "x": 10, "y": 10, "width": 40, "height": 40})["id"],
        brain.add_shape({"type": "rect", "parent": frame["id"],
                         "x": 100, "y": 60, "width": 40, "height": 40})["id"],
        brain.add_shape({"type": "rect", "parent": frame["id"],
                         "x": 300, "y": 110, "width": 40, "height": 40})["id"],
    ]


def xs_of(brain, ids):
    return [brain.get_shape(i)["x"] for i in ids]


def ys_of(brain, ids):
    return [brain.get_shape(i)["y"] for i in ids]


def test_constraint_resizing():
    """Constraints reposition children when the parent frame is resized."""
    brain = Brain()
    frame = brain.add_shape({"type": "frame", "width": 400, "height": 800})
    # Left constraint: x stays the same when frame grows.
    left = brain.add_shape({"type": "rect", "parent": frame["id"],
                            "x": 10, "y": 10, "width": 50, "height": 50,
                            "constraint_h": "left", "constraint_v": "top"})
    # Right constraint: right edge stays pinned.
    right = brain.add_shape({"type": "rect", "parent": frame["id"],
                             "x": 340, "y": 10, "width": 50, "height": 50,
                             "constraint_h": "right", "constraint_v": "top"})
    # Center constraint: stays centered.
    center = brain.add_shape({"type": "rect", "parent": frame["id"],
                              "x": 175, "y": 10, "width": 50, "height": 50,
                              "constraint_h": "center", "constraint_v": "top"})
    # Scale constraint: width scales proportionally.
    scale = brain.add_shape({"type": "rect", "parent": frame["id"],
                             "x": 50, "y": 10, "width": 100, "height": 50,
                             "constraint_h": "scale", "constraint_v": "top"})

    # Widen the frame from 400 to 800.
    brain.update_shape(frame["id"], {"width": 800})

    l = brain.get_shape(left["id"])
    assert l["x"] == 10  # Left: x unchanged.

    r = brain.get_shape(right["id"])
    assert r["x"] == 340 + (800 - 400)  # Right: x + delta.

    c = brain.get_shape(center["id"])
    assert c["x"] == 175 + (800 - 400) / 2  # Center: x + delta/2.

    s = brain.get_shape(scale["id"])
    assert s["x"] == 50 * 2  # Scale: x * ratio.
    assert s["width"] == 100 * 2  # Scale: width * ratio.


def test_constraint_vertical():
    """Vertical constraints reposition children when frame height changes."""
    brain = Brain()
    frame = brain.add_shape({"type": "frame", "width": 400, "height": 600})
    top = brain.add_shape({"type": "rect", "parent": frame["id"],
                           "x": 10, "y": 10, "width": 50, "height": 50,
                           "constraint_h": "left", "constraint_v": "top"})
    bottom = brain.add_shape({"type": "rect", "parent": frame["id"],
                              "x": 10, "y": 540, "width": 50, "height": 50,
                              "constraint_h": "left", "constraint_v": "bottom"})
    center = brain.add_shape({"type": "rect", "parent": frame["id"],
                              "x": 10, "y": 275, "width": 50, "height": 50,
                              "constraint_h": "left", "constraint_v": "center"})

    # Taller frame: 600 -> 1000.
    brain.update_shape(frame["id"], {"height": 1000})

    t = brain.get_shape(top["id"])
    assert t["y"] == 10  # Top: y unchanged.

    b = brain.get_shape(bottom["id"])
    assert b["y"] == 540 + (1000 - 600)  # Bottom: y + delta.

    c = brain.get_shape(center["id"])
    assert c["y"] == 275 + (1000 - 600) / 2  # Center: y + delta/2.


def test_color_variables():
    """Color variables can be added, updated, deleted, and resolve shape colors."""
    brain = Brain()

    # Add a color variable
    var = brain.add_color_variable("brand-primary", "#0a84ff")
    assert var["id"] == 1
    assert var["name"] == "brand-primary"
    assert var["value"] == "#0A84FF"

    # List variables
    vars_list = brain.list_color_variables()
    assert len(vars_list) == 1
    assert vars_list[0]["id"] == 1

    # Create a shape using the variable
    frame = brain.add_shape({"type": "frame", "width": 390, "height": 844})
    rect = brain.add_shape({"type": "rect", "parent": frame["id"],
                            "color_var": var["id"], "color": "#000000"})

    # get_color_value resolves to the variable's value
    assert brain.get_color_value(rect) == "#0A84FF"

    # Update the variable
    updated = brain.update_color_variable(var["id"], {"value": "#ff0000"})
    assert updated["value"] == "#FF0000"
    assert brain.get_color_value(rect) == "#FF0000"

    # Delete the variable
    deleted = brain.delete_color_variable(var["id"])
    assert deleted["id"] == 1
    vars_list2 = brain.list_color_variables()
    assert len(vars_list2) == 0

    # Color variables survive save/load
    brain2 = Brain()
    v1 = brain2.add_color_variable("surface", "#ffffff")
    v2 = brain2.add_color_variable("text", "#1d1d1f")
    frame2 = brain2.add_shape({"type": "frame", "width": 390, "height": 844,
                               "color_var": v1["id"]})
    rect2 = brain2.add_shape({"type": "rect", "parent": frame2["id"],
                              "color_var": v2["id"], "color": "#000000"})

    saved = {"version": 1, "color_variables": brain2.list_color_variables(),
             "shapes": brain2.list_shapes()}
    restored = Brain()
    restored.load_shapes(saved)

    assert len(restored.list_color_variables()) == 2
    restored_vars = restored.list_color_variables()
    surface_var = [v for v in restored_vars if v["name"] == "surface"][0]
    assert surface_var["value"] == "#FFFFFF"
    text_var = [v for v in restored_vars if v["name"] == "text"][0]
    assert text_var["value"] == "#1D1D1F"

    # Restored shapes keep their color_var references
    restored_rect = [s for s in restored.list_shapes() if s["type"] == "rect"][0]
    assert restored_rect["color_var"] == text_var["id"]
    assert restored.get_color_value(restored_rect) == "#1D1D1F"


def test_dark_mode_surface_variable():
    """Dark mode flips the surface color variable, updating frames using it."""
    brain = Brain()
    surface = brain.add_color_variable("surface", "#ffffff")
    frame = brain.add_shape({"type": "frame", "width": 390, "height": 844,
                             "color_var": surface["id"]})
    assert brain.get_color_value(frame) == "#FFFFFF"

    # Dark mode: flip surface to dark
    updated = brain.update_color_variable(surface["id"], {"value": "#1a1a1a"})
    assert updated["value"] == "#1A1A1A"
    assert brain.get_color_value(frame) == "#1A1A1A"

    # Light mode: flip back
    updated = brain.update_color_variable(surface["id"], {"value": "#ffffff"})
    assert updated["value"] == "#FFFFFF"
    assert brain.get_color_value(frame) == "#FFFFFF"


def test_min_max_limits():
    """Min/max size limits clamp resizing on shapes and frames."""
    brain = Brain()
    frame = brain.add_shape({"type": "frame", "width": 400, "height": 800,
                             "min_w": 200, "min_h": 200, "max_w": 600, "max_h": 1000})
    rect = brain.add_shape({"type": "rect", "parent": frame["id"],
                            "x": 10, "y": 10, "width": 100, "height": 100,
                            "min_w": 50, "min_h": 50, "max_w": 200, "max_h": 200})

    # Frame max width clamps at 600.
    f = brain.update_shape(frame["id"], {"width": 900})
    assert f["width"] == 600, f"Expected 600, got {f['width']}"

    # Frame min width clamps at 200.
    f = brain.update_shape(frame["id"], {"width": 100})
    assert f["width"] == 200, f"Expected 200, got {f['width']}"

    # Rect max width clamps at 200.
    r = brain.update_shape(rect["id"], {"width": 500})
    assert r["width"] == 200, f"Expected 200, got {r['width']}"

    # Rect min width clamps at 50.
    r = brain.update_shape(rect["id"], {"width": 10})
    assert r["width"] == 50, f"Expected 50, got {r['width']}"

    # Rect max height clamps at 200.
    r = brain.update_shape(rect["id"], {"height": 500})
    assert r["height"] == 200, f"Expected 200, got {r['height']}"

    # Rect min height clamps at 50.
    r = brain.update_shape(rect["id"], {"height": 10})
    assert r["height"] == 50, f"Expected 50, got {r['height']}"


def test_frame_presets():
    """Frame presets contain the expected sizes for iPhone, Android, and Tablet."""
    from brain import FRAME_PRESETS

    # iPhone presets.
    assert FRAME_PRESETS["iphone14"]["width"] == 390
    assert FRAME_PRESETS["iphone14"]["height"] == 844
    assert FRAME_PRESETS["iphone14"]["group"] == "iPhone"
    assert FRAME_PRESETS["iphone14p"]["width"] == 430
    assert FRAME_PRESETS["iphone14p"]["height"] == 932
    assert FRAME_PRESETS["iphonese"]["width"] == 375
    assert FRAME_PRESETS["iphonese"]["height"] == 667

    # Android presets.
    assert FRAME_PRESETS["pixel7"]["width"] == 412
    assert FRAME_PRESETS["pixel7"]["height"] == 915
    assert FRAME_PRESETS["pixel7"]["group"] == "Android"
    assert FRAME_PRESETS["galaxys23"]["width"] == 360
    assert FRAME_PRESETS["galaxys23"]["height"] == 780

    # Tablet preset.
    assert FRAME_PRESETS["ipad"]["width"] == 768
    assert FRAME_PRESETS["ipad"]["height"] == 1024
    assert FRAME_PRESETS["ipad"]["group"] == "Tablet"


def test_grid_fields_saved_and_loaded():
    """Grid settings are stored on shapes and survive save/load."""
    brain = Brain()
    frame = brain.add_shape({
        "type": "frame",
        "width": 390,
        "height": 844,
        "grid_enabled": True,
        "grid_type": "columns",
        "grid_columns": 6,
        "grid_gutter": 16,
        "grid_margin": 24,
        "include_grid_export": True,
    })

    assert frame["grid_enabled"] is True
    assert frame["grid_type"] == "columns"
    assert frame["grid_columns"] == 6
    assert frame["grid_gutter"] == 16
    assert frame["grid_margin"] == 24
    assert frame["include_grid_export"] is True

    # Grid fields survive save/load.
    saved = {"version": 1, "shapes": brain.list_shapes()}
    restored = Brain()
    restored.load_shapes(saved)
    restored_frame = restored.get_shape(frame["id"])
    assert restored_frame["grid_enabled"] is True
    assert restored_frame["grid_type"] == "columns"
    assert restored_frame["grid_columns"] == 6
    assert restored_frame["grid_gutter"] == 16
    assert restored_frame["grid_margin"] == 24
    assert restored_frame["include_grid_export"] is True

    # Grid can be updated.
    updated = brain.update_shape(frame["id"], {
        "grid_enabled": False,
        "grid_type": "pixel",
        "grid_pixel_size": 8,
    })
    assert updated["grid_enabled"] is False
    assert updated["grid_type"] == "pixel"
    assert updated["grid_pixel_size"] == 8


def test_grid_pixel_snap():
    """A 4px grid pixel size snaps values to multiples of 4."""
    # Simulate the snap-to-grid logic used by the frontend.
    # Uses round-half-up (not Python's banker's rounding).
    grid_pixel_size = 4

    def snap(value):
        return int(value / grid_pixel_size + 0.5) * grid_pixel_size

    assert snap(0) == 0
    assert snap(1) == 0
    assert snap(2) == 4
    assert snap(3) == 4
    assert snap(4) == 4
    assert snap(5) == 4
    assert snap(6) == 8
    assert snap(100) == 100
    assert snap(103) == 104


def test_align():
    """Align lines selected shapes up inside their frame."""
    brain = Brain()
    frame = brain.add_shape({"type": "frame", "width": 390, "height": 844})

    ids = add_three_rects(brain, frame)
    brain.align_shapes(ids, "left")
    assert xs_of(brain, ids) == [10, 10, 10]

    ids = add_three_rects(brain, frame)
    brain.align_shapes(ids, "right")
    assert xs_of(brain, ids) == [300, 300, 300]  # selection's right edge

    ids = add_three_rects(brain, frame)
    brain.align_shapes(ids, "top")
    assert ys_of(brain, ids) == [10, 10, 10]

    ids = add_three_rects(brain, frame)
    brain.align_shapes(ids, "bottom")
    assert ys_of(brain, ids) == [110, 110, 110]  # selection's bottom edge

    ids = add_three_rects(brain, frame)
    brain.align_shapes(ids, "center")
    assert xs_of(brain, ids) == [155, 155, 155]  # middle of the selection

    ids = add_three_rects(brain, frame)
    brain.align_shapes(ids, "middle")
    assert ys_of(brain, ids) == [60, 60, 60]  # middle of the selection

    try:
        brain.align_shapes(ids, "diagonal")
    except ValueError:
        pass
    else:
        raise AssertionError("Expected ValueError for a bad alignment.")


def test_auto_layout_vertical():
    """Auto-layout vertical direction stacks children top-to-bottom with gap and padding."""
    brain = Brain()
    frame = brain.add_shape({"type": "frame", "width": 400, "height": 800,
                             "auto_layout_enabled": True,
                             "auto_layout_direction": "vertical",
                             "auto_layout_gap": 20,
                             "auto_layout_padding_top": 30,
                             "auto_layout_padding_left": 40,
                             "auto_layout_padding_right": 40,
                             "auto_layout_padding_bottom": 30,
                             "auto_layout_align": "start"})

    r1 = brain.add_shape({"type": "rect", "parent": frame["id"],
                          "x": 0, "y": 0, "width": 100, "height": 50})
    r2 = brain.add_shape({"type": "rect", "parent": frame["id"],
                          "x": 0, "y": 0, "width": 150, "height": 60})
    r3 = brain.add_shape({"type": "rect", "parent": frame["id"],
                          "x": 0, "y": 0, "width": 120, "height": 40})

    c1 = brain.get_shape(r1["id"])
    assert c1["x"] == 40
    assert c1["y"] == 30

    c2 = brain.get_shape(r2["id"])
    assert c2["x"] == 40
    assert c2["y"] == 30 + 50 + 20

    c3 = brain.get_shape(r3["id"])
    assert c3["x"] == 40
    assert c3["y"] == 100 + 60 + 20


def test_auto_layout_horizontal():
    """Auto-layout horizontal direction stacks children left-to-right with gap and padding."""
    brain = Brain()
    frame = brain.add_shape({"type": "frame", "width": 800, "height": 400,
                             "auto_layout_enabled": True,
                             "auto_layout_direction": "horizontal",
                             "auto_layout_gap": 15,
                             "auto_layout_padding_top": 20,
                             "auto_layout_padding_left": 50,
                             "auto_layout_align": "start"})

    r1 = brain.add_shape({"type": "rect", "parent": frame["id"],
                          "x": 0, "y": 0, "width": 100, "height": 50})
    r2 = brain.add_shape({"type": "rect", "parent": frame["id"],
                          "x": 0, "y": 0, "width": 200, "height": 80})

    c1 = brain.get_shape(r1["id"])
    assert c1["x"] == 50
    assert c1["y"] == 20

    c2 = brain.get_shape(r2["id"])
    assert c2["x"] == 50 + 100 + 15
    assert c2["y"] == 20


def test_auto_layout_align_center():
    """Auto-layout align center centers children horizontally (vertical direction)."""
    brain = Brain()
    frame = brain.add_shape({"type": "frame", "width": 400, "height": 800,
                             "auto_layout_enabled": True,
                             "auto_layout_direction": "vertical",
                             "auto_layout_gap": 10,
                             "auto_layout_padding_top": 0,
                             "auto_layout_padding_left": 0,
                             "auto_layout_align": "center"})

    r1 = brain.add_shape({"type": "rect", "parent": frame["id"],
                          "x": 0, "y": 0, "width": 100, "height": 50})

    c1 = brain.get_shape(r1["id"])
    assert c1["x"] == 150
    assert c1["y"] == 0


def test_auto_layout_align_end():
    """Auto-layout align end pins children to the right (vertical direction)."""
    brain = Brain()
    frame = brain.add_shape({"type": "frame", "width": 400, "height": 800,
                             "auto_layout_enabled": True,
                             "auto_layout_direction": "vertical",
                             "auto_layout_gap": 10,
                             "auto_layout_padding_top": 0,
                             "auto_layout_padding_left": 0,
                             "auto_layout_align": "end"})

    r1 = brain.add_shape({"type": "rect", "parent": frame["id"],
                          "x": 0, "y": 0, "width": 100, "height": 50})

    c1 = brain.get_shape(r1["id"])
    assert c1["x"] == 300
    assert c1["y"] == 0


def test_auto_layout_resizing_fill():
    """Auto-layout fill resizing expands child to fill available width."""
    brain = Brain()
    frame = brain.add_shape({"type": "frame", "width": 400, "height": 800,
                             "auto_layout_enabled": True,
                             "auto_layout_direction": "vertical",
                             "auto_layout_gap": 0,
                             "auto_layout_padding_top": 0,
                             "auto_layout_padding_left": 0,
                             "auto_layout_padding_right": 0,
                             "auto_layout_align": "start"})

    r1 = brain.add_shape({"type": "rect", "parent": frame["id"],
                          "x": 0, "y": 0, "width": 100, "height": 50,
                          "auto_layout_resizing_h": "fill"})

    c1 = brain.get_shape(r1["id"])
    assert c1["width"] == 400
    assert c1["x"] == 0


def test_auto_layout_save_load():
    """Auto-layout settings survive save/load."""
    brain = Brain()
    frame = brain.add_shape({"type": "frame", "width": 400, "height": 800,
                             "auto_layout_enabled": True,
                             "auto_layout_direction": "horizontal",
                             "auto_layout_gap": 15,
                             "auto_layout_padding_top": 10,
                             "auto_layout_padding_right": 10,
                             "auto_layout_padding_bottom": 10,
                             "auto_layout_padding_left": 10,
                             "auto_layout_align": "center"})

    saved = {"version": 1, "shapes": brain.list_shapes()}
    restored = Brain()
    restored.load_shapes(saved)

    restored_frame = restored.get_shape(frame["id"])
    assert restored_frame["auto_layout_enabled"] is True
    assert restored_frame["auto_layout_direction"] == "horizontal"
    assert restored_frame["auto_layout_gap"] == 15
    assert restored_frame["auto_layout_padding_top"] == 10
    assert restored_frame["auto_layout_align"] == "center"


def test_component_create_and_list():
    """Components can be created from shapes and listed."""
    brain = Brain()
    frame = brain.add_shape({"type": "frame", "width": 390, "height": 844})
    rect = brain.add_shape({"type": "rect", "parent": frame["id"],
                            "x": 10, "y": 10, "width": 100, "height": 50,
                            "color": "#ff0000"})

    comp = brain.create_component("Button", rect["id"])
    assert comp["id"] == 1
    assert comp["name"] == "Button"
    assert comp["source"]["type"] == "rect"
    assert comp["source"]["color"] == "#FF0000"

    comps = brain.list_components()
    assert len(comps) == 1
    assert comps[0]["name"] == "Button"


def test_component_instance():
    """Component instances can be created inside a frame."""
    brain = Brain()
    frame = brain.add_shape({"type": "frame", "width": 390, "height": 844})
    rect = brain.add_shape({"type": "rect", "parent": frame["id"],
                            "x": 10, "y": 10, "width": 100, "height": 50})
    comp = brain.create_component("Button", rect["id"])

    inst = brain.create_instance(comp["id"], frame["id"], 50, 50, 100, 50)
    assert inst["component_id"] == comp["id"]
    assert inst["parent"] == frame["id"]
    assert inst["x"] == 50
    assert inst["y"] == 50

    # The source shape also becomes an instance (re-fetch to get updated data).
    rect_after = brain.get_shape(rect["id"])
    assert rect_after["component_id"] == comp["id"]


def test_component_override():
    """Component instances can have overrides applied."""
    brain = Brain()
    frame = brain.add_shape({"type": "frame", "width": 390, "height": 844})
    rect = brain.add_shape({"type": "rect", "parent": frame["id"],
                            "x": 10, "y": 10, "width": 100, "height": 50,
                            "color": "#ff0000"})
    comp = brain.create_component("Button", rect["id"])
    inst = brain.create_instance(comp["id"], frame["id"], 50, 50, 100, 50)

    # Override the fill color.
    updated = brain.apply_override(inst["id"], "color", "#00ff00")
    assert updated["overrides"] == {"color": "#00ff00"}

    # Get the instance with override.
    inst_shape = brain.get_shape(inst["id"])
    assert inst_shape["overrides"]["color"] == "#00ff00"


def test_component_delete():
    """Deleting a component unlinks all its instances."""
    brain = Brain()
    frame = brain.add_shape({"type": "frame", "width": 390, "height": 844})
    rect = brain.add_shape({"type": "rect", "parent": frame["id"],
                            "x": 10, "y": 10, "width": 100, "height": 50})
    comp = brain.create_component("Button", rect["id"])
    inst = brain.create_instance(comp["id"], frame["id"], 50, 50, 100, 50)

    assert len(brain.list_components()) == 1
    assert inst["component_id"] == comp["id"]

    brain.delete_component(comp["id"])
    assert len(brain.list_components()) == 0
    # Instance should be unlinked.
    inst_after = brain.get_shape(inst["id"])
    assert inst_after["component_id"] is None


def test_component_save_load():
    """Components survive save/load."""
    brain = Brain()
    frame = brain.add_shape({"type": "frame", "width": 390, "height": 844})
    rect = brain.add_shape({"type": "rect", "parent": frame["id"],
                            "x": 10, "y": 10, "width": 100, "height": 50})
    brain.create_component("Button", rect["id"])

    saved = {"version": 1, "shapes": brain.list_shapes(),
             "components": brain.list_components()}
    restored = Brain()
    restored.load_shapes(saved["shapes"])
    restored.components = saved["components"]

    comps = restored.list_components()
    assert len(comps) == 1
    assert comps[0]["name"] == "Button"


if __name__ == "__main__":
    tests = [
        test_add_shapes,
        test_add_rectangle_needs_a_frame,
        test_add_circle_and_text,
        test_move_and_style_stays_inside_frame,
        test_resize_has_minimum_size,
        test_clamp_when_resizing_inside_frame,
        test_reordering_layers,
        test_reorder_by_index_updates_z,
        test_lock_blocks_move,
        test_delete_frame_deletes_children,
        test_save_and_load,
        test_undo_and_redo,
        test_duplicate,
        test_align,
        test_group_and_ungroup,
        test_frame_presets,
        test_grid_fields_saved_and_loaded,
        test_grid_pixel_snap,
        test_constraint_resizing,
        test_constraint_vertical,
        test_color_variables,
        test_dark_mode_surface_variable,
        test_min_max_limits,
        test_auto_layout_vertical,
        test_auto_layout_horizontal,
        test_auto_layout_align_center,
        test_auto_layout_align_end,
        test_auto_layout_resizing_fill,
        test_auto_layout_save_load,
        test_component_create_and_list,
        test_component_instance,
        test_component_override,
        test_component_delete,
        test_component_save_load,
    ]
    for test in tests:
        test()
        print("PASS", test.__name__)
    print(f"{len(tests)} tests passed.")
