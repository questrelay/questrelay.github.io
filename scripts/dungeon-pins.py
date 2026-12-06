"""Build the dungeon contact texture atlas (uncompressed RGBA TGA, eight square tiles)."""

from math import asin, cos, pi, sin
from pathlib import Path

from PIL import Image, ImageDraw


OUTPUT = Path(__file__).resolve().parents[1] / "addon/QuestRelay_Guide/Media/DungeonPins.tga"
TILE = 32
SCALE = 12
INK = "#342b28"
ROLES = (
    ("start", "#ffbf4b", "#fff1b4"),
    ("finish", "#5ce0c3", "#ccfff3"),
    ("both", "#f7d379", "#fff4c6"),
    ("entrance", "#80bdff", "#def3ff"),
    ("source", "#c5a0ff", "#f3e6ff"),
)


def scaled(points):
    return [(round(x * SCALE), round(y * SCALE)) for x, y in points]


def outline(draw, radius, tip, fill):
    """Arc and two tangent lines meet at the map coordinate, in a 24×28 view."""
    center_y = 11.25
    angle = asin(radius / (tip - center_y))
    arc = [
        (12 + radius * cos(a), center_y + radius * sin(a))
        for a in (pi - angle + (pi + 2 * angle) * i / 96 for i in range(97))
    ]
    draw.polygon(scaled([*arc, (12, tip)]), fill=fill)


def marker(role, accent, highlight):
    tile = Image.new("RGBA", (24 * SCALE, 28 * SCALE))
    draw = ImageDraw.Draw(tile)
    outline(draw, 10.9, 28.2, INK)
    outline(draw, 9.95, 26.65, accent)
    outline(draw, 8.5, 23.6, INK)
    outline(draw, 7.85, 22.1, (0, 0, 0, 0))

    # Give both the rim and the glyph a dark edge so the parchment can show
    # through the marker, even on pale roads or high-contrast terrain.
    arc = [(12 + 9.55 * cos(a), 11.25 + 9.55 * sin(a))
           for a in (pi + i * pi / 40 for i in range(28))]
    draw.line(scaled(arc), fill=highlight, width=round(0.65 * SCALE))

    def stroke(points, width, scale=1, dx=0):
        points = scaled([(12 + dx + (x - 12) * scale, 11.25 + (y - 11.25) * scale)
                         for x, y in points])
        for color, size in ((INK, width * scale + 1.45), (highlight, width * scale)):
            pixels = round(size * SCALE)
            r = pixels / 2
            draw.line(points, fill=color, width=pixels, joint="curve")
            for x, y in (points[0], points[-1]):
                draw.ellipse((x - r, y - r, x + r, y + r), fill=color)

    def exclamation(scale=1, dx=0):
        stroke([(12, 5.8), (12, 12.5)], 2.3, scale, dx)
        stroke([(12, 16.1)], 2.35, scale, dx)

    def question(scale=1, dx=0):
        stroke([(8.8, 8.2), (9.5, 6.5), (11.05, 5.7), (12.9, 5.7), (14.65, 6.5),
                (15.15, 8.1), (14.8, 9.65), (13.55, 10.8), (12, 11.85),
                (11.85, 12.8)], 2.1, scale, dx)
        stroke([(11.85, 16.1)], 2.3, scale, dx)

    if role == "start":
        exclamation()
    elif role == "finish":
        question()
    elif role == "both":
        exclamation(0.91, -4.35)
        question(0.91, 2.05)
    elif role == "entrance":
        stroke([(7.8, 15.9), (7.8, 9.9), (8.35, 8), (9.9, 6.4), (12, 5.6),
                (14.1, 6.4), (15.65, 8), (16.2, 9.9), (16.2, 15.9)], 2.15)
    elif role == "source":
        stroke([(6.75, 9.4), (9.15, 6.55), (14.85, 6.55), (17.25, 9.4),
                (12, 16.25), (6.75, 9.4)], 1.85)
        draw.line(scaled([(7.4, 9.65), (16.6, 9.65)]), fill=highlight, width=SCALE)

    return tile.resize((TILE, TILE), Image.Resampling.LANCZOS)


if __name__ == "__main__":
    atlas = Image.new("RGBA", (8 * TILE, TILE))
    for column, role in enumerate(ROLES):
        atlas.paste(marker(*role), (column * TILE, 0))
    atlas.save(OUTPUT, format="TGA", orientation=1)
