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
    ]
    for test in tests:
        test()
        print("PASS", test.__name__)
    print(f"{len(tests)} tests passed.")
