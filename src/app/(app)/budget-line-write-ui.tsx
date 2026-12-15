"use client";

import { useActionState, useEffect, useId, useState } from "react";

import type { BudgetLine, Payment, Source } from "@/lib/data/types";
import { lineIsClosed } from "@/lib/domain/build-obligations";
import { calculateLineActualCost, type ActualCost } from "@/lib/domain/calculate-line-actual-cost";
import type { Confidence, InfoState, QuantityUnit } from "@/lib/domain/types";

import {
  closeBudgetLine,
  createBudgetLine,
  deleteBudgetLine,
  reopenBudgetLine,
  updateBudgetLine,
} from "./budget-line-actions";
import { CATEGORY_LABELS, ENTERABLE_CATEGORY_ORDER } from "./category-labels";
import { paymentSummaryText } from "./payment-summary-text";
import { budgetLineLinksSentence, type BudgetLineLinks } from "./budget-line-link-text";
import { formatAmount, formatDate, formatUnitAmount } from "./format";
import { buttonClass, FormError, inputClass, labelClass, secondaryButtonClass } from "./form-styles";
import { initialFormActionState } from "./form-action-state";
import { CONFIDENCE_DESCRIPTIONS, CONFIDENCE_NOT_ASSESSED, CONFIDENCE_ORDER, confidenceLabel } from "./confidence-labels";
import { INFO_STATE_LABELS, INFO_STATE_ORDER } from "./info-state-labels";
import { localToday } from "./local-today";
import { QUANTITY_UNIT_LABELS, QUANTITY_UNIT_ORDER } from "./quantity-unit-labels";
import { SourcePicker } from "./source-picker";

// Shared by the add and edit forms. "" submits as "not assessed"
// (optionalText() turns it into undefined, stored as null), so clearing
// an assessment is just picking that option again.
function ConfidenceSelect({ id, defaultValue }: { id: string; defaultValue: Confidence | null }) {
  return (
    <select id={id} name="confidence" defaultValue={defaultValue ?? ""} className={inputClass}>
      <option value="">{CONFIDENCE_NOT_ASSESSED}</option>
      {CONFIDENCE_ORDER.map((value) => (
        <option key={value} value={value}>
          {CONFIDENCE_DESCRIPTIONS[value]}
        </option>
      ))}
    </select>
  );
}

// Shared by the add and edit forms. Both fields are optional and go
// together -- "" submits as undefined (optionalNumber/optionalText),
// matching budget_lines_quantity_pair's both-null-or-both-set rule.
function QuantityFields({
  idPrefix,
  defaultQuantity,
  defaultUnit,
}: {
  idPrefix: string;
  defaultQuantity: number | null;
  defaultUnit: QuantityUnit | null;
}) {
  return (
    <div className="grid grid-cols-2 gap-2.5">
      <div className="space-y-1.5">
        <label htmlFor={`${idPrefix}-quantity`} className={labelClass}>
          Quantity (optional)
        </label>
        <input
          id={`${idPrefix}-quantity`}
          name="quantity"
          type="number"
          step="1"
          min="0"
          defaultValue={defaultQuantity ?? ""}
          className={inputClass}
        />
      </div>
      <div className="space-y-1.5">
        <label htmlFor={`${idPrefix}-quantityUnit`} className={labelClass}>
          Per
        </label>
        <select id={`${idPrefix}-quantityUnit`} name="quantityUnit" defaultValue={defaultUnit ?? ""} className={inputClass}>
          <option value="">Flat amount</option>
          {QUANTITY_UNIT_ORDER.map((value) => (
            <option key={value} value={value}>
              {QUANTITY_UNIT_LABELS[value]}
            </option>
          ))}
        </select>
      </div>
    </div>
  );
}

// Mirrors budget_lines_amount_order and budget_lines_confirmed_needs_source
// -- the same two rules shared.ts's checkAmountOrder/checkConfirmedNeedsSource
// enforce server-side, checked again here so the form itself refuses a
// bad submission instead of waiting on a round trip to the DB.
function amountsInOrder(min: number, target: number, conservative: number): boolean {
  return min <= target && target <= conservative;
}

