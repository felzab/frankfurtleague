/**
 * A client navigation keeps a slot's last page until its address matches another of the slot's routes, so this closes
 * the pop-up on every other address, Next's documented way (parallel routes, "Closing the modal").
 */
export default function NoPopupHere() {
  return null;
}
