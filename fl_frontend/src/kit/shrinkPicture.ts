/** What a picker offers; naming these, an iPhone hands over a JPEG in place of its own HEIC. */
export const PICTURE_TYPES = ["image/jpeg", "image/png", "image/webp"];

const LONGEST_EDGE = 1600;
const QUALITY = 0.8;
/** For a picture so detailed that its first JPEG is over `LARGEST_BYTES`. */
const LOWER_QUALITY = 0.6;
/** Under the 1,048,576 bytes nginx and Next each take, the form around the picture counting into them. */
const LARGEST_BYTES = 1_028_000;

export type ShrunkPicture = { canvas: HTMLCanvasElement; jpeg: Blob };

async function jpegOf(canvas: HTMLCanvasElement, quality: number): Promise<Blob> {
  const jpeg = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", quality));
  if (jpeg === null) throw new Error("The browser wrote no JPEG.");
  return jpeg;
}

/** The whole picture as a JPEG small enough to upload; it rejects for a file the browser cannot read. */
export async function shrinkPicture(file: File): Promise<ShrunkPicture> {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, LONGEST_EDGE / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(bitmap.width * scale));
  canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  const context = canvas.getContext("2d");
  if (context === null) throw new Error("The browser gave no canvas to draw on.");
  // A JPEG has no transparency, and a crest's clear ground would turn black.
  context.fillStyle = "#fff";
  context.fillRect(0, 0, canvas.width, canvas.height);
  // The default, `low`, skips pixels, which leaves false patterns on a goal net or a striped shirt.
  context.imageSmoothingQuality = "medium";
  context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  const jpeg = await jpegOf(canvas, QUALITY);
  return { canvas, jpeg: jpeg.size > LARGEST_BYTES ? await jpegOf(canvas, LOWER_QUALITY) : jpeg };
}