function confirmedHasSource(state: InfoState, sourceChoice: string): boolean {
  return state !== "confirmed" || sourceChoice !== "";
}

const AMOUNT_ORDER_MESSAGE = "Minimum, target and conservative must stay in that order (min ≤ target ≤ conservative).";
const CONFIRMED_NEEDS_SOURCE_MESSAGE = "Confirmed needs a source -- add one, or set this back to an estimate.";

export function AddBudgetLineForm({
  tripId,
  scenarioId,
  sources,
}: {
  tripId: string;
  scenarioId: string;
  sources: Source[];
}) {
  const [state, formAction, pending] = useActionState(createBudgetLine, initialFormActionState);

  const [amountMin, setAmountMin] = useState("");
  const [amountTarget, setAmountTarget] = useState("");
  const [amountConservative, setAmountConservative] = useState("");
  const [informationState, setInformationState] = useState<InfoState>("estimate");
  const [sourceChoice, setSourceChoice] = useState("");
  const [clientError, setClientError] = useState<string | null>(null);

  function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    const min = Number(amountMin);
    const target = Number(amountTarget);
    const conservative = Number(amountConservative);

    if (!amountsInOrder(min, target, conservative)) {
      event.preventDefault();
      setClientError(AMOUNT_ORDER_MESSAGE);
      return;
    }
    if (!confirmedHasSource(informationState, sourceChoice)) {
      event.preventDefault();
      setClientError(CONFIRMED_NEEDS_SOURCE_MESSAGE);
      return;
    }
    setClientError(null);
  }

  return (
    <form action={formAction} onSubmit={handleSubmit} className="space-y-3">
      <input type="hidden" name="tripId" value={tripId} />
      <input type="hidden" name="scenarioId" value={scenarioId} />

      <div className="space-y-1.5">
        <label htmlFor="line-description" className={labelClass}>
          Description
        </label>
        <input id="line-description" name="description" required className={inputClass} />
      </div>

      <div className="space-y-1.5">
        <label htmlFor="line-category" className={labelClass}>
          Budget category
        </label>
        <select id="line-category" name="category" required defaultValue="" className={inputClass}>
          <option value="" disabled>
            Choose a category
          </option>
          {ENTERABLE_CATEGORY_ORDER.map((category) => (
            <option key={category} value={category}>
              {category} — {CATEGORY_LABELS[category]}
            </option>
          ))}
        </select>
      </div>

      <div className="grid grid-cols-3 gap-2.5">
        <div className="space-y-1.5">
          <label htmlFor="line-amount-min" className={labelClass}>
            Minimum
          </label>
          <input
            id="line-amount-min"
            name="amountMin"
            type="number"
            step="0.01"
            min="0"
            required
            value={amountMin}
            onChange={(event) => setAmountMin(event.target.value)}
            className={inputClass}
          />
        </div>
        <div className="space-y-1.5">
          <label htmlFor="line-amount-target" className={labelClass}>
            Target
          </label>
          <input
            id="line-amount-target"
            name="amountTarget"
            type="number"
            step="0.01"
            min="0"
            required
            value={amountTarget}
            onChange={(event) => setAmountTarget(event.target.value)}
            className={inputClass}
          />
        </div>
        <div className="space-y-1.5">
          <label htmlFor="line-amount-conservative" className={labelClass}>
            Conservative
          </label>
          <input
            id="line-amount-conservative"
            name="amountConservative"
            type="number"
            step="0.01"
            min="0"
            required
            value={amountConservative}
            onChange={(event) => setAmountConservative(event.target.value)}
            className={inputClass}
          />
        </div>
      </div>

      <div className="space-y-1.5">
        <label htmlFor="line-currency" className={labelClass}>
          Currency
        </label>
        <input id="line-currency" name="currency" required placeholder="3-letter code, e.g. EUR" className={inputClass} />
      </div>

      <QuantityFields idPrefix="line" defaultQuantity={null} defaultUnit={null} />

      <div className="space-y-1.5">
        <label htmlFor="line-information-state" className={labelClass}>
          Information state
        </label>
        <select
          id="line-information-state"
          name="informationState"
          value={informationState}
          onChange={(event) => setInformationState(event.target.value as InfoState)}
          className={inputClass}
        >
          {INFO_STATE_ORDER.map((value) => (
            <option key={value} value={value}>
              {INFO_STATE_LABELS[value]}
            </option>
          ))}
        </select>
      </div>

      <div className="space-y-1.5">
        <label htmlFor="line-confidence" className={labelClass}>
          Confidence
        </label>
        <ConfidenceSelect id="line-confidence" defaultValue={null} />
      </div>

      <SourcePicker
        name="source"
        sources={sources}
        required={false}
        value={sourceChoice}
        onChange={setSourceChoice}
      />

      <div className="space-y-1.5">
        <label htmlFor="line-notes" className={labelClass}>
          Notes (optional)
        </label>
        <input id="line-notes" name="notes" className={inputClass} />
      </div>

      {clientError && <FormError message={clientError} />}
      {state.status === "error" && <FormError message={state.message} />}
      <button type="submit" disabled={pending} className={buttonClass}>
        {pending ? "Adding…" : "Add budget line"}
      </button>
    </form>
  );
}

