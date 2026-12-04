"use client";

import { useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";

import { ADMIN_COPY } from "@/core/copy/admin";
import { COPY } from "@/core/copy/shared";
import { dayOf, formatDate, formatNumber } from "@/core/format";
import { ROUTES } from "@/core/routes";
import { acceptBewerbung } from "@/features/bewerbungen/acceptBewerbung";
import { AcceptFields } from "@/features/bewerbungen/AcceptFields";
import { STANDING_CHIP, standingChipOf } from "@/features/bewerbungen/standing";
import { trikotFarbeLabel } from "@/features/teams/constants";
import { ConfirmDialog } from "@/kit/ConfirmDialog";
import { EmptyBox } from "@/kit/EmptyState";
import { FocusOnArrival } from "@/kit/FocusOnLeave";
import { RailCardBody } from "@/kit/StatusCard";
import { CheckStep, StepCard } from "@/kit/StepCard";
import { answering } from "@/kit/useFormAction";

import { cardOf, gruppenFor, openRows, outcomeOf, takenFor } from "./run";

import type { BoxRules } from "@/core/boxRules";
import type { FLBewerbungGruppeOffer, FLBewerbungListRow, FLTrikotFarbe } from "@/core/generated/client/types";
import type { Fact } from "@/kit/Facts";
import type { TableRow } from "@/kit/Table";
import type { Draft, Outcome, Run } from "./run";

const WORDS = ADMIN_COPY.bewerbung;
const TITLE = COPY.page.adminBewerbungenBulk;
/** The address's name of the card a row or Back returns to. */
const CARD = "card";

const figure = (label: Fact["label"], value: number): Fact => ({ label, value: { record: formatNumber(value) }, figures: true });

/** The facts a card's group and colour are judged on. */
const factsOf = (row: FLBewerbungListRow): readonly Fact[] => [
  { label: COPY.shared.facts.received, value: { record: formatDate(dayOf(row.submitted_at)) } },
  figure(COPY.team.stufengroesse, row.stufengroesse),
  figure(COPY.team.expectedKader, row.expected_kader),
  { label: COPY.team.wunschfarbe, value: trikotFarbeLabel(row.wunschfarbe) },
  { label: COPY.team.wunschgegner, value: row.wunschgegner === null ? COPY.shared.noValue : { record: row.wunschgegner } },
];

/** One application's write as the acceptance's form would post it. */
function formOf(row: FLBewerbungListRow, draft: Draft): FormData {
  const form = new FormData();
  form.set("id", row.id);
  form.set("version", String(row.version));
  form.set("gruppe", draft.gruppe);
  form.set("trikot_farbe", draft.trikot_farbe);
  // A known club's code is its record's own, posted by no name, as the dialog's closed box posts none.
  if (row.shorthand === null) form.set("shorthand", draft.shorthand);
  return form;
}

/**
 * A row of the check page, its state in its „Stand“ column whatever the run did: entered, „Angenommen“; turned away for
 * its Kürzel, that chip; else the application's own chip as the list draws it, with why it was turned away where it was
 * and its way back to its card. An entered row opens nothing, so on a phone every row's line says the colour and the
 * Kürzel its columns would, and the group where the box leaves its column out too, a colour left open left out as the
 * squad's line leaves an empty fact.
 */
function checkRow(row: FLBewerbungListRow, run: Run, outcome: Outcome | undefined, open: (id: string) => void): TableRow {
  const draft = run.drafts[row.id];
  const colour = draft === undefined || draft.trikot_farbe === "" ? null : trikotFarbeLabel(draft.trikot_farbe as FLTrikotFarbe);
  const shorthand = { record: row.shorthand ?? draft?.shorthand.toUpperCase() ?? "" };
  const cells = {
    gruppe: draft === undefined ? COPY.shared.noValue : COPY.shared.season.gruppe(draft.gruppe),
    farbe: colour ?? COPY.shared.notProvided,
    shorthand,
  };
  const base = { id: row.id, name: { record: row.name }, cells };
  if (outcome?.kind === "accepted") return { ...base, chip: STANDING_CHIP.accepted };
  const refused = outcome?.kind === "refused" ? outcome : null;
  const line = refused?.taken === true ? undefined : (refused?.line ?? Object.values(refused?.fieldErrors ?? {})[0]);
  return {
    ...base,
    onOpen: () => open(row.id),
    chip: refused?.taken === true ? { tone: "danger", label: WORDS.shorthandTaken } : standingChipOf(row),
    ...(line === undefined ? {} : { refusal: line }),
  };
}

/**
 * The Sammel-Zusage: one card per complete, undecided application, each with its group, its colour and a new school's
 * code, or left out of the run; then a table of what the run will write, a row leading back to its card; one confirm;
 * and one write per application, each answering on its own row, what is entered staying entered. Where the run stands
 * moves through the address by the History API, so Back walks the cards without a read, a skipped one included, which
 * „Weiter“ brings back into the run; what a card chose is held here, and the run's applications are the ones it opened
 * on, a write's fresh render changing neither.
 */
export function BulkAccept({
  saison,
  rows: served,
  gruppen,
  taken,
  rules,
}: {
  saison: string;
  rows: readonly FLBewerbungListRow[];
  gruppen: readonly FLBewerbungGruppeOffer[];
  /** The colours another team holds. */
  taken: readonly string[];
  /** What the browser's pass holds each card's boxes to: the acceptance's lane's rules (`boxRulesOf`). */
  rules: BoxRules;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const named = useSearchParams().get(CARD);
  const [rows] = useState(served);
  const [run, setRun] = useState<Run>({ drafts: {}, skipped: new Set(), outcomes: {} });

  const addressOf = (card: string | null) => (card === null ? pathname : `${pathname}?${CARD}=${card}`);
  // A step opens at its top: the browser restores the scroll on Back alone, a push keeping the card it left's.
  const go = (card: string | null) => {
    window.history.pushState(null, "", addressOf(card));
    window.scrollTo(0, 0);
  };

  if (rows.length === 0)
    return (
      <EmptyBox
        kind="none"
        plural={COPY.page.adminBewerbungen}
        glyph="bewerbungen"
      />
    );

  const open = openRows(rows, run);
  const accepted = rows.filter((row) => run.outcomes[row.id]?.kind === "accepted").length;
  if (open.length === 0 && accepted > 0)
    return (
      <FocusOnArrival>
        <RailCardBody
          card={{
            tone: "success",
            title: WORDS.acceptedCount(accepted),
            next: { label: COPY.shared.end.toTeams, href: ROUTES.adminTeams.path(saison) },
          }}
          scope="area"
        />
      </FocusOnArrival>
    );

  const card = cardOf(rows, run, named);
  if (card !== null) {
    const outcome = run.outcomes[card.id];
    // Named before the step: the run opens on the bare address, which Back would read as the next card to choose.
    const leave = (next: Run) => {
      setRun(next);
      window.history.replaceState(null, "", addressOf(card.id));
      go(cardOf(rows, next, null)?.id ?? null);
    };
    const inRun = rows.filter((row) => row === card || !run.skipped.has(row.id));
    return (
      <StepCard
        key={card.id}
        title={{ record: card.name }}
        line={WORDS.cardOf(inRun.indexOf(card) + 1, inRun.length)}
        facts={factsOf(card)}
        fieldErrors={outcome?.kind === "refused" ? outcome.fieldErrors : undefined}
        rules={rules}
        onSkip={() => leave({ ...run, skipped: new Set(run.skipped).add(card.id) })}
        onNext={(form) => {
          const draft: Draft = {
            gruppe: String(form.get("gruppe") ?? ""),
            trikot_farbe: String(form.get("trikot_farbe") ?? ""),
            shorthand: String(form.get("shorthand") ?? ""),
          };
          // A changed card asks afresh: its old refusal speaks of what it held then.
          const { [card.id]: _answered, ...outcomes } = run.outcomes;
          // A skipped card Back reopened rejoins the run.
          const skipped = new Set(run.skipped);
          skipped.delete(card.id);
          leave({ ...run, skipped, drafts: { ...run.drafts, [card.id]: draft }, outcomes });
        }}>
        <AcceptFields
          subject={{ wish: card.wunschfarbe, shorthand: card.shorthand }}
          gruppen={gruppenFor(gruppen, rows, run, card.id)}
          taken={takenFor(taken, rows, run, card.id)}
          picked={run.drafts[card.id]}
        />
      </StepCard>
    );
  }

  const confirm = async () => {
    // One after another, each its own transaction, so a refusal lands on its row and nothing entered is undone.
    for (const row of open) {
      const draft = run.drafts[row.id];
      if (draft === undefined) continue;
      const outcome = outcomeOf(await answering(acceptBewerbung, router.refresh)(formOf(row, draft)));
      setRun((current) => ({ ...current, outcomes: { ...current.outcomes, [row.id]: outcome } }));
    }
  };

  const shown = rows.filter((row) => !run.skipped.has(row.id));
  const count = open.length;
  return (
    <CheckStep
      table={{
        label: TITLE,
        nameLabel: COPY.shared.facts.school,
        state: { label: COPY.shared.facts.state },
        columns: [
          { key: "gruppe", label: COPY.team.gruppe, narrow: true, onLine: "value", width: "word" },
          { key: "farbe", label: COPY.team.trikotFarbe, hideOnPhone: true, onLine: "value", width: "word" },
          { key: "shorthand", label: COPY.team.shorthand, hideOnPhone: true, onLine: "value", width: "code" },
        ],
        rows: shown.map((row) => checkRow(row, run, run.outcomes[row.id], go)),
        // A run with no applications ended above, so an empty table is one whose every card was skipped.
        empty: { kind: "skipped", plural: COPY.page.adminBewerbungen },
      }}
      refused={open.some((row) => run.outcomes[row.id]?.kind === "refused")}
      act={
        count === 0 ? null : (
          <ConfirmDialog
            question={{
              verb: "accept",
              subject: WORDS.count(count),
              consequence: WORDS.acceptManyConsequence(saison),
              facts: [{ label: ADMIN_COPY.facts.mailTo, value: WORDS.kontaktCount(open.reduce((sum, row) => sum + row.people, 0)) }],
              tone: "primary",
            }}
            onConfirm={confirm}
            trigger={{ label: COPY.shared.withObject(WORDS.count(count), "accept"), variant: "primary" }}
          />
        )
      }
    />
  );
}
