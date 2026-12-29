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


def test_add_rectangle_needs_a_frame():
    """The brain refuses a rectangle when there is no frame."""
    brain = Brain()
    try:
        brain.add_shape({"type": "rect", "parent": 99})
    except ValueError as error:
        assert "frame" in str(error).lower()
    else:
        raise AssertionError("Expected ValueError for a missing frame.")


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
    brain.update_shape(rect["id"], {"color": "#FF5722", "radius": 16})

    saved = {"version": 1, "shapes": brain.list_shapes()}
    restored = Brain()
    restored.load_shapes(saved)

    assert restored.list_shapes() == brain.list_shapes()
    new_rect = restored.add_shape({"type": "rect", "parent": frame["id"]})
    assert new_rect["id"] == 3  # Ids continue after the loaded ones.


if __name__ == "__main__":
    tests = [
        test_add_shapes,
        test_add_rectangle_needs_a_frame,
        test_move_and_style_stays_inside_frame,
        test_reordering_layers,
        test_delete_frame_deletes_children,
        test_save_and_load,
    ]
    for test in tests:
        test()
        print("PASS", test.__name__)
    print(f"{len(tests)} tests passed.")