export function BudgetLineList({
  budgetLines,
  payments,
  lineLinks,
  sources,
}: {
  budgetLines: BudgetLine[];
  /** What points at each line without being part of it, by line id. */
  lineLinks: Record<string, BudgetLineLinks>;
  /** Every payment of the trip -- what each line actually cost is
   * computed from them (calculateLineActualCost()), never stored. */
  payments: Payment[];
  sources: Source[];
}) {
  if (budgetLines.length === 0) {
    return <p className="text-sm text-zinc-500 dark:text-zinc-400">No budget lines yet.</p>;
  }

  const sorted = [...budgetLines].sort((a, b) => a.category.localeCompare(b.category));

  return (
    <div className="space-y-2">
      {sorted.map((line) => (
        <BudgetLineRow
          key={line.id}
          line={line}
          actualCost={calculateLineActualCost(line.id, payments)}
          unsettledPayments={
            payments.filter((p) => p.budgetLineId === line.id && p.status !== "paid" && p.status !== "cancelled").length
          }
          linePayments={payments.filter((p) => p.budgetLineId === line.id)}
          links={lineLinks[line.id] ?? NO_LINKS}
          sources={sources}
        />
      ))}
    </div>
  );
}

function BudgetLineRow({
  line,
  actualCost,
  unsettledPayments,
  linePayments,
  links,
  sources,
}: {
  line: BudgetLine;
  actualCost: ActualCost[];
  unsettledPayments: number;
  /** Every payment on this line, any status -- what deleting it would
   * offer to delete with it. */
  linePayments: Payment[];
  links: BudgetLineLinks;
  sources: Source[];
}) {
  const source = line.sourceId ? sources.find((candidate) => candidate.id === line.sourceId) : null;
  const closed = lineIsClosed(line);

  return (
    <div className="rounded-xl border border-zinc-200 p-4 dark:border-zinc-800">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="font-medium">
            {line.category} — {line.description}
          </p>
          <p className="text-xs text-zinc-500 dark:text-zinc-400">
            {INFO_STATE_LABELS[line.informationState]}
            {` · Confidence: ${confidenceLabel(line.confidence)}`}
            {source ? ` · ${source.provider} (${formatDate(source.observedOn)})` : ""}
            {line.autoCreated ? " · Auto-created from a payment" : ""}
          </p>
          {closed && (
            <p data-testid="budget-line-closed" className="text-xs text-zinc-500 dark:text-zinc-400">
              Closed on {formatDate(line.closedOn!)}: out of the savings plan, and counted in the trip cost range at
              what was paid. Its figures stay as what was planned.
            </p>
          )}
        </div>
        <div className="shrink-0 text-right text-sm">
          {closed && <p className="text-xs text-zinc-500 dark:text-zinc-400">Planned</p>}
          <p>{formatAmount(line.amountTarget, line.currency)}</p>
          <p className="text-xs text-zinc-500 dark:text-zinc-400">
            {formatAmount(line.amountMin, line.currency)}–{formatAmount(line.amountConservative, line.currency)}
          </p>
          {line.quantity !== null && line.quantityUnit !== null && (
            <p className="text-xs text-zinc-500 dark:text-zinc-400">
              {formatUnitAmount(line.amountTarget, line.currency, line.quantity, QUANTITY_UNIT_LABELS[line.quantityUnit])}
              {` × ${line.quantity}`}
            </p>
          )}
          {actualCost.length > 0 && (
            <p data-testid="budget-line-actual-cost" className="text-xs text-zinc-500 dark:text-zinc-400">
              Paid {actualCost.map((cost) => formatAmount(cost.amount, cost.currency)).join(" + ")}
            </p>
          )}
        </div>
      </div>
      <BudgetLineRowActions
        line={line}
        unsettledPayments={unsettledPayments}
        linePayments={linePayments}
        links={links}
        sources={sources}
      />
    </div>
  );
}

