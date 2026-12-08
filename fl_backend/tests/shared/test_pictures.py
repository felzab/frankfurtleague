from io import BytesIO

from PIL import ExifTags, Image

from app.shared.pictures import match_picture_of

LATITUDE = (50.0, 6.0, 37.0)


def held_by(jpeg: bytes) -> tuple[object, object]:
    """The position and the comment a file carries beside its pixels."""

    image = Image.open(BytesIO(jpeg))

    return image.getexif().get_ifd(ExifTags.IFD.GPSInfo).get(ExifTags.GPS.GPSLatitude), image.info.get("comment")


async def test_no_position_and_no_comment_of_an_upload_is_stored():
    """A phone writes where a photo was taken into its file, so a picture stored as sent would publish a pupil's home."""

    exif = Image.Exif()
    exif[ExifTags.IFD.GPSInfo] = {ExifTags.GPS.GPSLatitudeRef: "N", ExifTags.GPS.GPSLatitude: LATITUDE}
    upload = BytesIO()
    Image.new("RGB", (40, 30)).save(upload, "JPEG", exif=exif, comment="zu Hause")
    # The premise: an upload carrying neither would pass whatever the encoding keeps.
    assert held_by(upload.getvalue()) == (LATITUDE, b"zu Hause")

    stored = await match_picture_of(upload.getvalue())

    assert [held_by(stored.image), held_by(stored.preview)] == [(None, None), (None, None)]
