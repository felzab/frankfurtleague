import { createContext } from "react";

/**
 * Whether the form around a field is closed read-only, so a closed editor makes each of its fields read-only without a
 * page passing a lock to each.
 */
export const FormClosed = createContext(false);