// A stable outer Card (BudgetLineRow above) with only this footer
// region swapping between view/edit/delete -- same split as
// PaymentRowActions in payment-write-ui.tsx, so a row can be found by
// its description and stay findable while editing or deleting it.
type LineRowMode = "view" | "edit" | "close" | "reopen" | "delete";

const NO_LINKS: BudgetLineLinks = { stays: [], movements: [], activities: [], openItems: [] };

function BudgetLineRowActions({
  line,
  unsettledPayments,
  linePayments,
  links,
  sources,
}: {
  line: BudgetLine;
  unsettledPayments: number;
  linePayments: Payment[];
  links: BudgetLineLinks;
  sources: Source[];
}) {
  const [mode, setMode] = useState<LineRowMode>("view");
  const [attempt, setAttempt] = useState(0);

  function startMode(next: Exclude<LineRowMode, "view">) {
    setAttempt((value) => value + 1);
    setMode(next);
  }

  if (mode === "edit") {
    return <EditBudgetLineForm key={attempt} line={line} sources={sources} onDone={() => setMode("view")} />;
  }
  if (mode === "close") {
    return (
      <CloseBudgetLineForm
        key={attempt}
        line={line}
        unsettledPayments={unsettledPayments}
        onDone={() => setMode("view")}
      />
    );
  }
  if (mode === "reopen") {
    return <ReopenBudgetLineForm key={attempt} line={line} onDone={() => setMode("view")} />;
  }
  if (mode === "delete") {
    return <DeleteBudgetLineForm key={attempt} line={line} payments={linePayments} links={links} onDone={() => setMode("view")} />;
  }

  return (
    <div className="mt-2 flex flex-wrap gap-3 text-sm">
      <button type="button" onClick={() => startMode("edit")} className="text-zinc-600 underline dark:text-zinc-400">
        Edit
      </button>
      {line.closedOn === null ? (
        <button type="button" onClick={() => startMode("close")} className="text-zinc-600 underline dark:text-zinc-400">
          Close line
        </button>
      ) : (
        <button type="button" onClick={() => startMode("reopen")} className="text-zinc-600 underline dark:text-zinc-400">
          Reopen
        </button>
      )}
      <button type="button" onClick={() => startMode("delete")} className="text-red-600 underline dark:text-red-400">
        Delete
      </button>
    </div>
  );
}

