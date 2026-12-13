import { COPY } from "@/core/copy/shared";

import type { Copy } from "@/core/copy";
import type { ChipProps } from "./Chip";

/*
 * The states several pages draw, one word in one hue wherever each stands: green a state reached, amber one waiting on
 * a person or a press while one can still follow it, and grey one out of play.
 */

/** A record in play, the default of a list's „Stand“ column and of its editor's head: a club, a squad row, a venue. */
export const ACTIVE_CHIP: ChipProps = { tone: "success", label: COPY.shared.state.active };

/** A record the league retired, out of play for every season to come: a club, a venue, a referee. */
export const RETIRED_CHIP: ChipProps = { tone: "neutral", label: COPY.shared.retired };

/** A person who confirmed their entry: a seat, a registration, a referee. */
export const CONFIRMED_CHIP: ChipProps = { tone: "success", label: COPY.shared.state.confirmed };

/** A person whose entry waits on their confirmation, asked or not yet: the same seats, registrations and referees. */
export const UNCONFIRMED_CHIP: ChipProps = { tone: "warn", label: COPY.shared.state.unconfirmed };

/** A confirmed referee the league cannot book: no licence seen, or the one seen has expired. */
export const WITHOUT_SCHEIN_CHIP: ChipProps = { tone: "warn", label: COPY.shared.state.withoutSchein };

/** A person who objected through their own link, the entry going with it: a seat, a referee. */
export const OBJECTED_CHIP: ChipProps = { tone: "danger", label: COPY.shared.state.objected };

/** A seat an erasure emptied, its person's data gone. */
export const ERASED_CHIP: ChipProps = { tone: "neutral", label: COPY.shared.state.erased };

/** What lapsed unanswered past its deadline, out of play, since nobody can act on it but the league. */
export const EXPIRED_CHIP: ChipProps = { tone: "neutral", label: COPY.shared.state.expired };

/** Something a club or a referee still owes on a match and can still give, in the catalogue's words for what is missing. */
export const owedChip = (missing: Copy): ChipProps => ({ tone: "warn", label: missing });

/** A date a club or a referee agreed to. */
export const AGREED_CHIP: ChipProps = { tone: "success", label: COPY.shared.state.agreed };

/** Settled, though the club never agreed. */
export const KEPT_CHIP: ChipProps = { tone: "success", label: COPY.shared.state.kept };

/** A final no, such as a declined date or application, red as every answer that ends what it was asked about. */
export const DECLINED_CHIP: ChipProps = { tone: "danger", label: COPY.shared.state.declined };

/** A squad row registered after the season's window closed, which holds for the season: a squad row, a line-up's player. */
export const NOMINEE_CHIP: ChipProps = { tone: "info", label: COPY.shared.state.nominee };

/**
 * A link whose mail never went out, waiting on a press, such as one held back while its mailbox holds too many
 * unanswered ones.
 */
export const NOT_SENT_CHIP: ChipProps = { tone: "warn", label: COPY.shared.state.linkNotSent };

/** A waiting state that nobody can follow any more, as a finished season's link: its own word, grey as out of play. */
export const outOfPlayChip = (waiting: ChipProps): ChipProps => ({ ...waiting, tone: "neutral" });

/** A club's registration link the season's press mailed, the other side of `NOT_SENT_CHIP` in the season's links. */
export const SENT_CHIP: ChipProps = { tone: "success", label: COPY.shared.state.linkSent };
