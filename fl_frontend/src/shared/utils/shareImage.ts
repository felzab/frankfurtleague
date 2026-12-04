import shareImage from "@/app/share-image.png";
import { SERVER_COPY } from "@/core/serverCopy";

/**
 * A static import, whose address hashes the file's own bytes, where the `opengraph-image` conventions hash a route's
 * source or take the alt from a `.txt` outside the catalogue.
 */
export const SHARE_IMAGE = {
  images: [{ url: shareImage.src, width: shareImage.width, height: shareImage.height, alt: SERVER_COPY.shareImage.alt }],
};