function EditBudgetLineForm({
  line,
  sources,
  onDone,
}: {
  line: BudgetLine;
  sources: Source[];
  onDone: () => void;
}) {
  const [state, formAction, pending] = useActionState(updateBudgetLine, initialFormActionState);
  const formId = useId();

  const [amountMin, setAmountMin] = useState(String(line.amountMin));
  const [amountTarget, setAmountTarget] = useState(String(line.amountTarget));
  const [amountConservative, setAmountConservative] = useState(String(line.amountConservative));
  const [informationState, setInformationState] = useState<InfoState>(line.informationState);
  const [sourceChoice, setSourceChoice] = useState(line.sourceId ?? "");
  const [clientError, setClientError] = useState<string | null>(null);

  useEffect(() => {
    if (state.status === "success") onDone();
  }, [state, onDone]);

  function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    const min = Number(amountMin);
    const target = Number(amountTarget);
    const conservative = Number(amountConservative);

    if (!amountsInOrder(min, target, conservative)) {
      event.preventDefault();
      setClientError(AMOUNT_ORDER_MESSAGE);
      return;
    }
    if (!confirmedHasSource(informationState, sourceChoice)) {
      event.preventDefault();
      setClientError(CONFIRMED_NEEDS_SOURCE_MESSAGE);
      return;
    }
    setClientError(null);
  }

  return (
    <form action={formAction} onSubmit={handleSubmit} className="mt-2 space-y-2.5">
      <input type="hidden" name="id" value={line.id} />
      <div className="space-y-1.5">
        <label htmlFor={`${formId}-description`} className={labelClass}>
          New description
        </label>
        <input
          id={`${formId}-description`}
          name="description"
          required
          defaultValue={line.description}
          className={inputClass}
        />
      </div>
      <div className="space-y-1.5">
        <label htmlFor={`${formId}-category`} className={labelClass}>
          New category
        </label>
        <select id={`${formId}-category`} name="category" required defaultValue={line.category} className={inputClass}>
          {ENTERABLE_CATEGORY_ORDER.map((category) => (
            <option key={category} value={category}>
              {category} — {CATEGORY_LABELS[category]}
            </option>
          ))}
        </select>
      </div>

      <div className="grid grid-cols-3 gap-2.5">
        <div className="space-y-1.5">
          <label htmlFor={`${formId}-amountMin`} className={labelClass}>
            New minimum
          </label>
          <input
            id={`${formId}-amountMin`}
            name="amountMin"
            type="number"
            step="0.01"
            min="0"
            required
            value={amountMin}
            onChange={(event) => setAmountMin(event.target.value)}
            className={inputClass}
          />
        </div>
        <div className="space-y-1.5">
          <label htmlFor={`${formId}-amountTarget`} className={labelClass}>
            New target
          </label>
          <input
            id={`${formId}-amountTarget`}
            name="amountTarget"
            type="number"
            step="0.01"
            min="0"
            required
            value={amountTarget}
            onChange={(event) => setAmountTarget(event.target.value)}
            className={inputClass}
          />
        </div>
        <div className="space-y-1.5">
          <label htmlFor={`${formId}-amountConservative`} className={labelClass}>
            New conservative
          </label>
          <input
            id={`${formId}-amountConservative`}
            name="amountConservative"
            type="number"
            step="0.01"
            min="0"
            required
            value={amountConservative}
            onChange={(event) => setAmountConservative(event.target.value)}
            className={inputClass}
          />
        </div>
      </div>

      <div className="space-y-1.5">
        <label htmlFor={`${formId}-currency`} className={labelClass}>
          New currency
        </label>
        <input id={`${formId}-currency`} name="currency" required defaultValue={line.currency} className={inputClass} />
      </div>

      <QuantityFields idPrefix={formId} defaultQuantity={line.quantity} defaultUnit={line.quantityUnit} />

      <div className="space-y-1.5">
        <label htmlFor={`${formId}-informationState`} className={labelClass}>
          New information state
        </label>
        <select
          id={`${formId}-informationState`}
          name="informationState"
          value={informationState}
          onChange={(event) => setInformationState(event.target.value as InfoState)}
          className={inputClass}
        >
          {INFO_STATE_ORDER.map((value) => (
            <option key={value} value={value}>
              {INFO_STATE_LABELS[value]}
            </option>
          ))}
        </select>
      </div>

      <div className="space-y-1.5">
        <label htmlFor={`${formId}-confidence`} className={labelClass}>
          New confidence
        </label>
        <ConfidenceSelect id={`${formId}-confidence`} defaultValue={line.confidence} />
      </div>

      <SourcePicker
        name="source"
        sources={sources}
        required={false}
        value={sourceChoice}
        onChange={setSourceChoice}
      />

      <div className="space-y-1.5">
        <label htmlFor={`${formId}-notes`} className={labelClass}>
          New notes
        </label>
        <input id={`${formId}-notes`} name="notes" defaultValue={line.notes ?? ""} className={inputClass} />
      </div>

      <div className="space-y-1.5">
        <label htmlFor={`${formId}-reason`} className={labelClass}>
          Reason for this change
        </label>
        <input
          id={`${formId}-reason`}
          name="reason"
          required
          className={inputClass}
        />
      </div>

      {clientError && <FormError message={clientError} />}
      {state.status === "error" && <FormError message={state.message} />}
      <div className="flex gap-2">
        <button type="submit" disabled={pending} className={buttonClass}>
          {pending ? "Saving…" : "Save"}
        </button>
        <button type="button" onClick={onDone} className={secondaryButtonClass}>
          Cancel
        </button>
      </div>
    </form>
  );
}

