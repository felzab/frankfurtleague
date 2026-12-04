/**
 * The catch-all beside this route matches every address but `/`, so without this route a client navigation back to the
 * landing would keep the pop-up showing (parallel routes, "Closing the modal").
 */
export default function NoPopupOnLanding() {
  return null;
}
