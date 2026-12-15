"""Persistent, validated image handling for the single public site logo."""
from io import BytesIO
from pathlib import Path

from PIL import Image, ImageOps, UnidentifiedImageError

MAX_LOGO_BYTES = 5 * 1024 * 1024
MIN_LOGO_DIMENSION = 32
MAX_LOGO_DIMENSION = 4096
MAX_LOGO_PIXELS = 16_777_216
FORMATS = {
    ".jpg": ("JPEG", "image/jpeg"),
    ".jpeg": ("JPEG", "image/jpeg"),
    ".png": ("PNG", "image/png"),
    ".webp": ("WEBP", "image/webp"),
}


def process_logo_upload(upload):
    """Validate and normalize an uploaded logo; return image bytes, MIME type, PNG favicon."""
    if not upload.size or upload.size <= 0:
        raise ValueError("Choose a non-empty image file.")
    if upload.size > MAX_LOGO_BYTES:
        raise ValueError("The image must be 5 MB or smaller.")

    expected_format = FORMATS.get(Path(upload.name or "").suffix.lower())
    if not expected_format:
        raise ValueError("Choose a JPG, JPEG, PNG, or WEBP image.")

    source = upload.read(MAX_LOGO_BYTES + 1)
    if len(source) > MAX_LOGO_BYTES:
        raise ValueError("The image must be 5 MB or smaller.")

    image_format, content_type = expected_format
    try:
        with Image.open(BytesIO(source)) as probe:
            if probe.format != image_format:
                raise ValueError("The file extension does not match the image format.")
            width, height = probe.size
            if width < MIN_LOGO_DIMENSION or height < MIN_LOGO_DIMENSION:
                raise ValueError("The image must be at least 32 × 32 pixels.")
            if width > MAX_LOGO_DIMENSION or height > MAX_LOGO_DIMENSION or width * height > MAX_LOGO_PIXELS:
                raise ValueError("The image dimensions must be no larger than 4096 × 4096 pixels.")
            probe.verify()

        with Image.open(BytesIO(source)) as opened:
            has_alpha = "A" in opened.getbands() or "transparency" in opened.info
            image = ImageOps.exif_transpose(opened)
            image.load()
            if image_format == "JPEG":
                image = image.convert("RGB")
            else:
                image = image.convert("RGBA" if has_alpha else "RGB")

        normalized = None
        for max_dimension in (4096, 3072, 2048, 1536, 1024):
            candidate = image.copy()
            if max(candidate.size) > max_dimension:
                candidate.thumbnail((max_dimension, max_dimension), Image.Resampling.LANCZOS)
            output = BytesIO()
            options = {"optimize": True}
            if image_format == "JPEG":
                options.update(quality=88, progressive=True)
            elif image_format == "WEBP":
                options.update(quality=90, method=6)
            candidate.save(output, format=image_format, **options)
            if output.tell() <= MAX_LOGO_BYTES:
                normalized = output.getvalue()
                image = candidate
                break
        if normalized is None:
            raise ValueError("This image could not be reduced to 5 MB. Try a smaller image.")

        favicon = ImageOps.fit(image.convert("RGBA"), (64, 64), method=Image.Resampling.LANCZOS)
        favicon_output = BytesIO()
        favicon.save(favicon_output, format="PNG", optimize=True)
        return normalized, content_type, favicon_output.getvalue()
    except ValueError:
        raise
    except (UnidentifiedImageError, OSError, Image.DecompressionBombError) as exc:
        raise ValueError("Upload a valid JPG, JPEG, PNG, or WEBP image.") from exc


def branding_urls(branding):
    if not branding:
        return {"brand_logo_url": "", "brand_favicon_url": ""}
    version = branding.updated_at.strftime("%Y%m%d%H%M%S%f")
    return {
        "brand_logo_url": f"/branding/logo/?v={version}",
        "brand_favicon_url": f"/branding/favicon/?v={version}",
    }
