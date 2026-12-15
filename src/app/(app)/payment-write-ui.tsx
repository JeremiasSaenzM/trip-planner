"use client";

import { useActionState, useEffect, useId, useState } from "react";

import type { BudgetLine, Payment, Source } from "@/lib/data/types";
import { paymentAmountIsFixed } from "@/lib/domain/build-obligations";
import type { InfoState } from "@/lib/domain/types";

import { CATEGORY_LABELS, ENTERABLE_CATEGORY_ORDER } from "./category-labels";
import { formatAmount } from "./format";
import {
  buttonClass,
  FormError,
  inputClass,
  labelClass,
  secondaryButtonClass,
} from "./form-styles";
import { initialFormActionState } from "./form-action-state";
import { INFO_STATE_LABELS, INFO_STATE_ORDER } from "./info-state-labels";
import { localToday } from "./local-today";
import { REFUNDABILITY_LABELS, STATUS_LABELS, TIMING_LABELS } from "./payment-labels";
import {
  createPayment,
  deletePayment,
  recordPayment,
  setPaymentPaidOn,
  updatePaymentDetails,
  updatePaymentStatus,
} from "./payment-actions";
import {
  confirmedNeedsSourceChosen,
  settledAmountStateIsLocked,
  settledAmountStateText,
} from "./settled-amount-state";
import { SourcePicker } from "./source-picker";

