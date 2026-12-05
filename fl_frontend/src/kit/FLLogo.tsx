/** The sprite's `id`, here rather than beside the drawing so that a bundle drawing a logo carries no copy of its paths. */
export const MARK_ID = "fl-mark";

/**
 * The `viewBox` is the drawing's own tall bounds, so a square utility such as `size-8` centres the mark in a box of
 * dead width: a caller sizes it by height instead.
 */
export function FLLogo({ className }: { className: string }) {
  return (
    // `fill-current`, so that the ground decides the green the mark takes through the `<use>`, where a baked fill would
    // be invisible on one of the two.
    <svg
      viewBox="184.4 46 143.2 420"
      xmlns="http://www.w3.org/2000/svg"
      className={`fill-current ${className}`}
      role="presentation">
      <use href={`#${MARK_ID}`} />
    </svg>
  );
}
