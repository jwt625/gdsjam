"""Write `klayout_saved.lyp` with KLayout's own layer-properties writer (fixture for tests/layers).

Run with any Python environment that has the `klayout` package (tested with klayout 0.30.5):
    python tests/layers/lyp-fixtures/generate_klayout_lyp.py
The output covers: names, fill/frame colors, built-in and custom dither patterns, hidden and
invalid layers, transparency, frame width, a wildcard source, a nested group and a second
cell-view qualifier.
"""

from pathlib import Path

import klayout.db as db
import klayout.lay as lay

OUT = Path(__file__).with_name("klayout_saved.lyp")


def props(source: str, name: str | None = None, fill: int | None = None, frame: int | None = None,
          dither: int | None = None, visible: bool = True, valid: bool = True,
          transparent: bool = False, width: int | None = None) -> lay.LayerPropertiesNode:
    node = lay.LayerPropertiesNode()
    node.source = source
    if name is not None:
        node.name = name
    if fill is not None:
        node.fill_color = fill
    if frame is not None:
        node.frame_color = frame
    if dither is not None:
        node.dither_pattern = dither
    node.visible = visible
    node.valid = valid
    node.transparent = transparent
    if width is not None:
        node.width = width
    return node


def main() -> None:
    layout = db.Layout()
    top = layout.create_cell("TOP")
    for layer, datatype in [(1, 0), (2, 0), (3, 6), (41, 0), (45, 0), (49, 0), (64, 0), (68, 0)]:
        li = layout.layer(layer, datatype)
        top.shapes(li).insert(db.Box(0, 0, 1000 * layer, 1000))

    view = lay.LayoutView()
    cv = view.create_layout(True)
    view.cellview(cv).layout().assign(layout)
    view.clear_layers()

    # custom stipples: a 4x4 checkerboard and a 2x8 bar; add_stipple returns the pattern index
    checker = view.add_stipple("checker 4", [0b0101, 0b1010, 0b0101, 0b1010], 4)
    bars = view.add_stipple("bars", [0b11, 0b00, 0b00, 0b11, 0b00, 0b00, 0b00, 0b00], 2)

    def append(node: lay.LayerPropertiesNode) -> lay.LayerPropertiesNode:
        return view.insert_layer(view.end_layers(), node)

    append(props("1/0@1", "WG", 0xFF8000, 0xFF8000, 5))
    append(props("2/0@1", "Slab 150", 0x80FF80, 0x008000, 9, transparent=True, width=2))
    append(props("3/6@1", "Deep etch", 0x404080, None, checker))
    metals = append(props("*/*@*", "Metals"))
    metals.add_child(props("41/0@1", "M1", 0x967846, 0x967846, 1))
    metals.add_child(props("45/0@1", "M2", 0xF3AD77, 0xF3AD77, bars))
    top_metal = metals.add_child(props("*/*@*", "Top metal"))
    top_metal.add_child(props("49/0@1", "M3", 0xB58734, 0xB58734, 0))
    append(props("64/0@1", "Die outline", 0x81804F, 0x81804F, 1, visible=False))
    append(props("68/0@1", "Device recognition", 0x808080, None, 1, valid=False))
    append(props("*/7@1", "Datatype 7 wildcard", 0x00FFFF))
    append(props("99/0@2", "Second layout layer", 0xFF00FF))

    view.save_layer_props(str(OUT))
    print(f"wrote {OUT.name}")


if __name__ == "__main__":
    main()
