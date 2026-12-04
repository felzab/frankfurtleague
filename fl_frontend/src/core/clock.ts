/** The frontend's one read of the current time; every other module asks here rather than calling `Date`. */
export const now = (): Date => new Date();

/**
 * The current time as a log line records it, off the performance timer, since a crash is logged inside a prerender where
 * Next refuses `new Date()`; a step the system clock takes after the process starts is not in it.
 */
export const loggedAt = (): Date => new Date(performance.timeOrigin + performance.now());