// Finishing a line is the traveller's explicit act, on the day it was
// finished -- never the day it's typed in, never inferred from its
// payments. Its information state and source are left exactly as they
// are: how well its figures are known is a separate fact.
function CloseBudgetLineForm({
  line,
  unsettledPayments,
  onDone,
}: {
  line: BudgetLine;
  unsettledPayments: number;
  onDone: () => void;
}) {
  const [state, formAction, pending] = useActionState(closeBudgetLine, initialFormActionState);
  const formId = useId();

  useEffect(() => {
    if (state.status === "success") onDone();
  }, [state, onDone]);

  return (
    <form action={formAction} className="mt-2 space-y-2.5">
      <input type="hidden" name="id" value={line.id} />
      <p className="text-sm">
        Close {line.category} — {line.description}? It leaves the savings plan at every basis and counts in the trip
        cost range at what was paid. It takes no new payments: new money is a new line.
      </p>
      {unsettledPayments > 0 && (
        <p data-testid="close-line-unsettled" className="text-sm text-amber-800 dark:text-amber-300">
          {unsettledPayments} payment{unsettledPayments === 1 ? " on it isn't" : "s on it aren't"} settled. Whatever is
          still unpaid on {unsettledPayments === 1 ? "it" : "them"} leaves the savings plan too.
        </p>
      )}
      <div className="space-y-1.5">
        <label htmlFor={`${formId}-closed-on`} className={labelClass}>
          Day it was finished
        </label>
        <input
          id={`${formId}-closed-on`}
          name="closedOn"
          type="date"
          required
          defaultValue={localToday()}
          max={localToday()}
          className={inputClass}
        />
      </div>
      <div className="space-y-1.5">
        <label htmlFor={`${formId}-reason`} className={labelClass}>
          Reason for this change
        </label>
        <input id={`${formId}-reason`} name="reason" required className={inputClass} />
      </div>
      {state.status === "error" && <FormError message={state.message} />}
      <div className="flex gap-2">
        <button type="submit" disabled={pending} className={buttonClass}>
          {pending ? "Closing…" : "Close line"}
        </button>
        <button type="button" onClick={onDone} className={secondaryButtonClass}>
          Cancel
        </button>
      </div>
    </form>
  );
}

