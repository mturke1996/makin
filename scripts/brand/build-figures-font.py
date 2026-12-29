"""
Builds «Makin Figures», the face of every amount in the app and in the PDFs.

Source: Montserrat (SIL Open Font License 1.1, no reserved font name), the sans closest to the lettering in the MAKIN logo.
What changes:
  - only the characters a figure needs are kept (digits, signs, separators; plus capitals for document references in PDFs);
  - the even-width digits become the default ones, so columns line up without any font feature (the PDF engine has none);
  - it is set 6% smaller, so its figures stand as tall as Cairo's beside Arabic text;
  - its line metrics are Cairo's, so swapping one for the other moves nothing on the page.

Run: python3 -m pip install fonttools brotli
     python3 scripts/brand/build-figures-font.py <montserrat-latin-wght-normal.woff2>
     (the file is in the npm package @fontsource-variable/montserrat, version 6.0.1)
"""
import sys
from pathlib import Path

from fontTools import subset
from fontTools.ttLib import TTFont
from fontTools.varLib.instancer import instantiateVariableFont

ROOT = Path(__file__).resolve().parents[2]
SOURCE = Path(sys.argv[1])
SCALE = 0.94
CAIRO_ASCENT, CAIRO_DESCENT = 1.303, -0.571
FIGURES = "0123456789+-−–.,%/:×=()"
CAPITALS = " ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz#&|·•_'"


def tabular(font):
    """Digit glyph -> its even-width twin, read from the font's own `tnum` feature."""
    gsub = font["GSUB"].table
    swap = {}
    for record in gsub.FeatureList.FeatureRecord:
        if record.FeatureTag != "tnum":
            continue
        for index in record.Feature.LookupListIndex:
            for table in gsub.LookupList.Lookup[index].SubTable:
                swap.update(getattr(getattr(table, "ExtSubTable", table), "mapping", {}))
    return swap


def build(chars, weights, out, flavor=None):
    font = TTFont(SOURCE)
    swap = tabular(font)
    assert len({font["hmtx"][swap[font.getBestCmap()[ord(d)]]][0] for d in "0123456789"}) == 1, "digits are not even-width"
    for table in font["cmap"].tables:
        for digit in "0123456789":
            if ord(digit) in table.cmap:
                table.cmap[ord(digit)] = swap.get(table.cmap[ord(digit)], table.cmap[ord(digit)])

    options = subset.Options()
    options.layout_features = ["kern"]
    options.name_IDs = ["*"]
    options.notdef_outline = True
    worker = subset.Subsetter(options)
    worker.populate(unicodes=[ord(c) for c in chars])
    worker.subset(font)

    if isinstance(weights, int):
        font = instantiateVariableFont(font, {"wght": weights})
        font["OS/2"].usWeightClass = weights
        font["head"].macStyle = 1 if weights >= 700 else 0
    else:
        font = instantiateVariableFont(font, {"wght": weights})

    upm = round(font["head"].unitsPerEm / SCALE)
    font["head"].unitsPerEm = upm
    ascent, descent = round(CAIRO_ASCENT * upm), round(CAIRO_DESCENT * upm)
    font["hhea"].ascent, font["hhea"].descent, font["hhea"].lineGap = ascent, descent, 0
    os2 = font["OS/2"]
    os2.sTypoAscender, os2.sTypoDescender, os2.sTypoLineGap = ascent, descent, 0
    os2.usWinAscent, os2.usWinDescent = ascent, -descent
    style = {400: "Regular", 700: "Bold"}.get(weights, "Regular") if isinstance(weights, int) else "Regular"
    for name_id, value in {1: "Makin Figures", 2: style, 4: f"Makin Figures {style}", 6: f"MakinFigures-{style}", 16: None, 17: None, 25: None}.items():
        font["name"].removeNames(nameID=name_id)
        if value:
            font["name"].setName(value, name_id, 3, 1, 0x409)
    font.flavor = flavor
    out.parent.mkdir(parents=True, exist_ok=True)
    font.save(out)
    print(out.relative_to(ROOT), out.stat().st_size, "bytes")


build(FIGURES, (400, 800), ROOT / "src/assets/fonts/makin-figures.woff2", "woff2")
build(FIGURES + CAPITALS, 500, ROOT / "public/fonts/MakinFigures-Regular.ttf")
build(FIGURES + CAPITALS, 700, ROOT / "public/fonts/MakinFigures-Bold.ttf")
