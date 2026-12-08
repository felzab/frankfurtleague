/** What a picker offers; naming these, an iPhone hands over a JPEG in place of its own HEIC. */
export const PICTURE_TYPES = ["image/jpeg", "image/png", "image/webp"];

const LONGEST_EDGE = 1600;
const QUALITY = 0.8;

export type ShrunkPicture = { canvas: HTMLCanvasElement; jpeg: Blob };

/**
 * The whole picture as a JPEG, shrunk in the browser since nginx and Next each take a body of 1 MB; it rejects for a
 * file the browser cannot read.
 */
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
  context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  const jpeg = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", QUALITY));
  if (jpeg === null) throw new Error("The browser wrote no JPEG.");
  return { canvas, jpeg };
}
