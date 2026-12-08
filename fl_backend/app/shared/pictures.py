"""Each upload decoded and encoded anew, so what its file holds beside the pixels, a home's GPS position among it, is never stored."""

from http import HTTPStatus
from io import BytesIO
from typing import Final, NamedTuple

import anyio.to_thread
from PIL import Image, ImageOps

from app.core.codes import Code
from app.core.exceptions import APIError

# What nginx and Next let through by default, so a larger body came from no browser.
UPLOAD_MAX_BYTES: Final = 1024 * 1024
# Twice the edge the browser sends, 31 MB once decoded: Pillow's own limit lets 537 MB through, past the container's memory.
UPLOAD_MAX_EDGE: Final = 3200

SMALL_EDGE: Final = 256
MATCH_EDGE: Final = 1600
PREVIEW_EDGE: Final = 640

JPEG_QUALITY: Final = 80


class MatchPicture(NamedTuple):
    image: bytes
    preview: bytes


def _unreadable() -> APIError:
    return APIError(HTTPStatus.UNPROCESSABLE_CONTENT, Code.PHOTO_UNREADABLE)


def _decoded(upload: bytes) -> Image.Image:
    """The upload's pixels, refused `photo_unreadable` by its length, its format or its size before any pixel is decoded."""

    if len(upload) > UPLOAD_MAX_BYTES:
        raise _unreadable()

    try:
        # Reads the header alone, whatever content type the request claimed.
        image = Image.open(BytesIO(upload), formats=["JPEG"])
        if max(image.size) > UPLOAD_MAX_EDGE:
            raise _unreadable()
        return image.convert("RGB")
    # A file cut short raises as its pixels load, and a size past Pillow's own limit as it opens.
    except (OSError, Image.DecompressionBombError) as failure:
        raise _unreadable() from failure


def _encoded(image: Image.Image) -> bytes:
    out = BytesIO()
    # Pillow writes EXIF, XMP and a colour profile only where passed, and carries a comment over unless told otherwise.
    image.save(out, "JPEG", quality=JPEG_QUALITY, comment=None)

    return out.getvalue()


def _within(image: Image.Image, edge: int) -> bytes:
    fitted = image.copy()
    fitted.thumbnail((edge, edge))

    return _encoded(fitted)


def _photo(upload: bytes) -> bytes:
    return _encoded(ImageOps.fit(_decoded(upload), (SMALL_EDGE, SMALL_EDGE)))


def _logo(upload: bytes) -> bytes:
    return _encoded(ImageOps.pad(_decoded(upload), (SMALL_EDGE, SMALL_EDGE), color="white"))


def _match_picture(upload: bytes) -> MatchPicture:
    image = _decoded(upload)

    return MatchPicture(image=_within(image, MATCH_EDGE), preview=_within(image, PREVIEW_EDGE))


# Each on a worker thread, since a decode on the event loop would hold up every other request.


async def photo_of(upload: bytes) -> bytes:
    """A person's photo, cut to fill its square."""

    return await anyio.to_thread.run_sync(_photo, upload)


async def logo_of(upload: bytes) -> bytes:
    """A club's logo, whole on a white square."""

    return await anyio.to_thread.run_sync(_logo, upload)


async def match_picture_of(upload: bytes) -> MatchPicture:
    """A match's picture and its small copy, each whole."""

    return await anyio.to_thread.run_sync(_match_picture, upload)
