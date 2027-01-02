import math
import sys
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

FONT = "/usr/share/fonts/opentype/urw-base35/Z003-MediumItalic.otf"
BLUE = (47, 163, 221, 255)
WHITE = (255, 255, 255, 255)
SCALE = 4
OUT = Path(sys.argv[1] if len(sys.argv) > 1 else Path(__file__).parent / "../../frontend/public")


def bezier(points, t):
    u = 1 - t
    return tuple(
        u**3 * points[0][i] + 3 * u * u * t * points[1][i] + 3 * u * t * t * points[2][i] + t**3 * points[3][i]
        for i in (0, 1)
    )


def wave(draw, segments, widest):
    steps = 900
    for index, segment in enumerate(segments):
        for step in range(steps):
            x, y = bezier(segment, step / steps)
            progress = (index + step / steps) / len(segments)
            radius = (1.5 + widest * math.sin(math.pi * min(1, progress * 0.94 + 0.02)) ** 1.3) * SCALE
            draw.ellipse((x * SCALE - radius, y * SCALE - radius, x * SCALE + radius, y * SCALE + radius), fill=BLUE)


def wordmark():
    image = Image.new("RGBA", (1500 * SCALE, 620 * SCALE), (0, 0, 0, 0))
    draw = ImageDraw.Draw(image)
    font = ImageFont.truetype(FONT, 430 * SCALE)
    draw.text((110 * SCALE, 400 * SCALE), "Plaudi", font=font, fill=BLUE, anchor="ls", stroke_width=3 * SCALE, stroke_fill=BLUE)
    wave(draw, [((100, 515), (330, 440), (520, 455), (720, 500)), ((720, 500), (930, 548), (1130, 545), (1330, 440))], 13)
    image = image.crop(image.getbbox())
    return image.resize((round(image.width * 320 / image.height), 320), Image.LANCZOS)


def mark(size):
    side = 1024
    image = Image.new("RGBA", (side, side), (0, 0, 0, 0))
    draw = ImageDraw.Draw(image)
    draw.rounded_rectangle((0, 0, side - 1, side - 1), radius=230, fill=BLUE)
    letter = Image.new("RGBA", (side * 2, side * 2), (0, 0, 0, 0))
    ImageDraw.Draw(letter).text(
        (side, side), "P", font=ImageFont.truetype(FONT, 900), fill=WHITE, anchor="mm", stroke_width=14, stroke_fill=WHITE
    )
    letter = letter.crop(letter.getbbox())
    image.alpha_composite(letter, ((side - letter.width) // 2, (side - letter.height) // 2))
    return image.resize((size, size), Image.LANCZOS)


wordmark().save(OUT / "logo.png", optimize=True)
mark(64).save(OUT / "favicon.png", optimize=True)
mark(180).save(OUT / "apple-touch-icon.png", optimize=True)
print(f"logo.png, favicon.png und apple-touch-icon.png nach {OUT} geschrieben")