function ReopenBudgetLineForm({ line, onDone }: { line: BudgetLine; onDone: () => void }) {
  const [state, formAction, pending] = useActionState(reopenBudgetLine, initialFormActionState);
  const formId = useId();

  useEffect(() => {
    if (state.status === "success") onDone();
  }, [state, onDone]);

  return (
    <form action={formAction} className="mt-2 space-y-2.5">
      <input type="hidden" name="id" value={line.id} />
      <p className="text-sm">
        Reopen {line.category} — {line.description}? It goes back into the savings plan at its planned figures, and
        takes payments again.
      </p>
      <div className="space-y-1.5">
        <label htmlFor={`${formId}-reason`} className={labelClass}>
          Reason for this change
        </label>
        <input id={`${formId}-reason`} name="reason" required className={inputClass} />
      </div>
      {state.status === "error" && <FormError message={state.message} />}
      <div className="flex gap-2">
        <button type="submit" disabled={pending} className={buttonClass}>
          {pending ? "Reopening…" : "Reopen"}
        </button>
        <button type="button" onClick={onDone} className={secondaryButtonClass}>
          Cancel
        </button>
      </div>
    </form>
  );
}

function DeleteBudgetLineForm({
  line,
  payments,
  links,
  onDone,
}: {
  line: BudgetLine;
  payments: Payment[];
  links: BudgetLineLinks;
  onDone: () => void;
}) {
  const [state, formAction, pending] = useActionState(deleteBudgetLine, initialFormActionState);
  const formId = useId();
  const count = payments.length;
  const linksSentence = budgetLineLinksSentence(links);

  return (
    <form action={formAction} className="mt-2 space-y-2.5">
      <input type="hidden" name="id" value={line.id} />
      <input type="hidden" name="hasPayments" value={count > 0 ? "yes" : "no"} />
      <p className="text-sm">
        Delete {line.category} — {line.description}?
      </p>
      {count > 0 && (
        // Neither answer is pre-selected: deleting payments is never
        // assumed, and "keep them" deletes nothing at all.
        <fieldset data-testid="delete-line-payments" className="space-y-1.5">
          <legend className={labelClass}>
            This line has {count === 1 ? "1 payment" : `${count} payments`}:
          </legend>
          <ul className="list-disc pl-5 text-sm text-zinc-600 dark:text-zinc-400">
            {payments.map((payment) => (
              <li key={payment.id}>{paymentSummaryText(payment)}</li>
            ))}
          </ul>
          <label className="flex items-center gap-2 text-sm">
            <input type="radio" name="withPayments" value="yes" required />
            Delete {count === 1 ? "it" : "them"} with the line
          </label>
          <label className="flex items-center gap-2 text-sm">
            <input type="radio" name="withPayments" value="no" required />
            Keep {count === 1 ? "it" : "them"} (nothing is deleted)
          </label>
        </fieldset>
      )}
      {linksSentence && (
        // Stated, not asked: these point at the line without being part
        // of it, so they lose nothing they need -- only the link.
        <div data-testid="delete-line-links" className="space-y-1">
          <p className="text-sm">{linksSentence}</p>
          <ul className="list-disc pl-5 text-sm text-zinc-600 dark:text-zinc-400">
            {[...links.stays, ...links.movements, ...links.activities, ...links.openItems].map((text) => (
              <li key={text}>{text}</li>
            ))}
          </ul>
        </div>
      )}
      <div className="space-y-1.5">
        <label htmlFor={`${formId}-reason`} className={labelClass}>
          Reason for deleting this
        </label>
        <input
          id={`${formId}-reason`}
          name="reason"
          required
          className={inputClass}
        />
      </div>
      {state.status === "error" && <FormError message={state.message} />}
      <div className="flex gap-2">
        <button type="submit" disabled={pending} className={buttonClass}>
          {pending ? "Deleting…" : "Delete"}
        </button>
        <button type="button" onClick={onDone} className={secondaryButtonClass}>
          Cancel
        </button>
      </div>
    </form>
  );
}
