"""Each upload decoded and encoded anew, so what its file holds beside the pixels, a home's GPS position among it, is never stored."""

from collections.abc import Callable
from http import HTTPStatus
from io import BytesIO
from typing import Final, NamedTuple

import anyio
import anyio.to_thread
from PIL import Image, ImageOps

from app.core.codes import Code
from app.core.exceptions import APIError

# The edge the browser sends: Pillow's own limit lets 537 MB through, past the container's memory.
UPLOAD_MAX_EDGE: Final = 1600
# A browser writes one scan and an ordinary progressive file about ten; each makes the decoder walk the picture again, so
# a 1 MB file of empty ones holds a processor for half a minute.
UPLOAD_MAX_SCANS: Final = 16
# The marker opening a scan, which no picture data holds.
_SCAN: Final = b"\xff\xda"

JPEG_QUALITY: Final = 80


class PictureEdges(NamedTuple):
    """The longest edge of each stored copy, in pixels."""

    image: int
    preview: int


SQUARE_EDGES: Final = PictureEdges(image=640, preview=192)
MATCH_EDGES: Final = PictureEdges(image=1600, preview=640)


class Picture(NamedTuple):
    """Both copies a picture is stored as: the one a viewer opens, and the small one a list loads."""

    image: bytes
    preview: bytes


def _unreadable() -> APIError:
    return APIError(HTTPStatus.UNPROCESSABLE_CONTENT, Code.PHOTO_UNREADABLE)


def _decoded(upload: bytes) -> Image.Image:
    """The upload's pixels, refused `photo_unreadable` by its scans, its format or its size before any pixel is decoded."""

    if upload.count(_SCAN) > UPLOAD_MAX_SCANS:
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


# How one copy is drawn inside an edge, each never larger than the upload came.
type _Draw = Callable[[Image.Image, int], Image.Image]


def _cut_to_fill(image: Image.Image, edge: int) -> Image.Image:
    side = min(edge, *image.size)

    return ImageOps.fit(image, (side, side))


def _whole_on_white(image: Image.Image, edge: int) -> Image.Image:
    side = min(edge, max(image.size))

    return ImageOps.pad(image, (side, side), color="white")


def _whole(image: Image.Image, edge: int) -> Image.Image:
    drawn = image.copy()
    drawn.thumbnail((edge, edge))

    return drawn


def _picture(upload: bytes, draw: _Draw, edges: PictureEdges) -> Picture:
    """Run on a worker thread, since a decode on the event loop would hold up every other request."""

    decoded = _decoded(upload)

    return Picture(image=_encoded(draw(decoded, edges.image)), preview=_encoded(draw(decoded, edges.preview)))


# Some 20 decodes at once would fill the container's memory.
_AT_ONCE: Final = anyio.CapacityLimiter(2)


async def photo_of(upload: bytes) -> Picture:
    """A person's photo, cut to fill its square."""

    return await anyio.to_thread.run_sync(_picture, upload, _cut_to_fill, SQUARE_EDGES, limiter=_AT_ONCE)


async def logo_of(upload: bytes) -> Picture:
    """A club's logo, whole on a white square."""

    return await anyio.to_thread.run_sync(_picture, upload, _whole_on_white, SQUARE_EDGES, limiter=_AT_ONCE)


async def match_picture_of(upload: bytes) -> Picture:
    """A match's picture, whole in its own shape."""

    return await anyio.to_thread.run_sync(_picture, upload, _whole, MATCH_EDGES, limiter=_AT_ONCE)