// No currency field hidden conditionally in JS: the category picker
// and the existing-budget-line picker are mutually exclusive (one
// always disabled while the other has a real selection), so the
// person never fills in a category that's about to be ignored.
export function AddPaymentForm({
  tripId,
  scenarioId,
  budgetLines,
}: {
  tripId: string;
  scenarioId: string;
  budgetLines: BudgetLine[];
}) {
  const [state, formAction, pending] = useActionState(createPayment, initialFormActionState);
  const [budgetLineId, setBudgetLineId] = useState("");
  const selectedLine = budgetLines.find((line) => line.id === budgetLineId);

  return (
    <form action={formAction} className="space-y-3">
      <input type="hidden" name="tripId" value={tripId} />
      <input type="hidden" name="scenarioId" value={scenarioId} />
      <div className="space-y-1.5">
        <label htmlFor="payment-description" className={labelClass}>
          Description
        </label>
        <input id="payment-description" name="description" required className={inputClass} />
      </div>

      <div className="space-y-1.5">
        <label htmlFor="payment-budget-line" className={labelClass}>
          Budget line
        </label>
        <select
          id="payment-budget-line"
          name="budgetLineId"
          className={inputClass}
          value={budgetLineId}
          onChange={(event) => setBudgetLineId(event.target.value)}
        >
          <option value="">Create a new budget line for this payment</option>
          {/* A closed line takes no new payments: new money is a new line. */}
          {budgetLines.filter((line) => line.closedOn === null).map((line) => (
            <option key={line.id} value={line.id}>
              {line.description} ({line.category}) — {formatAmount(line.amountTarget, line.currency)}
            </option>
          ))}
        </select>
      </div>

      {budgetLineId === "" && (
        <div className="space-y-1.5">
          <label htmlFor="payment-category" className={labelClass}>
            Budget category
          </label>
          <select id="payment-category" name="category" required={budgetLineId === ""} defaultValue="" className={inputClass}>
            <option value="" disabled>
              Choose a category
            </option>
            {ENTERABLE_CATEGORY_ORDER.map((category) => (
              <option key={category} value={category}>
                {category} — {CATEGORY_LABELS[category]}
              </option>
            ))}
          </select>
          <p className="text-xs text-zinc-500 dark:text-zinc-400">
            Creates a new budget line, recorded as an estimate (it has no source yet).
          </p>
        </div>
      )}

      {/* A new payment is a placeholder until it's booked or its amount
          confirmed: on an existing line it covers a share of that line
          and follows it at every basis, so it asks for the share, never
          an amount copied from one basis. Only a new line needs a figure. */}
      {selectedLine ? (
        <div className="space-y-1.5">
          <input type="hidden" name="currency" value={selectedLine.currency} />
          <label htmlFor="payment-share" className={labelClass}>
            Share of this budget line (%)
          </label>
          <input
            id="payment-share"
            name="sharePercent"
            type="number"
            step="any"
            min="0.0001"
            max="100"
            required
            className={inputClass}
          />
          <p className="text-xs text-zinc-500 dark:text-zinc-400">
            100 covers the whole line ({formatAmount(selectedLine.amountMin, selectedLine.currency)} /{" "}
            {formatAmount(selectedLine.amountTarget, selectedLine.currency)} /{" "}
            {formatAmount(selectedLine.amountConservative, selectedLine.currency)}); 30 is a 30% deposit. It
            follows the line until you record what was actually booked or paid.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-2 gap-3">
          <div className="space-y-1.5">
            <label htmlFor="payment-amount" className={labelClass}>
              Amount
            </label>
            <input
              id="payment-amount"
              name="totalAmount"
              type="number"
              step="0.01"
              min="0.01"
              required
              className={inputClass}
            />
          </div>
          <div className="space-y-1.5">
            <label htmlFor="payment-currency" className={labelClass}>
              Currency
            </label>
            <input
              id="payment-currency"
              name="currency"
              required
              placeholder="3-letter code, e.g. EUR"
              className={inputClass}
            />
          </div>
        </div>
      )}

      <div className="grid grid-cols-2 gap-3">
        <div className="space-y-1.5">
          <label htmlFor="payment-refundability" className={labelClass}>
            Refundability
          </label>
          {/* Unknown until the traveller says otherwise: "refundable" is a
              fact about the booking, never a default. */}
          <select
            id="payment-refundability"
            name="refundability"
            required
            defaultValue="unknown"
            className={inputClass}
          >
            {Object.entries(REFUNDABILITY_LABELS).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </div>
        <div className="space-y-1.5">
          <label htmlFor="payment-timing" className={labelClass}>
            Timing
          </label>
          {/* Unknown until the traveller knows when it's owed. */}
          <select id="payment-timing" name="timingType" required defaultValue="unknown" className={inputClass}>
            {Object.entries(TIMING_LABELS).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3">
        <div className="space-y-1.5">
          <label htmlFor="payment-due-date" className={labelClass}>
            Due date (optional)
          </label>
          <input id="payment-due-date" name="dueDate" type="date" className={inputClass} />
        </div>
        <div className="space-y-1.5">
          <label htmlFor="payment-cancellation-deadline" className={labelClass}>
            Cancellation deadline (optional)
          </label>
          <input id="payment-cancellation-deadline" name="cancellationDeadline" type="date" className={inputClass} />
        </div>
      </div>

      {state.status === "error" && <FormError message={state.message} />}
      <button type="submit" disabled={pending} className={buttonClass}>
        {pending ? "Adding…" : "Add payment"}
      </button>
    </form>
  );
}

type RowMode = "view" | "record" | "paidOn" | "status" | "edit" | "delete";



// A stored share as the percentage the forms show (0.333333 -> 33.3333),
// without floating-point tails like 30.000000000000004.
function roundPercent(percent: number): number {
  return Math.round(percent * 10000) / 10000;
}

// What the row shows at the basis on screen -- computed by the page
// through the same domain functions as the savings plan, so a form never
// offers a figure from a basis the person isn't looking at.
export type PaymentAtBasis = {
  basisLabel: string;
  amount: number;
  dueLater: number;
};

export function PaymentRowActions({
  payment,
  budgetLine,
  atBasis,
  otherPaymentsOnBudgetLine,
  lastUnsettledOnLine,
  moneySetAsideUsd,
  sources,
}: {
  payment: Payment;
  budgetLine: BudgetLine | undefined;
  atBasis: PaymentAtBasis;
  otherPaymentsOnBudgetLine: number;
  /** No other payment on its line is still unsettled -- settling this one
   * can finish the line too, if the traveller says so. */
  lastUnsettledOnLine: boolean;
  /** The trip's money set aside right now -- a recording asks whether it
   * came out of savings only when there's a balance it could have. */
  moneySetAsideUsd: number;
  sources: Source[];
}) {
  const [mode, setMode] = useState<RowMode>("view");
  const [attempt, setAttempt] = useState(0);

  function startMode(next: RowMode) {
    setAttempt((value) => value + 1);
    setMode(next);
  }

  if (mode === "record") {
    return (
      <RecordPaymentForm
        key={attempt}
        payment={payment}
        atBasis={atBasis}
        canFinishLine={lastUnsettledOnLine}
        moneySetAsideUsd={moneySetAsideUsd}
        onDone={() => setMode("view")}
      />
    );
  }
  if (mode === "paidOn") {
    return <PaidOnForm key={attempt} payment={payment} onDone={() => setMode("view")} />;
  }
  if (mode === "status") {
    return <ChangeStatusForm key={attempt} payment={payment} onDone={() => setMode("view")} />;
  }
  if (mode === "edit") {
    return (
      <EditPaymentForm
        key={attempt}
        payment={payment}
        budgetLine={budgetLine}
        sources={sources}
        onDone={() => setMode("view")}
      />
    );
  }
  if (mode === "delete") {
    return (
      <DeletePaymentForm
        key={attempt}
        payment={payment}
        atBasis={atBasis}
        budgetLineAutoCreated={budgetLine?.autoCreated ?? false}
        otherPaymentsOnBudgetLine={otherPaymentsOnBudgetLine}
        onDone={() => setMode("view")}
      />
    );
  }

  return (
    <div className="mt-2 flex flex-wrap gap-3 text-sm">
      {/* A settled payment has nothing left to record, and a closed line
          takes no new money. */}
      {payment.status !== "paid" && (budgetLine === undefined || budgetLine.closedOn === null) && (
        <button type="button" onClick={() => startMode("record")} className="text-zinc-600 underline dark:text-zinc-400">
          Record payment
        </button>
      )}
      {payment.paidAmount > 0 && (
        <button type="button" onClick={() => startMode("paidOn")} className="text-zinc-600 underline dark:text-zinc-400">
          {payment.paidOn === null ? "Add date paid" : "Correct date paid"}
        </button>
      )}
      <button type="button" onClick={() => startMode("status")} className="text-zinc-600 underline dark:text-zinc-400">
        Change status
      </button>
      <button type="button" onClick={() => startMode("edit")} className="text-zinc-600 underline dark:text-zinc-400">
        Edit
      </button>
      <button type="button" onClick={() => startMode("delete")} className="text-red-600 underline dark:text-red-400">
        Delete
      </button>
    </div>
  );
}

function RecordPaymentForm({
  payment,
  atBasis,
  canFinishLine,
  moneySetAsideUsd,
  onDone,
}: {
  payment: Payment;
  atBasis: PaymentAtBasis;
  canFinishLine: boolean;
  moneySetAsideUsd: number;
  onDone: () => void;
}) {
  const [state, formAction, pending] = useActionState(recordPayment, initialFormActionState);
  const formId = useId();
  const [settles, setSettles] = useState(false);

  useEffect(() => {
    if (state.status === "success") onDone();
  }, [state, onDone]);

  return (
    <form action={formAction} className="mt-2 space-y-2.5">
      <input type="hidden" name="paymentId" value={payment.id} />
      {/* The row's own figure at the basis on screen, never the stored
          one. The amount field stays empty: what was paid is whatever
          left the account, which only the traveller knows. */}
      <p className="text-sm text-zinc-600 dark:text-zinc-400">
        {formatAmount(atBasis.dueLater, payment.currency)} still due at {atBasis.basisLabel}.
      </p>
      <div className="space-y-1.5">
        <label htmlFor={`${formId}-amount`} className={labelClass}>
          Amount paid
        </label>
        <input
          id={`${formId}-amount`}
          name="amount"
          type="number"
          step="0.01"
          min="0.01"
          required
          className={inputClass}
        />
      </div>
      <div className="space-y-1.5">
        <label htmlFor={`${formId}-paid-on`} className={labelClass}>
          Date paid
        </label>
        <input
          id={`${formId}-paid-on`}
          name="paidOn"
          type="date"
          required
          defaultValue={localToday()}
          max={localToday()}
          className={inputClass}
        />
      </div>
      {/* Unchecked by default: the app never assumes a payment is done.
          Checked, the payment becomes this real figure at every basis --
          what was actually paid, whatever the plan said. */}
      <label className="flex items-start gap-2 text-sm">
        <input
          type="checkbox"
          name="settles"
          checked={settles}
          onChange={(event) => setSettles(event.target.checked)}
          className="mt-0.5"
        />
        <span>
          This settles the payment -- nothing more is owed on it. It becomes paid, at what was actually paid
          {payment.paidAmount > 0 ? ` (${formatAmount(payment.paidAmount, payment.currency)} so far plus this)` : ""},
          and its amount becomes confirmed, by this recording.
        </span>
      </label>
      {/* A second, separate statement, also unchecked: a settled payment
          doesn't mean its line is finished -- only the traveller knows
          whether more is coming. Offered only for the line's last
          unsettled payment. */}
      {settles && canFinishLine && (
        <label className="flex items-start gap-2 text-sm">
          <input type="checkbox" name="closesLine" className="mt-0.5" />
          <span>
            This also finishes its budget line: it cost what was paid. The line closes on the date paid, leaves the
            savings plan, and takes no new payments.
          </span>
        </label>
      )}
      {/* Only the traveller knows where the money came from -- but with
          no money set aside there's no pot it could have come from, so
          the answer is already "elsewhere" and the form doesn't ask. */}
      {moneySetAsideUsd > 0 ? (
        <fieldset className="space-y-1.5">
          <legend className={labelClass}>Where did this money come from?</legend>
          <label className="flex items-start gap-2 text-sm">
            <input type="radio" name="fromSavings" value="yes" required className="mt-0.5" />
            <span>Money set aside for this trip ({formatAmount(moneySetAsideUsd, "USD")} available)</span>
          </label>
          <label className="flex items-start gap-2 text-sm">
            <input type="radio" name="fromSavings" value="no" required className="mt-0.5" />
            <span>Elsewhere -- not from savings</span>
          </label>
        </fieldset>
      ) : (
        <input type="hidden" name="fromSavings" value="no" />
      )}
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
      {state.status === "error" && <FormError message={state.message} />}
      <div className="flex gap-2">
        <button type="submit" disabled={pending} className={buttonClass}>
          {pending ? "Recording…" : "Record"}
        </button>
        <button type="button" onClick={onDone} className={secondaryButtonClass}>
          Cancel
        </button>
      </div>
    </form>
  );
}

function PaidOnForm({ payment, onDone }: { payment: Payment; onDone: () => void }) {
  const [state, formAction, pending] = useActionState(setPaymentPaidOn, initialFormActionState);
  const formId = useId();

  useEffect(() => {
    if (state.status === "success") onDone();
  }, [state, onDone]);

  return (
    <form action={formAction} className="mt-2 space-y-2.5">
      <input type="hidden" name="paymentId" value={payment.id} />
      <div className="space-y-1.5">
        <label htmlFor={`${formId}-paid-on`} className={labelClass}>
          Date paid
        </label>
        {/* Empty when no date was ever recorded: the day it was paid is
            something only the traveller knows. */}
        <input
          id={`${formId}-paid-on`}
          name="paidOn"
          type="date"
          required
          defaultValue={payment.paidOn ?? ""}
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
          {pending ? "Saving…" : "Save"}
        </button>
        <button type="button" onClick={onDone} className={secondaryButtonClass}>
          Cancel
        </button>
      </div>
    </form>
  );
}

function ChangeStatusForm({ payment, onDone }: { payment: Payment; onDone: () => void }) {
  const [state, formAction, pending] = useActionState(updatePaymentStatus, initialFormActionState);
  const formId = useId();
  const [targetStatus, setTargetStatus] = useState(payment.status);

  useEffect(() => {
    if (state.status === "success") onDone();
  }, [state, onDone]);

  // Moving between "follows its line" and "a real figure" needs the
  // figure it moves to (update_payment_status()), and neither is ever
  // filled in from the other -- both fields start empty.
  const fixedAfter = paymentAmountIsFixed({ status: targetStatus, informationState: payment.informationState });
  const needsAmount = targetStatus !== "cancelled" && fixedAfter && payment.totalAmount === null;
  const needsShare = targetStatus !== "cancelled" && !fixedAfter && payment.share === null;

  return (
    <form action={formAction} className="mt-2 space-y-2.5">
      <input type="hidden" name="paymentId" value={payment.id} />
      <div className="space-y-1.5">
        <label htmlFor={`${formId}-status`} className={labelClass}>
          New status
        </label>
        <select
          id={`${formId}-status`}
          name="status"
          value={targetStatus}
          onChange={(event) => setTargetStatus(event.target.value as Payment["status"])}
          className={inputClass}
        >
          {/* "Paid" only through Record payment, which asks what was
              actually paid -- offered here only to keep a paid payment's
              current status selectable. */}
          {Object.entries(STATUS_LABELS)
            .filter(([value]) => value !== "paid" || payment.status === "paid")
            .map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
        </select>
        {payment.status !== "paid" && (
          <p className="text-xs text-zinc-500 dark:text-zinc-400">
            To mark it paid, use Record payment: it asks what was actually paid.
          </p>
        )}
      </div>
      {needsAmount && (
        <div className="space-y-1.5">
          <label htmlFor={`${formId}-totalAmount`} className={labelClass}>
            Amount it was booked at ({payment.currency})
          </label>
          <input
            id={`${formId}-totalAmount`}
            name="totalAmount"
            type="number"
            step="0.01"
            min="0.01"
            required
            className={inputClass}
          />
          <p className="text-xs text-zinc-500 dark:text-zinc-400">
            From here on it&apos;s this figure at every basis, no longer following its budget line.
          </p>
        </div>
      )}
      {needsShare && (
        <div className="space-y-1.5">
          <label htmlFor={`${formId}-share`} className={labelClass}>
            Share of its budget line (%)
          </label>
          <input
            id={`${formId}-share`}
            name="sharePercent"
            type="number"
            step="any"
            min="0.0001"
            max="100"
            required
            className={inputClass}
          />
          <p className="text-xs text-zinc-500 dark:text-zinc-400">
            Planned again, it follows its budget line: 100 is all of it.
          </p>
        </div>
      )}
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

function EditPaymentForm({
  payment,
  budgetLine,
  sources,
  onDone,
}: {
  payment: Payment;
  budgetLine: BudgetLine | undefined;
  sources: Source[];
  onDone: () => void;
}) {
  const [state, formAction, pending] = useActionState(updatePaymentDetails, initialFormActionState);
  const formId = useId();

  const [informationState, setInformationState] = useState<InfoState>(payment.informationState);
  const [sourceChoice, setSourceChoice] = useState(payment.sourceId ?? "");
  const [datesState, setDatesState] = useState<InfoState>(payment.datesState);
  const [datesSourceChoice, setDatesSourceChoice] = useState(payment.datesSourceId ?? "");
  const [clientError, setClientError] = useState<string | null>(null);
  const fixedAfter = paymentAmountIsFixed({ status: payment.status, informationState });

  useEffect(() => {
    if (state.status === "success") onDone();
  }, [state, onDone]);

  function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    if (confirmedNeedsSourceChosen(payment, informationState) && sourceChoice === "") {
      event.preventDefault();
      setClientError(
        settledAmountStateIsLocked(payment)
          ? "This amount is confirmed by its source until the date paid is recorded -- add the date paid before removing the source."
          : "Confirmed needs a source -- add one, or set this back to an estimate.",
      );
      return;
    }
    if (datesState === "confirmed" && datesSourceChoice === "") {
      event.preventDefault();
      setClientError("A confirmed date needs a source -- add one, or set the date back to an estimate.");
      return;
    }
    setClientError(null);
  }

  return (
    <form action={formAction} onSubmit={handleSubmit} className="mt-2 space-y-2.5">
      <input type="hidden" name="paymentId" value={payment.id} />
      <div className="space-y-1.5">
        <label htmlFor={`${formId}-description`} className={labelClass}>
          New description
        </label>
        <input
          id={`${formId}-description`}
          name="description"
          required
          defaultValue={payment.description}
          className={inputClass}
        />
      </div>
      {/* Which figure the payment stores after this edit depends on the
          information state chosen below: a real amount once confirmed (or
          already booked), a share of its line otherwise. Each field starts
          at what the row stores, or empty when it stores the other one --
          never a figure derived from a basis. */}
      {fixedAfter ? (
        <div className="grid grid-cols-2 gap-2.5">
          <div className="space-y-1.5">
            <label htmlFor={`${formId}-totalAmount`} className={labelClass}>
              New total amount
            </label>
            <input
              id={`${formId}-totalAmount`}
              name="totalAmount"
              type="number"
              step="0.01"
              min="0"
              required
              defaultValue={payment.totalAmount ?? ""}
              className={inputClass}
            />
          </div>
          <div className="space-y-1.5">
            <label htmlFor={`${formId}-currency`} className={labelClass}>
              New currency
            </label>
            <input
              id={`${formId}-currency`}
              name="currency"
              required
              defaultValue={payment.currency}
              className={inputClass}
            />
          </div>
        </div>
      ) : (
        <div className="space-y-1.5">
          {/* A share of a line is in the line's currency. */}
          <input type="hidden" name="currency" value={budgetLine?.currency ?? payment.currency} />
          <label htmlFor={`${formId}-share`} className={labelClass}>
            New share of its budget line (%)
          </label>
          <input
            id={`${formId}-share`}
            name="sharePercent"
            type="number"
            step="any"
            min="0.0001"
            max="100"
            required
            defaultValue={payment.share === null ? "" : roundPercent(payment.share * 100)}
            className={inputClass}
          />
        </div>
      )}
      <div className="grid grid-cols-2 gap-2.5">
        <div className="space-y-1.5">
          <label htmlFor={`${formId}-refundability`} className={labelClass}>
            New refundability
          </label>
          <select
            id={`${formId}-refundability`}
            name="refundability"
            defaultValue={payment.refundability}
            className={inputClass}
          >
            {Object.entries(REFUNDABILITY_LABELS).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </div>
        <div className="space-y-1.5">
          <label htmlFor={`${formId}-timingType`} className={labelClass}>
            New timing
          </label>
          <select
            id={`${formId}-timingType`}
            name="timingType"
            defaultValue={payment.timingType}
            className={inputClass}
          >
            {Object.entries(TIMING_LABELS).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </div>
      </div>
      <div className="grid grid-cols-2 gap-2.5">
        <div className="space-y-1.5">
          <label htmlFor={`${formId}-dueDate`} className={labelClass}>
            New due date
          </label>
          <input
            id={`${formId}-dueDate`}
            name="dueDate"
            type="date"
            defaultValue={payment.dueDate ?? ""}
            className={inputClass}
          />
        </div>
        <div className="space-y-1.5">
          <label htmlFor={`${formId}-cancellationDeadline`} className={labelClass}>
            New cancellation deadline
          </label>
          <input
            id={`${formId}-cancellationDeadline`}
            name="cancellationDeadline"
            type="date"
            defaultValue={payment.cancellationDeadline ?? ""}
            className={inputClass}
          />
        </div>
      </div>
      {settledAmountStateIsLocked(payment) ? (
        // Settled: what was paid is a fact. Its state isn't offered for
        // change (update_payment_details refuses too); a source can still
        // be attached below.
        <div className="space-y-1.5">
          <input type="hidden" name="informationState" value={payment.informationState} />
          <p className={labelClass}>Information state (the payment itself)</p>
          <p data-testid="payment-edit-settled-state" className="text-sm text-zinc-600 dark:text-zinc-400">
            {settledAmountStateText(payment)} -- settled, so what was paid is a fact, evidenced by its recording. You can
            still attach a source.
          </p>
        </div>
      ) : (
      <div className="space-y-1.5">
        <label htmlFor="payment-edit-information-state" className={labelClass}>
          Information state (the payment itself)
        </label>
        <select
          id="payment-edit-information-state"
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
      )}
      <SourcePicker
        name="source"
        label="Source (the payment itself)"
        sources={sources}
        required={false}
        value={sourceChoice}
        onChange={setSourceChoice}
      />

      <div className="space-y-1.5">
        <label htmlFor="payment-edit-dates-state" className={labelClass}>
          Information state (when it&apos;s due)
        </label>
        <select
          id="payment-edit-dates-state"
          name="datesState"
          value={datesState}
          onChange={(event) => setDatesState(event.target.value as InfoState)}
          className={inputClass}
        >
          {INFO_STATE_ORDER.map((value) => (
            <option key={value} value={value}>
              {INFO_STATE_LABELS[value]}
            </option>
          ))}
        </select>
      </div>
      <SourcePicker
        name="datesSource"
        label="Source (when it's due)"
        sources={sources}
        required={false}
        value={datesSourceChoice}
        onChange={setDatesSourceChoice}
      />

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

function DeletePaymentForm({
  payment,
  atBasis,
  budgetLineAutoCreated,
  otherPaymentsOnBudgetLine,
  onDone,
}: {
  payment: Payment;
  atBasis: PaymentAtBasis;
  budgetLineAutoCreated: boolean;
  otherPaymentsOnBudgetLine: number;
  onDone: () => void;
}) {
  const [state, formAction, pending] = useActionState(deletePayment, initialFormActionState);
  const formId = useId();

  const budgetLineNote =
    budgetLineAutoCreated && otherPaymentsOnBudgetLine === 0
      ? "Its budget line will be deleted too, since nothing else uses it."
      : "Its budget line will stay either way.";

  return (
    <form action={formAction} className="mt-2 space-y-2.5">
      <input type="hidden" name="paymentId" value={payment.id} />
      <p className="text-sm">
        Delete {formatAmount(atBasis.amount, payment.currency)} ({payment.description})?{" "}
        {budgetLineNote}
      </p>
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
