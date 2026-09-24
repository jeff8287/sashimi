"""Render storefront art with each title inside its physical signboard."""

from pathlib import Path

from PIL import Image, ImageDraw, ImageFont


ROOT = Path(__file__).resolve().parents[1]
SOURCE_DIR = ROOT / "scripts" / "stall-art"
OUTPUT_DIR = ROOT / "web" / "assets" / "stalls"
VERSION = "20260730-v4"

SD_GOTHIC = "/System/Library/Fonts/AppleSDGothicNeo.ttc"
APPLE_GOTHIC = "/System/Library/Fonts/Supplemental/AppleGothic.ttf"
APPLE_MYUNGJO = "/System/Library/Fonts/Supplemental/AppleMyungjo.ttf"

# (source, title, true inner sign rectangle, font, font index, preferred size,
#  ink colour, outline width). Coordinates use the 1254 px source artwork.
STORES = {
    "chamjoeun": ("exec-19fbe5ec-5d25-459f-8fb9-d851518d8d9e.png", "참조은수산", (208, 182, 1046, 398), APPLE_MYUNGJO, 0, 126, "#6a1618", 2),
    "cityfisher": ("exec-889c7991-a11e-4a9e-ae1e-b8784b8da648.png", "도시어부", (144, 112, 1111, 365), SD_GOTHIC, 6, 129, "#063e27", 1),
    "mideum": ("exec-5fb82a8f-2eab-4ae9-88e4-97e8c23f5fa7.png", "믿음수산", (142, 213, 1111, 441), APPLE_GOTHIC, 0, 127, "#132d66", 2),
    "yeosu": ("exec-91a77ce9-2d76-454a-b776-197a98da566e.png", "여수상회", (154, 214, 1100, 431), APPLE_MYUNGJO, 0, 122, "#07505e", 1),
    "seongjeon": ("exec-2ef1ecf2-4f4c-4896-8a68-f0061f584a8e.png", "성전물산", (136, 164, 1117, 415), SD_GOTHIC, 4, 126, "#5c205a", 2),
    "samyang": ("exec-7bbb9312-263e-4328-b5f9-23aa16e19883.png", "OK삼양물산", (141, 202, 1114, 416), SD_GOTHIC, 2, 108, "#6d3e0c", 2),
    "yunho": ("exec-6833d8e9-c949-487d-8799-8c97eab466f1.png", "윤호수산", (142, 185, 1112, 406), APPLE_GOTHIC, 0, 128, "#8e251a", 2),
    # The retired 도시어부/여수상회 storefronts are reused for newer merchants.
    "seoul": ("exec-889c7991-a11e-4a9e-ae1e-b8784b8da648.png", "서울수산", (144, 112, 1111, 365), SD_GOTHIC, 6, 129, "#063e27", 1),
    "julpo": ("exec-91a77ce9-2d76-454a-b776-197a98da566e.png", "줄포상회", (154, 214, 1100, 431), APPLE_MYUNGJO, 0, 122, "#07505e", 1),
}


def fitted_font(font_path, index, text, preferred_size, box, outline):
    """Fit the complete title inside its real signboard with fixed margins."""
    max_width = (box[2] - box[0]) * 0.78
    max_height = (box[3] - box[1]) * 0.56
    for size in range(preferred_size, 39, -1):
        font = ImageFont.truetype(font_path, size, index=index)
        left, top, right, bottom = font.getbbox(text, stroke_width=outline)
        if right - left <= max_width and bottom - top <= max_height:
            return font
    raise ValueError(f"sign is too small for {text}")


def render(store_id, spec):
    source_name, title, box, font_path, index, preferred_size, ink, outline = spec
    image = Image.open(SOURCE_DIR / source_name).convert("RGBA")
    font = fitted_font(font_path, index, title, preferred_size, box, outline)
    center = ((box[0] + box[2]) / 2, (box[1] + box[3]) / 2)

    # The title is clipped to the sign rectangle. It can never float over the
    # roof or awning if a font metric changes in a later regeneration.
    lettering = Image.new("RGBA", image.size)
    draw = ImageDraw.Draw(lettering)
    draw.text((center[0] + 2, center[1] + 3), title, font=font, anchor="mm",
              fill=(255, 244, 217, 140), stroke_width=outline + 1,
              stroke_fill=(255, 244, 217, 120))
    draw.text(center, title, font=font, anchor="mm", fill=ink,
              stroke_width=outline, stroke_fill=ink)
    clipping = Image.new("L", image.size)
    ImageDraw.Draw(clipping).rectangle(box, fill=255)
    alpha = lettering.getchannel("A")
    alpha = Image.composite(alpha, Image.new("L", image.size), clipping)
    lettering.putalpha(alpha)
    result = Image.alpha_composite(image, lettering).resize((840, 840), Image.Resampling.LANCZOS)
    result.save(OUTPUT_DIR / f"band-{store_id}-sign-{VERSION}.png", optimize=True)


def main():
    OUTPUT_DIR.mkdir(parents=True, exist_ok=True)
    for store_id, spec in STORES.items():
        render(store_id, spec)
    print(f"Rendered {len(STORES)} fixed storefront signs ({VERSION}).")


if __name__ == "__main__":
    main()
