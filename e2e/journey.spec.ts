import { readFileSync } from "node:fs";

import { expect, test, type Page } from "@playwright/test";

import { getLatestMagicLink } from "./mailpit";

function parseUsd(text: string): number {
  return Number(text.replace(/[^0-9.-]/g, ""));
}

// The Payments page lists every row with the same "Change status" /
// "Edit" / "Delete" labels -- this scopes to the one Card whose text
// includes the given payment's description, the same way a person
// would find it by eye.
function paymentRow(page: Page, description: string) {
  return page.locator("div.rounded-xl").filter({ hasText: description });
}

// e2e-tests.yml creates this exact user via Supabase's admin API before
// the suite runs -- login requires shouldCreateUser: false, so it must
// already exist. One continuous test, not several, covering every
// Phase 5 PR's write path in order as each one lands: the PKCE session
// cookie set during login has to carry through every later step, which
// only holds if it's all the same Playwright page/context, and starting
// fresh each time would mean re-doing the bootstrap flow just to get
// back to a usable state.
const TEST_EMAIL = process.env.E2E_TEST_EMAIL ?? "e2e-test@example.com";

// /budget-lines always renders both AddBudgetLineForm and AddFxRateForm
// at once -- each has its own "Currency" label, so every lookup below
// is scoped to one form or the other rather than relying on there being
// only one match.
function budgetLineAddForm(page: Page) {
  return page.locator("form").filter({ has: page.getByRole("button", { name: "Add budget line", exact: true }) });
}

function fxRateAddForm(page: Page) {
  return page.locator("form").filter({ hasText: "Add an FX rate" });
}

// Same reasoning as paymentRow() above: scopes to the one Card whose
// text includes the given budget line's own description.
// visible: true -- after a client-side navigation this Next.js version
// keeps the previous page mounted but hidden (see the Scenario Overview
// step below), and Overview's own cards can name the same budget line:
// the list under One pot per payment names each deadline's payments.
function budgetLineRow(page: Page, description: string) {
  return page.locator("div.rounded-xl").filter({ hasText: description }).filter({ visible: true });
}

// A missing-rate row names its currency and which kind it's missing --
// scoping by the kind's own label text is enough since this suite only
// ever has one non-USD currency in play at a time.
function missingRateRow(page: Page, rateKindLabel: string) {
  return page.locator("li").filter({ hasText: rateKindLabel });
}

// /scenarios lists each scenario's event by name, and the Add
// forms' event pickers list every event too -- so a card
// is found inside its own section, never page-wide by text alone.
function scenariosSection(page: Page, heading: "Travel window" | "Scenarios" | "Events") {
  return page.locator("section").filter({ has: page.getByRole("heading", { name: heading, exact: true }) });
}

function scenarioCard(page: Page, name: string) {
  return scenariosSection(page, "Scenarios").locator("div.rounded-xl").filter({ hasText: name });
}

function eventCard(page: Page, name: string) {
  return scenariosSection(page, "Events").locator("div.rounded-xl").filter({ hasText: name });
}

// Scoped inside their own list's data-testid, not just by text: the
// Itinerary card above them (checks, and the generated night-by-night
// strip) names the same locations and movements, so a page-wide
// div.rounded-xl text filter resolves to several ancestors at once.
function stayRow(page: Page, location: string) {
  return page.getByTestId("stays-list").locator("div.rounded-xl").filter({ hasText: location });
}

function movementRow(page: Page, label: string) {
  return page.getByTestId("movements-list").locator("div.rounded-xl").filter({ hasText: label });
}

function activityRow(page: Page, name: string) {
  return page.getByTestId("activities-list").locator("div.rounded-xl").filter({ hasText: name });
}

function locationRow(page: Page, name: string) {
  return page.getByTestId("locations-list").locator("div.rounded-xl").filter({ hasText: name });
}

function flightOptionCard(page: Page, label: string) {
  return page.getByTestId("flight-option-card").filter({ has: page.getByText(label, { exact: true }) });
}

function accommodationOptionCard(page: Page, label: string) {
  return page.getByTestId("accommodation-option-card").filter({ has: page.getByText(label, { exact: true }) });
}

// /import/[batch] numbers each proposal "Item n" -- found by that exact
// label, since an item's own text (a scenario's name, say) also shows up
// in every later item that references it.
function proposalCard(page: Page, n: number) {
  return page.getByTestId("proposal-item").filter({ has: page.getByText(`Item ${n}`, { exact: true }) });
}

test("the full first-run journey, starting from a signed-out, empty account", async ({ page }) => {
  // One long journey on purpose (each step builds on the last), so it
  // gets more than Playwright's default 30 s for the whole test. Phase
  // 6.5b added more steps (a location round-trip, an extra proposal
  // item) than the previous budget had headroom for. Phase 6.8 added a
  // dozen more page navigations (the banner/marker checks, and the
  // pending-then-confirmed-again round trip) than 180 s had left. Phase
  // 6.10 added the second-trip and trip-import steps at the end.
  test.setTimeout(360_000);

  await test.step("log in via the magic link", async () => {
    await page.goto("/login");
    await page.getByLabel("Email").fill(TEST_EMAIL);
    await page.getByRole("button", { name: /email me a login link/i }).click();
    await expect(page.getByRole("status")).toContainText(TEST_EMAIL);

    const link = await getLatestMagicLink(TEST_EMAIL);
    await page.goto(link);
    await expect(page).toHaveURL("/");
  });

  await test.step("switch the theme with the header toggle", async () => {
    await expect(page.getByRole("radio", { name: "System", exact: true })).toHaveAttribute("aria-checked", "true");

    await page.getByRole("radio", { name: "Dark", exact: true }).click();
    await expect(page.locator("html")).toHaveClass(/dark/);
    expect(await page.evaluate(() => localStorage.getItem("theme"))).toBe("dark");

    // No flash of the wrong theme: the choice survives a reload because
    // the inline head script (not a useEffect) applies it before paint.
    await page.reload();
    await expect(page.locator("html")).toHaveClass(/dark/);

    await page.getByRole("radio", { name: "Light", exact: true }).click();
    await expect(page.locator("html")).not.toHaveClass(/dark/);
    expect(await page.evaluate(() => localStorage.getItem("theme"))).toBe("light");

    // System follows the OS preference live, not just at load.
    await page.getByRole("radio", { name: "System", exact: true }).click();
    await page.emulateMedia({ colorScheme: "dark" });
    await expect(page.locator("html")).toHaveClass(/dark/);
    await page.emulateMedia({ colorScheme: "light" });
    await expect(page.locator("html")).not.toHaveClass(/dark/);
  });

  await test.step("create a trip from the empty state", async () => {
    await expect(page.getByText("Start your trip")).toBeVisible();
    await page.getByLabel("Trip name").fill("Thornmere 2029");
    await page.getByRole("button", { name: "Create trip", exact: true }).click();
    await expect(page.getByText("Add an event")).toBeVisible();
  });

  await test.step("add an event", async () => {
    await page.getByLabel("Name").fill("Thornmere International Choir Festival");
    await page.getByLabel("City").fill("Thornmere");
    await page.getByLabel("Country").fill("United Kingdom");
    await page.getByLabel("Official event dates: first day").fill("2029-11-06");
    await page.getByLabel("Official event dates: final day").fill("2029-11-11");
    await page.getByLabel("Time zone").fill("Europe/London");
    await page.getByRole("button", { name: "Add event", exact: true }).click();
    await expect(page.getByText("Create a scenario")).toBeVisible();
  });

  await test.step("create a scenario and reach the dashboard", async () => {
    await page.getByLabel("Name").fill("Thornmere 2029");
    await page.getByRole("button", { name: "Create scenario", exact: true }).click();
    await expect(page.getByText("Required each payday")).toBeVisible();
  });

  const availableBalance = page.getByTestId("available-balance");
  const requiredMonthlySaving = page.getByTestId("required-monthly-saving");

  await test.step("add a payment and watch required each payday rise", async () => {
    await expect(requiredMonthlySaving).toHaveText("$0");

    await page.goto("/payments");
    await page.getByLabel("Description").fill("Registration fee");
    // Nothing established any of these yet, so the form claims none of
    // them: no category (A is Event fees), no currency, timing unknown.
    await expect(page.getByLabel("Budget category")).toHaveValue("");
    await expect(page.getByLabel("Currency", { exact: true })).toHaveValue("");
    await expect(page.getByLabel("Timing")).toHaveValue("unknown");
    await page.getByLabel("Budget category").selectOption("A");
    await page.getByLabel("Amount").fill("300");
    await page.getByLabel("Currency", { exact: true }).fill("USD");
    // Nothing established it yet, so the form doesn't claim it.
    await expect(page.getByLabel("Refundability")).toHaveValue("unknown");
    await page.getByLabel("Refundability").selectOption("refundable");
    await page.getByLabel("Timing").selectOption("due_on_date");
    await page.getByLabel("Due date (optional)").fill("2027-02-01");
    await page.getByRole("button", { name: "Add payment", exact: true }).click();
    // exact: true -- a substring match would also hit the budget-line
    // picker's new option for this same line ("Registration fee (A) —
    // $300.00"), now that it exists to be picked for a later payment.
    await expect(page.getByText("Registration fee", { exact: true })).toBeVisible();

    await page.goto("/");
    const required = parseUsd(await requiredMonthlySaving.innerText());
    expect(required).toBeGreaterThan(0);

    // The tiles beside it: the $300 line plus the 10% contingency is
    // all still to pay. Nothing set aside covers the first deadline
    // (1 February is saved for by the 31 January payday), but paydays
    // are still to come before it, so it's what's left to save, not red.
    await expect(page.getByTestId("still-to-pay")).toHaveText("$330");
    await expect(page.getByTestId("paid-of-trip-cost")).toHaveText("$0 paid of $330 · 0%");
    await expect(page.getByTestId("kpi-set-aside")).toHaveText("$0 set aside");
    // Nothing set aside yet: short by all of it -- a position, said in
    // amber, never red.
    await expect(page.getByTestId("still-to-pay-position")).toHaveText("$330 short");
    await expect(page.getByTestId("still-to-pay-difference")).toHaveCount(0);
    await expect(page.getByTestId("next-deadline-amount")).toHaveText("$300");
    await expect(page.getByTestId("kpi-next-deadline")).toContainText("Jan 31, 2027");
    await expect(page.getByTestId("next-deadline-cover")).toHaveText(/^\$300 to save before then, \d+ paydays? left$/);
    await expect(page.getByTestId("kpi-next-deadline")).not.toHaveClass(/border-red/);

    // What the plan still doesn't know: no travel legs, no savings yet.
    await expect(page.locator('[data-testid="plan-unknown"][data-id="no_movements"]')).toContainText(
      "No travel legs recorded",
    );
    await expect(page.locator('[data-testid="plan-unknown"][data-id="no_savings"]')).toContainText("No savings recorded");
  });

  await test.step("record a savings entry, and watch required each payday drop", async () => {
    const requiredBefore = parseUsd(await requiredMonthlySaving.innerText());

    await expect(availableBalance).toHaveText("$0");
    await page.getByLabel("Amount (USD)").fill("100");
    // exact: true -- now that a payment exists, the Savings schedule
    // chart renders a real legend (empty before), and Recharts' own
    // "<series name> legend icon" aria-label on its SVG icon is a
    // case-insensitive substring match for plain "Date" otherwise.
    await page.getByLabel("Date", { exact: true }).fill("2026-01-01");
    await page.getByLabel("Note (optional)").fill("First savings");
    await page.getByRole("button", { name: "Record", exact: true }).click();
    await expect(availableBalance).toHaveText("$100");
    await expect(page.getByTestId("kpi-set-aside")).toHaveText("$100 set aside");
    await expect(page.getByTestId("still-to-pay-position")).toHaveText("$230 short");
    await expect(page.getByTestId("next-deadline-cover")).toHaveText(/^\$200 to save before then/);
    // Recorded now, so it's no longer something the plan doesn't know.
    await expect(page.locator('[data-testid="plan-unknown"][data-id="no_savings"]')).toHaveCount(0);
    await expect(page.locator('[data-testid="plan-unknown"][data-id="no_movements"]')).toHaveCount(1);

    const requiredAfter = parseUsd(await requiredMonthlySaving.innerText());
    expect(requiredAfter).toBeLessThan(requiredBefore);
  });

  await test.step("edit the entry with a reason", async () => {
    await page.getByRole("button", { name: "Edit", exact: true }).click();
    await page.getByLabel("New amount (USD)").fill("150");
    await page.getByLabel("Reason for this change").fill("Added more than I first recorded");
    await page.getByRole("button", { name: "Save", exact: true }).click();
    await expect(availableBalance).toHaveText("$150");
  });

  // Regression check: a save that changes nothing visible (same
  // amount, date and note) must still return the row to view mode --
  // it previously got stuck showing the edit form forever, since
  // nothing about the row's own props ever changed to signal success.
  await test.step("edit again with unchanged values and still returns to view mode", async () => {
    await page.getByRole("button", { name: "Edit", exact: true }).click();
    await page.getByLabel("Reason for this change").fill("No change, just confirming this still works");
    await page.getByRole("button", { name: "Save", exact: true }).click();
    await expect(page.getByRole("button", { name: "Delete", exact: true })).toBeVisible();
    await expect(availableBalance).toHaveText("$150");
  });

  await test.step("delete the entry with a reason", async () => {
    await page.getByRole("button", { name: "Delete", exact: true }).click();
    await page.getByLabel("Reason for deleting this").fill("Testing deletion");
    await page.getByRole("button", { name: "Delete", exact: true }).click();
    await expect(page.getByText("No savings recorded yet.")).toBeVisible();
    await expect(availableBalance).toHaveText("$0");
  });

  await test.step("delete a budget line together with its payment, after naming it", async () => {
    await page.goto("/payments");
    await page.getByLabel("Description").fill("Throwaway taxi");
    await page.getByLabel("Budget category").selectOption("D");
    await page.getByLabel("Amount").fill("30");
    await page.getByLabel("Currency", { exact: true }).fill("USD");
    await page.getByLabel("Refundability").selectOption("unknown");
    await page.getByLabel("Timing").selectOption("unknown");
    await page.getByRole("button", { name: "Add payment", exact: true }).click();
    await expect(page.getByText("Throwaway taxi", { exact: true })).toBeVisible();

    await page.goto("/budget-lines");
    const line = budgetLineRow(page, "Throwaway taxi");
    await line.getByRole("button", { name: "Delete", exact: true }).click();

    // Named, with neither answer chosen for me.
    const offer = line.getByTestId("delete-line-payments");
    await expect(offer).toContainText("This line has 1 payment:");
    await expect(offer).toContainText("Throwaway taxi —");
    await expect(line.getByLabel("Delete it with the line")).not.toBeChecked();
    await expect(line.getByLabel("Keep it (nothing is deleted)")).not.toBeChecked();

    await line.getByLabel("Delete it with the line").check();
    await line.getByLabel("Reason for deleting this").fill("Booked by mistake");
    await line.getByRole("button", { name: "Delete", exact: true }).click();
    await expect(budgetLineRow(page, "Throwaway taxi")).toHaveCount(0);

    await page.goto("/payments");
    await expect(page.getByText("Throwaway taxi", { exact: true })).toHaveCount(0);
  });

  await test.step("add a non-refundable payment and commit it directly", async () => {
    await page.goto("/payments");
    await page.getByLabel("Description").fill("Accommodation deposit");
    await page.getByLabel("Budget category").selectOption("C");
    await page.getByLabel("Amount").fill("200");
    await page.getByLabel("Currency", { exact: true }).fill("USD");
    await page.getByLabel("Refundability").selectOption("non_refundable");
    await page.getByLabel("Timing").selectOption("due_on_date");
    await page.getByLabel("Due date (optional)").fill("2027-03-01");
    await page.getByRole("button", { name: "Add payment", exact: true }).click();
    // exact: true -- same reason as "Registration fee" above: a
    // substring match would also hit this line's own new option in
    // the budget-line picker.
    await expect(page.getByText("Accommodation deposit", { exact: true })).toBeVisible();

    const row = paymentRow(page, "Accommodation deposit");
    await row.getByRole("button", { name: "Change status", exact: true }).click();
    await row.getByLabel("New status").selectOption("committed");
    // A planned payment stores a share of its line, not an amount, so
    // committing it asks what it was actually booked at -- empty, never
    // pre-filled from a basis.
    await expect(row.getByLabel("Amount it was booked at (USD)")).toHaveValue("");
    await row.getByLabel("Amount it was booked at (USD)").fill("200");
    await row.getByLabel("Reason for this change").fill("Committing the deposit");
    await row.getByRole("button", { name: "Save", exact: true }).click();

    // The summary's own test id, not a bare text match: while the status
    // form is still settling, a <select>'s own <option value="committed">
    // also matches "Committed" -- a bare substring is ambiguous between
    // that (always reported "hidden" by Playwright, select or not) and
    // the row's real summary text, and intermittently fails strict mode.
    await expect(row.getByTestId("payment-status-summary")).toContainText("Committed");
  });

  const tripCostRangeTarget = page.getByTestId("trip-cost-range-target");

  await test.step("add a non-USD budget line and see the missing-rate caveat", async () => {
    await page.goto("/");
    const targetBefore = parseUsd(await tripCostRangeTarget.innerText());

    await page.goto("/budget-lines");
    const addForm = budgetLineAddForm(page);
    await addForm.getByLabel("Description").fill("Flight deposit");
    await addForm.getByLabel("Budget category").selectOption("B");
    await addForm.getByLabel("Minimum").fill("90");
    await addForm.getByLabel("Target").fill("100");
    await addForm.getByLabel("Conservative").fill("120");
    await addForm.getByLabel("Currency").fill("EUR");
    await addForm.getByLabel("Confidence", { exact: true }).selectOption("low");
    await addForm.getByRole("button", { name: "Add budget line", exact: true }).click();

    await expect(budgetLineRow(page, "Flight deposit")).toBeVisible();
    await expect(budgetLineRow(page, "Flight deposit").getByText("Confidence: Low")).toBeVisible();
    // create_payment's auto-created line was never assessed -- null
    // shows as such, never as a silent "Low".
    await expect(budgetLineRow(page, "Registration fee").getByText("Confidence: Not assessed")).toBeVisible();
    await expect(missingRateRow(page, "Planning (base)")).toBeVisible();
    await expect(missingRateRow(page, "Planning (conservative)")).toBeVisible();

    // Excluded from the cost range while its rate is missing -- adding
    // the line alone must not move the figure yet.
    await page.goto("/");
    const targetStillExcluded = parseUsd(await tripCostRangeTarget.innerText());
    expect(targetStillExcluded).toBe(targetBefore);
  });

  await test.step("add the matching FX rates and watch the caveat clear and the cost range change", async () => {
    await page.goto("/");
    const targetWhileMissing = parseUsd(await tripCostRangeTarget.innerText());

    await page.goto("/budget-lines");
    for (const [index, kindLabel] of ["Planning (base)", "Planning (conservative)"].entries()) {
      await missingRateRow(page, kindLabel).getByRole("button", { name: "Add this rate", exact: true }).click();

      const fxForm = fxRateAddForm(page);
      await fxForm.getByLabel("Rate to USD").fill("1.1");
      // exact: true -- with no sources yet the new-source fields are
      // already showing, and "Observation date" is a case-insensitive
      // substring match for plain "Date" otherwise.
      await fxForm.getByLabel("Date", { exact: true }).fill("2024-01-01");
      // The new-source fields are found by their own visible label
      // ("Provider"), not their full accessible name ("Source Provider"):
      // Playwright's getByLabel matches each aria-labelledby element on
      // its own rather than joining them. This form only has one
      // SourcePicker, so the bare label is unambiguous here.
      if (index === 0) {
        // Regression check: no source exists yet on this account, so the
        // new-source fields must already be showing, with no selectOption
        // first. selectOption("__new__") would hide the bug -- Playwright
        // fires a change event even when the value doesn't change, while
        // a real browser doesn't, and "Add a new source…" used to be the
        // option the browser already showed as selected.
        await expect(fxForm.getByLabel("Provider", { exact: true })).toBeVisible();
        await expect(fxForm.getByLabel("Tier", { exact: true })).toBeVisible();
        await expect(fxForm.getByLabel("URL (optional)", { exact: true })).toBeVisible();
        await expect(fxForm.getByLabel("Observation date", { exact: true })).toBeVisible();
        await expect(fxForm.getByLabel("From", { exact: true })).toBeVisible();
        await expect(fxForm.getByLabel("To", { exact: true })).toBeVisible();
        // What a screen reader actually hears: the picker's label joined
        // with the field's, so two pickers in one form stay distinct.
        await expect(fxForm.getByRole("textbox", { name: "Source Provider", exact: true })).toBeVisible();
        // Visible labels, not just accessible names -- the three date
        // inputs used to render side by side with nothing on screen to
        // tell the observation date from the applicable period.
        for (const text of ["Provider", "Tier", "URL (optional)", "Observation date", "Applicable period (optional)"]) {
          await expect(fxForm.getByText(text, { exact: true })).toBeVisible();
        }
      } else {
        // The first iteration's source now exists, so the picker starts
        // on its "Choose a source" placeholder and picking "Add a new
        // source…" is a real change.
        await expect(fxForm.getByLabel("Provider", { exact: true })).toHaveCount(0);
        await fxForm.getByLabel("Source", { exact: true }).selectOption("__new__");
      }
      await fxForm.getByLabel("Provider", { exact: true }).fill("Fictional FX source");
      await fxForm.getByLabel("Tier", { exact: true }).selectOption("6");
      await fxForm.getByLabel("Observation date", { exact: true }).fill("2024-01-01");
      await fxForm.getByRole("button", { name: "Add rate", exact: true }).click();

      await expect(missingRateRow(page, kindLabel)).toHaveCount(0);
    }

    await expect(page.getByText("Missing rates")).not.toBeVisible();

    await page.goto("/");
    const targetAfter = parseUsd(await tripCostRangeTarget.innerText());
    expect(targetAfter).toBeGreaterThan(targetWhileMissing);
  });

  await test.step("edit the budget line with a reason", async () => {
    await page.goto("/budget-lines");
    const row = budgetLineRow(page, "Flight deposit");

    await row.getByRole("button", { name: "Edit", exact: true }).click();
    // Stays within min (90) <= target <= conservative (120) --
    // budget_lines_amount_order is enforced client-side too (see
    // amountsInOrder in budget-line-write-ui.tsx), so a save that broke
    // it would never even reach the server to prove anything.
    await row.getByLabel("New target").fill("110");
    await row.getByLabel("Reason for this change").fill("Flight price went up");
    await row.getByRole("button", { name: "Save", exact: true }).click();

    await expect(row.getByText("€110.00")).toBeVisible();
  });

  await test.step("change the budget line's confidence with a reason", async () => {
    const row = budgetLineRow(page, "Flight deposit");

    await row.getByRole("button", { name: "Edit", exact: true }).click();
    await expect(row.getByLabel("New confidence")).toHaveValue("low");
    await row.getByLabel("New confidence").selectOption("medium");
    await row.getByLabel("Reason for this change").fill("Several current fare observations now");
    await row.getByRole("button", { name: "Save", exact: true }).click();

    await expect(row.getByText("Confidence: Medium")).toBeVisible();
    // Confidence is its own field -- changing it leaves the
    // information state exactly where it was.
    await expect(row.getByText("Estimate · Confidence: Medium")).toBeVisible();
  });

  await test.step("switch the basis to Minimum: the figures drop to the observed floor, with a note", async () => {
    // Flight deposit is now 90 / 110 / 120 EUR with no payment of its
    // own, so the departure pot -- the one it's assumed due at, since it
    // has no due date of its own -- totals smaller at the minimum.
    const departurePotAmount = async () => {
      const pot = page.getByTestId("deadline-pot").filter({ hasText: "Flight deposit" });
      return parseUsd(await pot.locator("p.shrink-0").innerText());
    };

    await page.goto("/");
    await expect(page.getByTestId("minimum-basis-note")).toHaveCount(0);
    const targetSaving = parseUsd(await requiredMonthlySaving.innerText());
    const targetDeparturePot = await departurePotAmount();

    await page.getByRole("link", { name: "Minimum", exact: true }).click();
    await expect(page).toHaveURL(/[?&]basis=minimum/);
    await expect(page.getByText("Required each payday (minimum)")).toBeVisible();
    await expect(page.getByTestId("minimum-basis-note")).toHaveText(/not a savings plan/);
    // The cost band marks where this basis sits: its left end. Target
    // keeps its own labelled tick, without the marker.
    await expect(page.getByTestId("cost-band-min")).toContainText("you are here");
    await expect(page.getByTestId("cost-band-target")).not.toContainText("you are here");
    await expect(page.getByTestId("cost-band-here")).toHaveCount(1);
    expect(await departurePotAmount()).toBeLessThan(targetDeparturePot);
    // The headline is the tightest deadline's rate, which here is the
    // 1 March payments (identical at every basis) -- so it may not
    // move, but it can never be higher than at target.
    expect(parseUsd(await requiredMonthlySaving.innerText())).toBeLessThanOrEqual(targetSaving);
    await expect(page.getByRole("link", { name: "Minimum", exact: true })).toHaveAttribute("aria-current", "page");

    // Carried along by the nav, like target and conservative.
    await expect(page.getByRole("link", { name: "Budget", exact: true })).toHaveAttribute("href", /[?&]basis=minimum/);

    // Back to Target: the planning figure, and the note goes away.
    await page.getByRole("link", { name: "Target", exact: true }).click();
    await expect(page).toHaveURL(/[?&]basis=target/);
    await expect(page.getByTestId("minimum-basis-note")).toHaveCount(0);
    // Target selected: one label on its tick, not two stacked there.
    await expect(page.getByTestId("cost-band-target")).toContainText("you are here");
    await expect(page.getByTestId("cost-band-here")).toHaveCount(1);
    expect(parseUsd(await requiredMonthlySaving.innerText())).toBe(targetSaving);
    expect(await departurePotAmount()).toBe(targetDeparturePot);

    // Leave the page where this step found it: the budget line steps
    // around this one work on /budget-lines without navigating.
    await page.goto("/budget-lines");
  });

  await test.step("try \"confirmed\" with no source and see it refused", async () => {
    const row = budgetLineRow(page, "Flight deposit");

    await row.getByRole("button", { name: "Edit", exact: true }).click();
    await row.getByLabel("New information state").selectOption("confirmed");
    await row.getByLabel("Reason for this change").fill("Trying to confirm with no source");
    await row.getByRole("button", { name: "Save", exact: true }).click();

    await expect(row.getByText("Confirmed needs a source")).toBeVisible();
    // Refused client-side -- the row is still showing the edit form,
    // never submitted, so the line itself is unchanged.
    await expect(row.getByRole("button", { name: "Save", exact: true })).toBeVisible();
  });

  const FIRST_EVENT = "Thornmere International Choir Festival";
  const DATELESS_EVENT = "Global Choir Festival (host TBA)";
  let firstScenarioId = "";
  let datelessScenarioId = "";

  await test.step("open /scenarios from the Manage scenarios link", async () => {
    await page.goto("/");
    firstScenarioId = new URL(
      (await page.getByRole("link", { name: "Manage scenarios" }).getAttribute("href"))!,
      "http://x",
    ).searchParams.get("scenario")!;
    await page.getByRole("link", { name: "Manage scenarios" }).click();
    await expect(page).toHaveURL(/\/scenarios\?trip=.*&scenario=/);
    await expect(scenarioCard(page, "Thornmere 2029").getByText("Selected")).toBeVisible();
  });

  await test.step("add a second event with no city and no dates", async () => {
    const form = page.locator("form").filter({ has: page.getByRole("button", { name: "Add event", exact: true }) });
    await form.getByLabel("Name").fill(DATELESS_EVENT);
    await form.getByRole("button", { name: "Add event", exact: true }).click();

    const card = eventCard(page, DATELESS_EVENT);
    await expect(card.getByText("Event dates not announced yet")).toBeVisible();
    await expect(card.getByText("Host city not announced yet")).toBeVisible();
    await expect(card.getByText("Not used by any scenario")).toBeVisible();
  });

  await test.step("create a scenario for it and switch to it", async () => {
    const form = page.locator("form").filter({ has: page.getByRole("button", { name: "Create scenario", exact: true }) });
    await form.getByLabel("Name").fill("Host TBA scenario");
    await form.getByLabel("Event").selectOption({ label: DATELESS_EVENT });
    await form.getByRole("button", { name: "Create scenario", exact: true }).click();

    await expect(eventCard(page, DATELESS_EVENT).getByText("Used by: Host TBA scenario")).toBeVisible();

    await scenarioCard(page, "Host TBA scenario").getByRole("link", { name: "Switch to" }).click();
    await expect(page).toHaveURL(/\/\?.*[?&]scenario=/);
    datelessScenarioId = new URL(page.url()).searchParams.get("scenario")!;
    expect(datelessScenarioId).not.toBe(firstScenarioId);
  });

  await test.step("with no event dates, say so instead of showing $0", async () => {
    await expect(page.getByTestId("no-savings-requirement")).toContainText(
      "No departure date or event dates yet, so there's no savings requirement to compute.",
    );
    await expect(page.getByTestId("required-monthly-saving")).toHaveCount(0);
  });

  await test.step("with a second scenario, By deadline adds the One pot per payment chart drawn for both scenarios", async () => {
    const savingsToggle = page.getByRole("navigation", { name: "How to show savings" });
    await expect(savingsToggle.getByRole("link", { name: "By deadline" })).toHaveAttribute("aria-current", "page");
    const items = page.getByTestId("one-pot-per-payment-comparison").getByTestId("scenario-comparison-legend-item");
    await expect(items).toHaveCount(2);
    const viewed = items.filter({ hasText: "Host TBA scenario" });
    await expect(viewed).toContainText("(this scenario)");
    await expect(viewed).toContainText("no line: no departure date to save toward");
    await expect(items.filter({ hasText: "Thornmere 2029" })).not.toContainText("(this scenario)");
    await expect(page.getByTestId("scenario-comparison")).toHaveCount(0);
  });

  await test.step("Running total swaps in the matched pair, and the choice survives a nav round trip", async () => {
    const savingsToggle = page.getByRole("navigation", { name: "How to show savings" });
    await savingsToggle.getByRole("link", { name: "Running total" }).click();
    await expect(page).toHaveURL(/[?&]savings=running-total/);
    await expect(page.getByTestId("scenario-comparison").getByTestId("scenario-comparison-legend-item")).toHaveCount(2);
    await expect(page.getByTestId("one-pot-per-payment-comparison")).toHaveCount(0);

    // Out through the nav and back: the view must still be Running total.
    const nav = page.getByRole("navigation", { name: "Main" });
    await expect(nav.getByRole("link", { name: "Budget" })).toHaveAttribute("href", /savings=running-total/);
    await nav.getByRole("link", { name: "Budget" }).click();
    await expect(page).toHaveURL(/\/budget-lines\?.*savings=running-total/);
    await nav.getByRole("link", { name: "Overview" }).click();
    await expect(
      page.getByRole("navigation", { name: "How to show savings" }).getByRole("link", { name: "Running total" }),
    ).toHaveAttribute("aria-current", "page");

    // Back to the default, so the steps below see the page as before.
    await page.getByRole("navigation", { name: "How to show savings" }).getByRole("link", { name: "By deadline" }).click();
    await expect(page).not.toHaveURL(/savings=/);
  });

  await test.step("the selection survives a nav click", async () => {
    const budgetLink = page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Budget" });
    // Also waits for the nav to hydrate: its prerendered fallback has
    // no query, and clicking that one would drop the selection.
    await expect(budgetLink).toHaveAttribute("href", new RegExp(`scenario=${datelessScenarioId}`));
    await budgetLink.click();
    await expect(page).toHaveURL(new RegExp(`/budget-lines\\?.*[?&]scenario=${datelessScenarioId}`));
  });

  await test.step("add a budget line to the new scenario; it doesn't appear in the first one", async () => {
    const addForm = budgetLineAddForm(page);
    await addForm.getByLabel("Description").fill("Host TBA registration");
    await addForm.getByLabel("Budget category").selectOption("A");
    await addForm.getByLabel("Minimum").fill("200");
    await addForm.getByLabel("Target").fill("250");
    await addForm.getByLabel("Conservative").fill("300");
    await addForm.getByLabel("Currency").fill("USD");
    await addForm.getByRole("button", { name: "Add budget line", exact: true }).click();
    await expect(budgetLineRow(page, "Host TBA registration")).toBeVisible();

    await page.getByRole("link", { name: "Thornmere 2029", exact: true }).click();
    await expect(page).toHaveURL(new RegExp(`scenario=${firstScenarioId}`));
    await expect(budgetLineRow(page, "Flight deposit")).toBeVisible();
    await expect(budgetLineRow(page, "Host TBA registration")).toHaveCount(0);
  });

  await test.step("with no event dates, Payments says it can't split instead of bucketing silently", async () => {
    await page.goto(`/payments?scenario=${datelessScenarioId}`);
    await page.getByLabel("Description").fill("Host TBA deposit");
    await page.getByLabel("Budget category").selectOption("A");
    await page.getByLabel("Amount").fill("50");
    await page.getByLabel("Currency", { exact: true }).fill("USD");
    await page.getByLabel("Refundability").selectOption("refundable");
    await page.getByRole("button", { name: "Add payment", exact: true }).click();
    await expect(page.getByText("Host TBA deposit", { exact: true })).toBeVisible();

    await expect(page.getByTestId("no-payment-split")).toContainText("No departure date or event dates yet");
    await expect(page.getByRole("heading", { name: "Still to pay" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Due before you leave" })).toHaveCount(0);
  });

  await test.step("a settled payment stays listed, under Paid, at what was actually paid", async () => {
    const row = paymentRow(page, "Host TBA deposit");
    await row.getByRole("button", { name: "Record payment", exact: true }).click();
    await row.getByLabel("Amount paid").fill("45");
    // Defaults to today, and can be changed to the day the money moved.
    await expect(row.getByLabel("Date paid")).not.toHaveValue("");
    await row.getByLabel("Date paid").fill("2026-11-30");
    // No money set aside is recorded for this trip (its only entry was
    // deleted above), so there is no pot it could have come from: the
    // form doesn't ask.
    await expect(row.getByText("Where did this money come from?")).toHaveCount(0);
    await row.getByLabel(/This settles the payment/).check();
    // Its line's only payment, so settling it can finish the line too --
    // a second statement, never ticked for the traveller.
    await expect(row.getByLabel(/This also finishes its budget line/)).not.toBeChecked();
    await row.getByLabel(/This also finishes its budget line/).check();
    await row.getByLabel("Reason for this change").fill("Paid the deposit in full");
    await row.getByRole("button", { name: "Record", exact: true }).click();

    await expect(page.getByRole("heading", { name: "Paid", exact: true })).toBeVisible();
    const done = page.getByRole("region", { name: "Paid" });
    await expect(done.getByTestId("payment-paid-record")).toContainText("$45.00 paid of $45.00, paid on Nov 30, 2026");
    // Never filed under a heading saying when it's due.
    await expect(page.getByRole("region", { name: "Still to pay" }).getByText("Host TBA deposit")).toHaveCount(0);
    await expect(paymentRow(page, "Host TBA deposit").getByTestId("payment-status-summary")).not.toContainText("Due on");
    // Settled: what was paid is a fact, confirmed by the recording itself.
    await expect(paymentRow(page, "Host TBA deposit").getByTestId("payment-status-summary")).toContainText(
      "Paid · Confirmed",
    );

    // The line closed on the day the money moved, and takes no new
    // payments: it's gone from the add-payment picker.
    await expect(page.getByLabel("Budget line").locator("option", { hasText: "Host TBA deposit" })).toHaveCount(0);
    await page.goto(`/budget-lines?scenario=${datelessScenarioId}`);
    await expect(budgetLineRow(page, "Host TBA deposit").getByTestId("budget-line-closed")).toContainText(
      "Closed on Nov 30, 2026",
    );
  });

  await test.step("the Scenario Overview names the event's unpublished dates, with a marker on the figure that rests on them", async () => {
    // No travel window set yet, so the departure date the savings plan
    // uses fell back to the event's own (still pending) first day --
    // one merged statement (build-unconfirmed-date-facts.ts), not two.
    await page.goto(`/scenario?scenario=${firstScenarioId}`);
    const banner = page.getByTestId("unconfirmed-dates-banner");
    await expect(banner).toContainText(FIRST_EVENT);
    await expect(banner).toContainText("are not published");
    // The bad example from phase-6.8-provisional-dates.md itself --
    // this must name the fact, never say this.
    await expect(banner).not.toContainText("some values are provisional");

    await expect(
      page.getByTestId("scenario-required-saving").getByTestId("unconfirmed-date-marker"),
    ).toBeVisible();
  });

  await test.step("attempting to confirm the event's dates without a source is refused", async () => {
    await page.goto(`/scenarios?scenario=${firstScenarioId}`);
    const card = eventCard(page, FIRST_EVENT);

    await card.getByRole("button", { name: "Edit", exact: true }).click();
    await card.getByLabel("Information state (event dates)").selectOption("confirmed");
    await card.getByLabel("Reason for this change").fill("Trying to confirm with no source");
    await card.getByRole("button", { name: "Save", exact: true }).click();

    await expect(card.getByText("A confirmed date needs a source")).toBeVisible();
    // Refused client-side -- still showing the edit form, never submitted.
    await expect(card.getByRole("button", { name: "Save", exact: true })).toBeVisible();
  });

  await test.step("edit the first event's dates to confirmed, with a source", async () => {
    await page.goto(`/scenarios?scenario=${firstScenarioId}`);
    const card = eventCard(page, FIRST_EVENT);

    await card.getByRole("button", { name: "Edit", exact: true }).click();
    await card.getByLabel("Information state (event dates)").selectOption("confirmed");
    // A role lookup, not getByLabel: this picker is optional, so its
    // visible label reads "Source (event dates) (optional)".
    await card.getByRole("combobox", { name: /^Source \(event dates\)/ }).selectOption("__new__");
    await card.getByLabel("Provider", { exact: true }).fill("Fictional event website");
    await card.getByLabel("Tier", { exact: true }).selectOption("1");
    await card.getByLabel("Observation date", { exact: true }).fill("2026-10-01");
    await card.getByLabel("Reason for this change").fill("Dates published on the official site");
    await card.getByRole("button", { name: "Save", exact: true }).click();

    await expect(card.getByText(/\(Confirmed\)/)).toBeVisible();
  });

  await test.step("confirming with a source clears the banner and its marker", async () => {
    await page.goto(`/scenario?scenario=${firstScenarioId}`);
    await expect(page.getByTestId("unconfirmed-dates-banner")).toHaveCount(0);
    await expect(page.getByTestId("unconfirmed-date-marker")).toHaveCount(0);

    // Leave the page where the next step finds it: it has no goto of
    // its own, the same way the budget-line steps around the earlier
    // "confirmed needs a source" check work on /budget-lines without
    // navigating.
    await page.goto(`/scenarios?scenario=${firstScenarioId}`);
  });

  await test.step("create an empty scenario, rename it and link it, then delete it with a reason", async () => {
    const form = page.locator("form").filter({ has: page.getByRole("button", { name: "Create scenario", exact: true }) });
    await form.getByLabel("Name").fill("Throwaway scenario");
    await form.getByLabel("Event").selectOption({ label: "No event yet" });
    await form.getByRole("button", { name: "Create scenario", exact: true }).click();
    await expect(scenarioCard(page, "Throwaway scenario").getByText("No event yet")).toBeVisible();

    const card = scenarioCard(page, "Throwaway scenario");
    await card.getByRole("button", { name: "Edit", exact: true }).click();
    await card.getByLabel("New name").fill("Throwaway scenario (linked)");
    await card.getByLabel("Event").selectOption({ label: DATELESS_EVENT });
    await card.getByLabel("Reason for this change").fill("Trying out a link");
    await card.getByRole("button", { name: "Save", exact: true }).click();

    const renamed = scenarioCard(page, "Throwaway scenario (linked)");
    // The card's read-only event caption is a <p> -- getByText alone
    // also matches the <option> of the same name inside the edit form's
    // event <select>, which can still be mid-unmount right after
    // Save (the useActionState effect that closes it fires a tick after
    // the server data refreshes), so this pins it to the caption only.
    await expect(renamed.locator("p").filter({ hasText: DATELESS_EVENT })).toBeVisible();

    await renamed.getByRole("button", { name: "Delete", exact: true }).click();
    await renamed.getByLabel("Reason for deleting this").fill("Only a test");
    await renamed.getByRole("button", { name: "Delete", exact: true }).click();
    await expect(scenarioCard(page, "Throwaway scenario")).toHaveCount(0);
  });

  await test.step("deleting a scenario that still has budget lines is refused", async () => {
    const card = scenarioCard(page, "Host TBA scenario");
    await card.getByRole("button", { name: "Delete", exact: true }).click();
    await card.getByLabel("Reason for deleting this").fill("Trying anyway");
    await card.getByRole("button", { name: "Delete", exact: true }).click();

    // Named, with where to go: not "Scenario <id> still has budget lines".
    await expect(card.getByRole("alert")).toContainText(/still has \d+ budget lines?\b.*Budget lines? \(Budget page\)/);
    await expect(scenarioCard(page, "Host TBA scenario")).toHaveCount(1);

    // Back to view mode, where "Delete" and "Delete everything in this
    // scenario" sit side by side -- its own locator, not a substring of
    // "Delete", proves the two don't collide.
    await card.getByRole("button", { name: "Cancel", exact: true }).click();
    await expect(
      card.getByRole("button", { name: "Delete everything in this scenario", exact: true }),
    ).toBeVisible();
  });

  await test.step("payments due after the event starts, or with no due date, are listed as moved to departure", async () => {
    for (const [description, amount, dueDate] of [
      ["Post-event hotel", "120", "2029-11-15"],
      ["Choir arrangement", "80", ""],
    ]) {
      // A fresh page each time, so the second payment can't inherit the
      // first one's due date from a form that kept its field values.
      await page.goto(`/payments?scenario=${firstScenarioId}`);
      await page.getByLabel("Description").fill(description);
      await page.getByLabel("Budget category").selectOption("C");
      await page.getByLabel("Amount").fill(amount);
      await page.getByLabel("Currency", { exact: true }).fill("USD");
      await page.getByLabel("Refundability").selectOption("refundable");
      if (dueDate) await page.getByLabel("Due date (optional)").fill(dueDate);
      await page.getByRole("button", { name: "Add payment", exact: true }).click();
      await expect(page.getByText(description, { exact: true })).toBeVisible();
    }

    await page.goto(`/?scenario=${firstScenarioId}`);
    // No travel window yet: the event's first official day stands in.
    await expect(page.getByTestId("departure-anchor")).toHaveText(
      "No departure date set for the trip yet, so saving toward the event's first day, Nov 6, 2029. " +
        "Your last income before then arrives Oct 31, 2029.",
    );
    const pots = page.getByTestId("deadline-pots");
    await expect(pots.getByText("Post-event hotel — $120, due Nov 15, 2029, needed before you leave")).toBeVisible();
    await expect(pots.getByText("Choir arrangement — $80, no date yet, assumed due at departure")).toBeVisible();
    await expect(pots.getByText("Registration fee — $300, due Feb 1, 2027")).toBeVisible();

    // Saved for by the last month-end income before leaving, not the
    // departure day itself -- and the pot says why.
    const departurePot = page.getByTestId("deadline-pot").filter({ hasText: "Post-event hotel" });
    await expect(departurePot).toContainText("By Oct 31, 2029 · last income before you leave");
    await expect(departurePot.getByTestId("pot-income-note")).toContainText("Nov 6, 2029 (you leave)");
    await expect(departurePot).toContainText("Choir arrangement");
  });

  await test.step("set the trip's travel window, and the plan anchors on the departure date instead", async () => {
    await page.goto(`/scenarios?scenario=${firstScenarioId}`);
    const travelWindow = scenariosSection(page, "Travel window");
    await expect(page.getByTestId("travel-window")).toContainText("Leave: not set");

    await travelWindow.getByRole("button", { name: "Set travel window", exact: true }).click();
    await travelWindow.getByLabel("Departure date").fill("2029-11-03");
    await travelWindow.getByLabel("Return date").fill("2029-11-14");
    await travelWindow.getByLabel("Reason for this change").fill("Arriving a few days early");
    await travelWindow.getByRole("button", { name: "Save", exact: true }).click();
    await expect(page.getByTestId("travel-window")).toContainText("Leave: Nov 3, 2029 · Return: Nov 14, 2029");

    await page.goto(`/?scenario=${firstScenarioId}`);
    await expect(page.getByTestId("departure-anchor")).toHaveText(
      "Saving toward your departure on Nov 3, 2029. Your last income before then arrives Oct 31, 2029.",
    );
    const departurePot = page.getByTestId("deadline-pot").filter({ hasText: "Post-event hotel" });
    await expect(departurePot).toContainText("By Oct 31, 2029 · last income before you leave");
    await expect(departurePot.getByTestId("pot-income-note")).toContainText("Nov 3, 2029 (you leave)");
    await expect(page.getByText(/departure date is on or after the event/)).toHaveCount(0);

    // Trip-wide: a scenario whose event has no dates now has a
    // departure to save toward too.
    await page.goto(`/?scenario=${datelessScenarioId}`);
    await expect(page.getByTestId("required-monthly-saving")).toBeVisible();
    await expect(page.getByTestId("no-savings-requirement")).toHaveCount(0);
  });

  await test.step("a scenario whose event has no dates still reports the trip window's pending state, naming no event", async () => {
    await page.goto(`/scenario?scenario=${datelessScenarioId}`);
    const banner = page.getByTestId("unconfirmed-dates-banner");
    await expect(banner).toContainText("trip's travel window");
    await expect(banner).not.toContainText(DATELESS_EVENT);
    await expect(banner).not.toContainText("are not published");
  });

  await test.step("a scenario can override the trip's travel window, and revert to it", async () => {
    await page.goto(`/scenarios?scenario=${firstScenarioId}`);
    const card = scenarioCard(page, "Thornmere 2029");
    await expect(card).toContainText("Nov 3, 2029 – Nov 14, 2029");
    await expect(card).toContainText("from the trip");

    await card.getByRole("button", { name: "Set this scenario's own window" }).click();
    await card.getByLabel("Departure date").fill("2029-10-28");
    await card.getByLabel("Return date").fill("2029-11-10");
    await card.getByLabel("Reason for this change").fill("Arriving even earlier in this scenario");
    await card.getByRole("button", { name: "Save", exact: true }).click();
    await expect(card).toContainText("Oct 28, 2029 – Nov 10, 2029");
    await expect(card).toContainText("this scenario's own");

    await page.goto(`/scenario?scenario=${firstScenarioId}`);
    const whatThisIs = page.locator("section").filter({ has: page.getByRole("heading", { name: "What this is" }) });
    await expect(whatThisIs.getByText("Leave Oct 28, 2029 · return Nov 10, 2029")).toBeVisible();
    await expect(whatThisIs.getByText("this scenario's own")).toBeVisible();

    // The override's own state was never set to confirmed above (it
    // kept its pending default), and the event's dates are already
    // confirmed by now -- so the one fact left is this scenario's own
    // window, named as such, not the trip's.
    await expect(page.getByTestId("unconfirmed-dates-banner")).toContainText("scenario's own travel window");

    await page.goto(`/scenarios?scenario=${firstScenarioId}`);
    await scenarioCard(page, "Thornmere 2029").getByRole("button", { name: "Revert to the trip's window" }).click();
    await scenarioCard(page, "Thornmere 2029").getByLabel("Reason for this change").fill("Back to the trip's plan");
    await scenarioCard(page, "Thornmere 2029").getByRole("button", { name: "Revert", exact: true }).click();
    await expect(scenarioCard(page, "Thornmere 2029")).toContainText("Nov 3, 2029 – Nov 14, 2029");
    await expect(scenarioCard(page, "Thornmere 2029")).toContainText("from the trip");

    // Back to inheriting the trip's own (still pending) window -- the
    // fact now names the trip, not "this scenario's own".
    await page.goto(`/scenario?scenario=${firstScenarioId}`);
    await expect(page.getByTestId("unconfirmed-dates-banner")).toContainText("trip's travel window");
    await expect(page.getByTestId("unconfirmed-dates-banner")).not.toContainText("scenario's own");
  });

  await test.step("the Scenario Overview explains what this scenario is, and says what isn't stored", async () => {
    await page.goto(`/?scenario=${firstScenarioId}`);
    await page.getByRole("link", { name: "About this scenario" }).click();
    await expect(page).toHaveURL(new RegExp(`/scenario\\?.*[?&]scenario=${firstScenarioId}`));

    await expect(page.getByTestId("scenario-name")).toHaveText("Thornmere 2029");
    const whatThisIs = page.locator("section").filter({ has: page.getByRole("heading", { name: "What this is" }) });
    await expect(whatThisIs.getByText(FIRST_EVENT)).toBeVisible();
    await expect(whatThisIs.getByText("Leave Nov 3, 2029 · return Nov 14, 2029")).toBeVisible();
    // Nothing invented for what isn't stored.
    await expect(whatThisIs.getByText(/No notes recorded for this scenario/)).toBeVisible();

    await expect(page.getByTestId("selected-basis")).toContainText("Showing the Target basis.");
    await expect(page.getByTestId("scenario-required-saving")).toBeVisible();

    // The expanded pot list, same as on Overview -- scoped to this page's
    // own section: after a client-side navigation this Next.js version
    // keeps the previous page (Overview, with its own pot list) mounted
    // but hidden, and getByTestId doesn't skip hidden elements.
    const whenNeeded = page
      .locator("section")
      .filter({ has: page.getByRole("heading", { name: "When money is needed" }) });
    await expect(
      whenNeeded.getByText("Post-event hotel — $120, due Nov 15, 2029, needed before you leave"),
    ).toBeVisible();

    await expect(page.getByText("None of this scenario's budget lines has a source.")).toBeVisible();
    await expect(page.getByTestId("unsourced-lines")).toContainText("Flight deposit");
    await expect(page.getByTestId("unsourced-lines")).toContainText("Registration fee");
    await expect(page.getByTestId("lines-by-confidence")).toContainText("Medium: 1");
    await expect(page.getByTestId("lines-by-confidence")).toContainText("Not assessed:");

    await page.getByRole("link", { name: "Conservative", exact: true }).click();
    // visible: true -- same hidden-previous-page reason as above.
    await expect(page.getByTestId("selected-basis").filter({ visible: true })).toContainText(
      "Showing the Conservative basis.",
    );
  });

  await test.step("add movements and a stay, see the night-count warning, then fix it", async () => {
    // Neither location exists yet, so both pickers start on "Add a new
    // location…" already -- LocationPicker's mustCreate (itinerary-write-ui.tsx).
    await page.getByLabel("Order in the chain").fill("1");
    // getByRole, not getByLabel -- these fields' accessible name comes
    // from a two-ref aria-labelledby ("From" + "Name"), which getByLabel
    // doesn't resolve (it only matches a field's own native label text,
    // "Name" alone, ambiguous across the three LocationPickers on this
    // page); getByRole computes the full accessible name per spec.
    await page.getByRole("textbox", { name: "From Name", exact: true }).fill("Home");
    // exact: true -- the Flight options section's "Mandatory fees"
    // field (always rendered on this same page) contains "to" too.
    await page.getByRole("textbox", { name: "To Name", exact: true }).fill("Cardiff");
    await page.getByLabel("Departs").fill("2029-11-03");
    await page.getByLabel("Arrives").fill("2029-11-03");
    await expect(page.getByLabel("Mode", { exact: true })).toHaveValue("");
    await page.getByLabel("Mode", { exact: true }).selectOption("plane");
    await page.getByRole("button", { name: "Add movement", exact: true }).click();
    await expect(movementRow(page, "Home → Cardiff")).toBeVisible();

    // Home and Cardiff now exist as real locations -- picked from the
    // list this time, not re-created (the unique-per-owner name would
    // refuse a second "Cardiff" anyway).
    await page.getByLabel("Order in the chain").fill("2");
    await page.getByLabel("From", { exact: true }).selectOption({ label: "Cardiff (no time zone yet)" });
    await page.getByLabel("To", { exact: true }).selectOption({ label: "Home (no time zone yet)" });
    await page.getByLabel("Departs").fill("2029-11-14");
    await page.getByLabel("Arrives").fill("2029-11-14");
    await page.getByLabel("Mode", { exact: true }).selectOption("plane");
    await page.getByRole("button", { name: "Add movement", exact: true }).click();
    await expect(movementRow(page, "Cardiff → Home")).toBeVisible();

    // Generated from the movement chain, not typed in.
    await expect(page.getByTestId("itinerary-strip")).toContainText("Home → Cardiff (Plane)");
    await expect(page.getByTestId("itinerary-strip")).toContainText("Cardiff → Home (Plane)");

    // Neither movement has a budget line yet -- check 5's own warning.
    await expect(
      page.getByText("2 movements with no budget line yet: Home → Cardiff, Cardiff → Home."),
    ).toBeVisible();

    // The trip's travel window is Nov 3 - Nov 14 (11 nights) -- a
    // 10-night stay doesn't add up, the check this phase exists for.
    await page.getByLabel("Location", { exact: true }).selectOption({ label: "Cardiff (no time zone yet)" });
    await page.getByLabel("First night").fill("2029-11-03");
    await page.getByLabel("Nights").fill("10");
    await page.getByLabel("Kind").selectOption("event");
    await page.getByRole("button", { name: "Add stay", exact: true }).click();
    await expect(page.getByText("Stays total 10 nights, but the travel window is 11 nights.")).toBeVisible();

    const stay = stayRow(page, "Cardiff");
    await stay.getByRole("button", { name: "Edit", exact: true }).click();
    await stay.getByLabel("New nights").fill("11");
    await stay.getByLabel("Reason for this change").fill("Counted wrong the first time");
    await stay.getByRole("button", { name: "Save", exact: true }).click();

    await expect(page.getByText(/Stays total \d+ nights, but the travel window/)).not.toBeVisible();
  });

  await test.step("add an activity with only a name, place it on a day, then delete it", async () => {
    // Scoped to its own form: "Name", "Notes" and "Information state"
    // labels repeat across the stay, movement and location forms here.
    const form = page.getByTestId("add-activity-form");
    await expect(form.getByLabel("Day (optional)", { exact: true })).toHaveValue("");
    await expect(form.getByLabel("Place (optional)", { exact: true })).toHaveValue("");
    await form.getByLabel("Name", { exact: true }).fill("Castle at dusk");
    // Quick capture: adding asks for no reason.
    await expect(form.getByLabel(/Reason/)).toHaveCount(0);
    await form.getByRole("button", { name: "Add activity", exact: true }).click();

    // Not placed yet is a group, not a problem.
    const activity = activityRow(page, "Castle at dusk");
    await expect(activity).toContainText("Not placed yet");
    await expect(page.getByTestId("day-plan-not-placed")).toContainText("Castle at dusk");

    await activity.getByRole("button", { name: "Edit", exact: true }).click();
    await activity.getByLabel("Day (optional)", { exact: true }).fill("2029-11-05");
    await activity.getByLabel("When in the day (optional)", { exact: true }).selectOption("evening");
    await activity.getByLabel("Place (optional)", { exact: true }).selectOption({ label: "Cardiff (no time zone yet)" });
    await activity.getByLabel("Reason for this change").fill("Going on the 5th");
    await activity.getByRole("button", { name: "Save", exact: true }).click();
    await expect(activity).toContainText("Nov 5, 2029 · Evening · Cardiff");

    // On the itinerary grid now, in its day's evening, with its place
    // under the name. Cardiff is where the stay puts me that night, so no
    // "not where you are" warning; it has no budget line, which is
    // listed, not treated as an error -- and so no "Pay before you go".
    const evening = page
      .getByTestId("itinerary-week-grid")
      .locator('[data-testid="itinerary-cell-evening"][data-date="2029-11-05"]');
    const card = evening.getByTestId("itinerary-card").filter({ hasText: "Castle at dusk" });
    await expect(card).toContainText("Cardiff");
    await expect(card).not.toContainText("Pay before you go");
    await expect(page.getByTestId("day-plan-not-placed")).toHaveCount(0);
    await expect(page.getByText(/somewhere the stays and movements don't put you/)).toHaveCount(0);
    await expect(page.getByText(/No budget line on 1 activity -- fine for anything free: "Castle at dusk"/)).toBeVisible();

    await activity.getByRole("button", { name: "Delete", exact: true }).click();
    await expect(activity).toContainText("Nothing else changes.");
    await activity.getByLabel("Reason for deleting this").fill("Closed for restoration");
    await activity.getByRole("button", { name: "Delete", exact: true }).click();
    await expect(activityRow(page, "Castle at dusk")).toHaveCount(0);
  });

  await test.step("add accommodation options to the stay, watch the checks run, and compare", async () => {
    const stay = stayRow(page, "Cardiff");

    // A-e2e-1: quoted for 5 nights against the 11-night stay -- check 1
    // fails. Dates-covered and the cancellation deadline stay "Unknown"
    // (no applicable period on the new source, no deadline recorded);
    // hostel eligibility passes outright (not a hostel).
    await stay.getByRole("button", { name: "Add an accommodation option", exact: true }).click();
    await stay.getByLabel("Label", { exact: true }).fill("A-e2e-1");
    await stay.getByLabel("Property name", { exact: true }).fill("Hotel e2e");
    await stay.getByLabel("Rate", { exact: true }).fill("100");
    await stay.getByLabel("Nights", { exact: true }).fill("5");
    await stay.getByLabel("Currency", { exact: true }).fill("USD");
    await stay.getByLabel("Per", { exact: true }).selectOption("per_night");
    await stay.getByLabel("Mandatory fees", { exact: true }).fill("0");
    await stay.getByLabel("Source", { exact: true }).selectOption("__new__");
    await stay.getByLabel("Provider", { exact: true }).fill("Fictional hotel rate page");
    await stay.getByLabel("Tier", { exact: true }).selectOption("2");
    await stay.getByLabel("Observation date", { exact: true }).fill("2026-10-20");
    await stay.getByLabel("Rate observed on", { exact: true }).fill("2026-10-20");
    await stay.getByRole("button", { name: "Add accommodation option", exact: true }).click();

    const optionA = accommodationOptionCard(page, "A-e2e-1");
    await expect(optionA).toBeVisible();
    await expect(optionA.getByTestId("constraint-badge").filter({ hasText: "Fail" })).toHaveCount(1);
    await expect(optionA.getByTestId("constraint-badge").filter({ hasText: "Unknown" })).toHaveCount(2);
    await expect(optionA.getByTestId("constraint-badge").filter({ hasText: "Pass" })).toHaveCount(1);
    await expect(optionA.getByText(/quoted for 5 nights, but the stay is 11/)).toBeVisible();

    await optionA.getByRole("button", { name: "Edit", exact: true }).click();
    await optionA.getByLabel("New nights", { exact: true }).fill("11");
    await optionA.getByLabel("Reason for this change", { exact: true }).fill("Counted wrong the first time");
    await optionA.getByRole("button", { name: "Save", exact: true }).click();

    await expect(optionA.getByTestId("constraint-badge").filter({ hasText: "Fail" })).toHaveCount(0);
    await expect(optionA.getByTestId("constraint-badge").filter({ hasText: "Pass" })).toHaveCount(2);

    // A-e2e-2: a conditional (discounted) rate -- the undiscounted
    // figure shows alongside the effective cost, same formula, never
    // computed twice by the caller.
    await stay.getByRole("button", { name: "Add an accommodation option", exact: true }).click();
    await stay.getByLabel("Label", { exact: true }).fill("A-e2e-2");
    await stay.getByLabel("Property name", { exact: true }).fill("Hostel e2e");
    await stay.getByLabel("Rate", { exact: true }).fill("70");
    await stay.getByLabel("Nights", { exact: true }).fill("11");
    await stay.getByLabel("Currency", { exact: true }).fill("USD");
    await stay.getByLabel("Per", { exact: true }).selectOption("per_night");
    await stay.getByLabel("Mandatory fees", { exact: true }).fill("0");
    await stay.getByLabel("Rate is conditional (a discount, a non-refundable prepayment, ...)", { exact: true }).check();
    await stay.getByLabel("Undiscounted amount", { exact: true }).fill("90");
    await stay.getByLabel("Source", { exact: true }).selectOption("__new__");
    await stay.getByLabel("Provider", { exact: true }).fill("Another fictional hotel rate page");
    await stay.getByLabel("Tier", { exact: true }).selectOption("3");
    await stay.getByLabel("Observation date", { exact: true }).fill("2026-10-20");
    await stay.getByLabel("Rate observed on", { exact: true }).fill("2026-10-20");
    await stay.getByRole("button", { name: "Add accommodation option", exact: true }).click();

    const optionB = accommodationOptionCard(page, "A-e2e-2");
    await expect(optionB).toBeVisible();
    await expect(optionB.getByText("Undiscounted: $990.00")).toBeVisible();

    // At most one selected/booked option per stay (the partial unique
    // index, same shape as flight_options').
    await optionA.getByRole("button", { name: "Edit", exact: true }).click();
    await optionA.getByLabel("New status", { exact: true }).selectOption("selected");
    await optionA.getByLabel("Reason for this change", { exact: true }).fill("Picking this one");
    await optionA.getByRole("button", { name: "Save", exact: true }).click();
    // Wait for the form to close first: the refreshed badge can render one
    // beat before onDone() unmounts the form, and while both exist the form's
    // own <option>Selected</option> makes getByText("Selected") ambiguous.
    await expect(optionA.getByLabel("New status", { exact: true })).toHaveCount(0);
    await expect(optionA.getByText("Selected", { exact: true })).toBeVisible();

    await optionB.getByRole("button", { name: "Edit", exact: true }).click();
    await optionB.getByLabel("New status", { exact: true }).selectOption("selected");
    await optionB.getByLabel("Reason for this change", { exact: true }).fill("Trying to pick this one too");
    await optionB.getByRole("button", { name: "Save", exact: true }).click();
    await expect(
      optionB.getByText("This stay already has a selected or booked accommodation option -- change that one first."),
    ).toBeVisible();
    await optionB.getByRole("button", { name: "Cancel", exact: true }).click();

    // G-014: every write path needs a control that calls it -- delete
    // has no proposal-op counterpart (status: 'rejected' covers that),
    // so this direct, in-app form is the only way to reach it, and must
    // actually be reachable.
    await optionB.getByRole("button", { name: "Delete", exact: true }).click();
    await optionB.getByLabel("Reason for deleting this", { exact: true }).fill("Removing the unused candidate");
    await optionB.getByRole("button", { name: "Delete", exact: true }).click();
    await expect(accommodationOptionCard(page, "A-e2e-2")).not.toBeVisible();
  });

  await test.step("an accommodation rate observed for the wrong night is refused, not just flagged (Phase 6.11)", async () => {
    const stay = stayRow(page, "Cardiff"); // starts 2029-11-03, 11 nights

    await stay.getByRole("button", { name: "Add an accommodation option", exact: true }).click();
    await stay.getByLabel("Label", { exact: true }).fill("A-e2e-3");
    await stay.getByLabel("Property name", { exact: true }).fill("Wrong Night Hotel e2e");
    await stay.getByLabel("Rate", { exact: true }).fill("80");
    await stay.getByLabel("Nights", { exact: true }).fill("11");
    await stay.getByLabel("Currency", { exact: true }).fill("USD");
    await stay.getByLabel("Per", { exact: true }).selectOption("per_night");
    await stay.getByLabel("Mandatory fees", { exact: true }).fill("0");
    await stay.getByLabel("Source", { exact: true }).selectOption("__new__");
    await stay.getByLabel("Provider", { exact: true }).fill("Yet another fictional hotel rate page");
    await stay.getByLabel("Tier", { exact: true }).selectOption("2");
    await stay.getByLabel("Observation date", { exact: true }).fill("2026-10-20");
    await stay.getByLabel("Rate observed on", { exact: true }).fill("2026-10-20");
    await stay.getByLabel(/Observed for the stay starting/).fill("2029-11-04"); // the stay starts 2029-11-03
    await stay.getByRole("button", { name: "Add accommodation option", exact: true }).click();

    await expect(
      stay.getByText(/an accommodation figure must be backed by the nights it funds/),
    ).toBeVisible();
    await expect(accommodationOptionCard(page, "A-e2e-3")).not.toBeVisible();
    await stay.getByRole("button", { name: "Cancel", exact: true }).click();

    // Fresh form, correct night this time.
    await stay.getByRole("button", { name: "Add an accommodation option", exact: true }).click();
    await stay.getByLabel("Label", { exact: true }).fill("A-e2e-3");
    await stay.getByLabel("Property name", { exact: true }).fill("Right Night Hotel e2e");
    await stay.getByLabel("Rate", { exact: true }).fill("80");
    await stay.getByLabel("Nights", { exact: true }).fill("11");
    await stay.getByLabel("Currency", { exact: true }).fill("USD");
    await stay.getByLabel("Per", { exact: true }).selectOption("per_night");
    await stay.getByLabel("Mandatory fees", { exact: true }).fill("0");
    await stay.getByLabel("Source", { exact: true }).selectOption("__new__");
    await stay.getByLabel("Provider", { exact: true }).fill("Yet another fictional hotel rate page");
    await stay.getByLabel("Tier", { exact: true }).selectOption("2");
    await stay.getByLabel("Observation date", { exact: true }).fill("2026-10-20");
    await stay.getByLabel("Rate observed on", { exact: true }).fill("2026-10-20");
    await stay.getByLabel(/Observed for the stay starting/).fill("2029-11-03");
    await stay.getByRole("button", { name: "Add accommodation option", exact: true }).click();

    const optionC = accommodationOptionCard(page, "A-e2e-3");
    await expect(optionC).toBeVisible();
    await expect(optionC.getByText("Guide price, not a dated observation.")).not.toBeVisible();
  });

  await test.step("add flight options, watch the checks run, and compare -- never a sort control", async () => {
    // F-e2e-A: a round trip linked to the existing movements, with
    // segments that land well before the event and leave well
    // after it, refundable and with baggage included -- every hard
    // constraint should read "Pass".
    await page.getByLabel("Label", { exact: true }).fill("F-e2e-A");
    await page.getByLabel("Fare", { exact: true }).fill("650");
    await expect(page.locator("#flight-option-bag-fee")).toHaveValue("");
    await page.locator("#flight-option-bag-fee").fill("0");
    await page.locator("#flight-option-mandatory-fees").fill("0");
    await page.getByLabel("Currency", { exact: true }).fill("USD");
    await page.getByLabel("Baggage allowance", { exact: true }).selectOption("included");
    await page.getByLabel("Refundability", { exact: true }).selectOption("refundable");
    await page.getByLabel("Source", { exact: true }).selectOption("__new__");
    await page.getByLabel("Provider", { exact: true }).fill("Fictional airline fare page");
    await page.getByLabel("Tier", { exact: true }).selectOption("2");
    await page.getByLabel("Observation date", { exact: true }).fill("2026-10-20");
    await page.getByLabel("Fare observed on", { exact: true }).fill("2026-10-20");
    await page.getByRole("button", { name: "Add flight option", exact: true }).click();

    const optionA = flightOptionCard(page, "F-e2e-A");
    await expect(optionA).toBeVisible();

    await optionA.getByRole("button", { name: "Add a segment", exact: true }).click();
    await optionA.getByLabel("Direction", { exact: true }).selectOption("outbound");
    await optionA.getByLabel("Order within this direction", { exact: true }).fill("1");
    await optionA.getByLabel("From airport", { exact: true }).fill("JFK");
    await optionA.getByLabel("To airport", { exact: true }).fill("LHR");
    await optionA.getByLabel("From country", { exact: true }).fill("US");
    await optionA.getByLabel("To country", { exact: true }).fill("GB");
    await optionA.getByLabel(/^Departs at/).fill("2029-11-03T20:00:00-04:00");
    await optionA.getByLabel(/^Arrives at/).fill("2029-11-04T08:00:00+01:00");
    await optionA.getByRole("button", { name: "Add segment", exact: true }).click();
    await expect(optionA.getByTestId("flight-segments-list").getByText("JFK → LHR")).toBeVisible();

    await optionA.getByRole("button", { name: "Add a segment", exact: true }).click();
    await optionA.getByLabel("Direction", { exact: true }).selectOption("return");
    await optionA.getByLabel("Order within this direction", { exact: true }).fill("1");
    await optionA.getByLabel("From airport", { exact: true }).fill("LHR");
    await optionA.getByLabel("To airport", { exact: true }).fill("JFK");
    await optionA.getByLabel("From country", { exact: true }).fill("GB");
    await optionA.getByLabel("To country", { exact: true }).fill("US");
    await optionA.getByLabel(/^Departs at/).fill("2029-11-14T11:00:00+01:00");
    await optionA.getByLabel(/^Arrives at/).fill("2029-11-14T14:00:00-04:00");
    await optionA.getByRole("button", { name: "Add segment", exact: true }).click();
    await expect(optionA.getByTestId("flight-segments-list").getByText("LHR → JFK")).toBeVisible();

    // Neither movement is linked to this option yet, so the event
    // check can't resolve its onward/return travel time -- "Unknown",
    // not a guessed "Pass".
    await expect(optionA.getByTestId("constraint-badge").filter({ hasText: "Pass" })).toHaveCount(2);
    await expect(optionA.getByTestId("constraint-badge").filter({ hasText: "Unknown" })).toHaveCount(1);

    // Linking the existing Home -> Cardiff / Cardiff -> Home movements
    // to this option gives the event check a chain to walk. The
    // outbound leg lands exactly at the event-kind stay's own
    // location, so calculateOnwardTravelMinutes resolves it (0 minutes)
    // without needing a zone at all -- but findEventDeparture has no
    // such shortcut: it always needs the departure location's own zone
    // to interpret a local clock reading, even just to bound a result.
    // Neither Home nor Cardiff has one in this flow, so the combined
    // badge stays "Unknown" -- only the arrival half's own reason text
    // changes, from "can't resolve" to an actual pass.
    const outboundMovement = movementRow(page, "Home → Cardiff");
    await outboundMovement.getByRole("button", { name: "Edit", exact: true }).click();
    await outboundMovement.getByLabel("Flight option (optional)").selectOption({ label: "F-e2e-A (Candidate)" });
    await outboundMovement.getByLabel("Reason for this change").fill("Linking the outbound flight");
    await outboundMovement.getByRole("button", { name: "Save", exact: true }).click();

    const returnMovement = movementRow(page, "Cardiff → Home");
    await returnMovement.getByRole("button", { name: "Edit", exact: true }).click();
    await returnMovement.getByLabel("Flight option (optional)").selectOption({ label: "F-e2e-A (Candidate)" });
    await returnMovement.getByLabel("Reason for this change").fill("Linking the return flight");
    await returnMovement.getByRole("button", { name: "Save", exact: true }).click();

    await expect(optionA.getByTestId("constraint-badge").filter({ hasText: "Pass" })).toHaveCount(2);
    await expect(optionA.getByTestId("constraint-badge").filter({ hasText: "Unknown" })).toHaveCount(1);
    await expect(optionA.getByText("at the destination before the first event day begins")).toBeVisible();
    await expect(
      optionA.getByText("event departure unknown: the departure location has no time zone recorded yet"),
    ).toBeVisible();

    // Neither the event nor Cardiff has a time zone recorded in
    // this flow, so there's nothing to compare -- the mismatch warning
    // stays unknown, not shown, rather than guessing.
    await expect(optionA.getByTestId("event-location-timezone-mismatch")).toHaveCount(0);
  });

  await test.step("give a zone-less location its time zone through the edit form, and watch the dependent check answer itself", async () => {
    // Cardiff is the one driving findEventDeparture's "unknown" above
    // (find-event-departure.ts: a departure location with no zone).
    // Editing it here, not re-creating it -- the point of this whole
    // phase is that a place never becomes two.
    const cardiff = locationRow(page, "Cardiff");
    await cardiff.getByRole("button", { name: "Edit", exact: true }).click();
    await cardiff.getByLabel("Time zone (optional, e.g. Europe/Paris)").fill("Europe/London");
    await cardiff.getByLabel("Reason for this change").fill("Recording Cardiff's real time zone");
    await cardiff.getByRole("button", { name: "Save", exact: true }).click();
    await expect(cardiff.getByText("No time zone recorded yet")).not.toBeVisible();
    await expect(cardiff.getByText("Europe/London")).toBeVisible();

    // Same option as above, re-fetched after the edit -- the "event
    // departure unknown: ... no time zone recorded yet" reason is gone,
    // replaced by an actual answer (pass or fail, either is fine: the
    // point is it's no longer "unknown"). The arrival half was already
    // settled, so this is the only constraint badge left to move.
    const optionA = flightOptionCard(page, "F-e2e-A");
    await expect(
      optionA.getByText("event departure unknown: the departure location has no time zone recorded yet"),
    ).not.toBeVisible();
    await expect(optionA.getByText(/leaves the event location/)).toBeVisible();
    await expect(optionA.getByTestId("constraint-badge").filter({ hasText: "Unknown" })).toHaveCount(0);
  });

  await test.step("continue the flight options flow", async () => {
    // F-e2e-B: no segments, baggage and refundability unrecorded --
    // unknown must not look like pass anywhere.
    await page.getByLabel("Label", { exact: true }).fill("F-e2e-B");
    await page.getByLabel("Fare", { exact: true }).fill("480");
    await page.locator("#flight-option-bag-fee").fill("0");
    await page.locator("#flight-option-mandatory-fees").fill("0");
    await page.getByLabel("Currency", { exact: true }).fill("USD");
    await page.getByLabel("Source", { exact: true }).selectOption("__new__");
    await page.getByLabel("Provider", { exact: true }).fill("Another fictional fare page");
    await page.getByLabel("Tier", { exact: true }).selectOption("3");
    await page.getByLabel("Observation date", { exact: true }).fill("2026-10-20");
    await page.getByLabel("Fare observed on", { exact: true }).fill("2026-10-20");
    await page.getByRole("button", { name: "Add flight option", exact: true }).click();

    const optionB = flightOptionCard(page, "F-e2e-B");
    await expect(optionB).toBeVisible();
    // No segments at all means no intermediate stop to flag -- the
    // US/Canada check reads that as "Pass", not a guess either way.
    // The event-arrival and baggage checks have nothing to go on,
    // so those stay "Unknown" rather than looking like a pass.
    await expect(optionB.getByTestId("constraint-badge").filter({ hasText: "Pass" })).toHaveCount(1);
    await expect(optionB.getByTestId("constraint-badge").filter({ hasText: "Unknown" })).toHaveCount(2);
    await expect(optionB.getByTestId("constraint-badge").filter({ hasText: "Fail" })).toHaveCount(0);

    // Both options at once, same level of detail.
    const comparison = page.getByTestId("flight-comparison-table");
    await expect(comparison).toContainText("F-e2e-A");
    await expect(comparison).toContainText("F-e2e-B");

    // The spec's own guard: journey time, connection count, and which
    // airports a route passes through are descriptive only, never a
    // sort/rank key -- asserted structurally so one can't be added back
    // absent-mindedly later.
    const sortish = /sort|rank|order by|shortest|fastest|fewest connections/i;
    await expect(page.getByRole("button", { name: sortish })).toHaveCount(0);
    await expect(page.getByRole("combobox", { name: sortish })).toHaveCount(0);
    await expect(page.getByRole("columnheader", { name: sortish })).toHaveCount(0);
  });

  await test.step("the flight option, the payments and the savings figure all carry the marker while something they rest on is unconfirmed -- and nowhere outside this page", async () => {
    // The trip's own travel window has been pending since "set the
    // trip's travel window" above and was never confirmed -- so its
    // own fact, and the markers on the payments and the savings figure
    // it drives, are already showing before this step touches the
    // event at all. Only the flight option's marker, and the event's
    // own name in the banner, are this step's own to add and remove.
    await page.goto(`/scenario?scenario=${firstScenarioId}`);
    await expect(page.getByTestId("unconfirmed-dates-banner")).toContainText("trip's travel window");
    await expect(page.getByTestId("unconfirmed-dates-banner")).not.toContainText(FIRST_EVENT);
    await expect(flightOptionCard(page, "F-e2e-A").getByTestId("unconfirmed-date-marker")).toHaveCount(0);

    await page.goto(`/scenarios?scenario=${firstScenarioId}`);
    const card = eventCard(page, FIRST_EVENT);
    await card.getByRole("button", { name: "Edit", exact: true }).click();
    await card.getByLabel("Information state (event dates)").selectOption("pending");
    await card.getByLabel("Reason for this change").fill("Simulating the dates going back to provisional");
    await card.getByRole("button", { name: "Save", exact: true }).click();
    await expect(card.getByText(/\(Pending\)/)).toBeVisible();

    await page.goto(`/scenario?scenario=${firstScenarioId}`);
    await expect(page.getByTestId("unconfirmed-dates-banner")).toContainText(FIRST_EVENT);

    // The marker sits beside the row's label, never inside
    // ConstraintBadge -- still exactly three constraint results.
    const optionA = flightOptionCard(page, "F-e2e-A");
    await expect(optionA.getByTestId("constraint-badge")).toHaveCount(3);
    await expect(optionA.getByTestId("unconfirmed-date-marker")).toHaveCount(1);

    const pots = page.getByTestId("deadline-pots");
    const postEventHotelItem = pots.locator("li[data-timing]").filter({ hasText: "Post-event hotel" });
    await expect(postEventHotelItem).toHaveAttribute("data-timing", "moved_to_departure");
    await expect(postEventHotelItem.getByTestId("unconfirmed-date-marker")).toBeVisible();

    await expect(page.getByTestId("scenario-required-saving").getByTestId("unconfirmed-date-marker")).toBeVisible();

    // phase-6.8-provisional-dates.md's own scope: nowhere outside the
    // scenario page, even while every marker above is actively showing.
    await page.goto(`/?scenario=${firstScenarioId}`);
    await expect(page.getByTestId("unconfirmed-date-marker")).toHaveCount(0);
    await page.goto(`/payments?scenario=${firstScenarioId}`);
    await expect(page.getByTestId("unconfirmed-date-marker")).toHaveCount(0);

    // Restore: the source from the earlier confirm step is still on
    // the event, so confirming again needs no new one. Only the
    // event-side fact and the flight marker clear -- the trip window's
    // own, independent fact rests on its own terms and persists.
    await page.goto(`/scenarios?scenario=${firstScenarioId}`);
    await card.getByRole("button", { name: "Edit", exact: true }).click();
    await card.getByLabel("Information state (event dates)").selectOption("confirmed");
    await card.getByLabel("Reason for this change").fill("Restoring the confirmed dates");
    await card.getByRole("button", { name: "Save", exact: true }).click();
    await expect(card.getByText(/\(Confirmed\)/)).toBeVisible();

    await page.goto(`/scenario?scenario=${firstScenarioId}`);
    await expect(page.getByTestId("unconfirmed-dates-banner")).not.toContainText(FIRST_EVENT);
    await expect(page.getByTestId("unconfirmed-dates-banner")).toContainText("trip's travel window");
    await expect(flightOptionCard(page, "F-e2e-A").getByTestId("unconfirmed-date-marker")).toHaveCount(0);
  });

  // The journey's only savings entry so far was recorded, edited, and
  // then deleted earlier (see "delete the entry with a reason") -- a
  // fresh one here is what the export step below actually checks for,
  // rather than relying on something this run already deleted.
  await test.step("record a fresh savings entry for the export check", async () => {
    await page.goto("/");
    await page.getByLabel("Amount (USD)").fill("75");
    await page.getByLabel("Date", { exact: true }).fill("2026-02-01");
    await page.getByLabel("Note (optional)").fill("For the export check");
    await page.getByRole("button", { name: "Record", exact: true }).click();
    await expect(page.getByText("For the export check")).toBeVisible();
  });

  // One research batch, pasted the way a claude.ai session would hand it
  // over: a source, an event with no host yet, a scenario for it
  // and three budget lines in it (by ref, no ids yet), an update to an
  // existing line, an update written against a value that has since
  // moved, and a scenario-plus-line chain that gets rejected as a whole.
  let batchUrl = "";

  await test.step("paste a research batch from the Export page's Import research link", async () => {
    const before = await (await page.request.get("/export/download")).json();
    const flightDeposit = before.data.budgetLines.find(
      (line: { description: string }) => line.description === "Flight deposit",
    );
    expect(flightDeposit.amountTarget).toBe(110);
    expect(flightDeposit.amountMin).toBe(90);

    const home = before.data.locations.find((location: { name: string }) => location.name === "Home");
    expect(home).toBeTruthy();

    const line = (scenarioRef: string, category: string, description: string, amounts: [number, number, number]) => ({
      scenario: { ref: scenarioRef },
      category,
      description,
      amountMin: amounts[0],
      amountTarget: amounts[1],
      amountConservative: amounts[2],
      currency: "EUR",
      informationState: "estimate",
    });
    const batch = {
      format: "trip-planner-proposals",
      version: 1,
      note: "Olympics research session",
      items: [
        {
          op: "create_source",
          ref: "fares",
          reason: "Where the fares came from",
          data: { provider: "Fictional fare tracker", tier: 3, observedOn: "2026-10-01", url: "https://example.com/fares" },
        },
        { op: "create_event", ref: "olympics", reason: "New candidate, host not announced", data: { name: "Fictional Choir Olympics 2028" } },
        {
          op: "create_scenario",
          ref: "olympics-scn",
          reason: "One scenario per candidate",
          data: { name: "Olympics 2028", event: { ref: "olympics" } },
        },
        {
          op: "create_budget_line",
          reason: "Fare research for the Olympics",
          data: { ...line("olympics-scn", "B", "Olympics flights", [800, 900, 1100]), source: { ref: "fares" } },
        },
        { op: "create_budget_line", reason: "Typical lodging prices", data: line("olympics-scn", "C", "Olympics lodging", [400, 500, 650]) },
        { op: "create_budget_line", reason: "Meal estimate", data: line("olympics-scn", "E", "Olympics meals", [100, 120, 150]) },
        {
          op: "update_budget_line",
          target: flightDeposit.id,
          reason: "Fare dropped",
          changes: { amountTarget: { from: flightDeposit.amountTarget, to: 105 } },
        },
        {
          op: "update_budget_line",
          target: flightDeposit.id,
          reason: "Written against an old minimum",
          changes: { amountMin: { from: 50, to: 60 } },
        },
        { op: "create_scenario", ref: "abandoned", reason: "A second idea", data: { name: "Abandoned idea" } },
        { op: "create_budget_line", reason: "For the second idea", data: line("abandoned", "A", "Abandoned idea line", [1, 1, 1]) },
        {
          op: "create_location",
          ref: "olympics-village",
          reason: "A new place for the Olympics candidate",
          data: { name: "Olympics village" },
        },
        {
          op: "create_stay",
          reason: "Housing for the Olympics candidate -- nights don't match the travel window yet, on purpose",
          data: {
            scenario: { ref: "olympics-scn" },
            location: { ref: "olympics-village" },
            startDate: "2027-07-03",
            nights: 5,
            kind: "independent",
            informationState: "estimate",
          },
        },
        {
          op: "create_movement",
          reason: "Outbound leg for the Olympics candidate",
          data: {
            scenario: { ref: "olympics-scn" },
            sequence: 1,
            fromLocation: { id: home.id },
            toLocation: { ref: "olympics-village" },
            departDate: "2027-07-03",
            arriveDate: "2027-07-03",
            mode: "plane",
            informationState: "estimate",
          },
        },
      ],
    };

    await page.goto("/export");
    await page.getByRole("link", { name: "Import research" }).click();
    await expect(page).toHaveURL("/import");

    await page.getByLabel("Proposals to review").fill(JSON.stringify(batch, null, 2));
    await page.getByRole("button", { name: "Review proposals", exact: true }).click();
    await expect(page).toHaveURL(/\/import\/[0-9a-f-]{36}$/);
    batchUrl = new URL(page.url()).pathname;
  });

  await test.step("Overview says proposals are waiting, and nothing is written yet", async () => {
    await page.goto("/");
    await expect(page.getByRole("link", { name: "13 research proposals waiting for review" })).toBeVisible();
    await page.goto("/scenarios");
    await expect(scenarioCard(page, "Olympics 2028")).toHaveCount(0);
    await page.goto("/");
    // The notice carries the dashboard's selection, so /import opens on
    // the trip you were looking at.
    await page.getByRole("link", { name: "13 research proposals waiting for review" }).click();
    await expect(page).toHaveURL(/\/import\?trip=[0-9a-f-]{36}&scenario=/);
    await page.getByRole("link", { name: "Olympics research session" }).click();
    await expect(page).toHaveURL(batchUrl);
  });

  await test.step("the review shows current next to proposed, the source, and what's stale", async () => {
    await expect(proposalCard(page, 1).getByRole("link", { name: "https://example.com/fares" })).toBeVisible();
    await expect(proposalCard(page, 3).getByText("Waiting on item 2 (new event)")).toBeVisible();
    await expect(proposalCard(page, 4).getByText(/Fictional fare tracker \(item 1 of this batch, pending\)/).first()).toBeVisible();

    const update = proposalCard(page, 7);
    await expect(update.getByText("Change budget line: Flight deposit")).toBeVisible();
    await expect(update.getByText("110 → 105")).toBeVisible();
    await expect(update.getByText("Reason: Fare dropped")).toBeVisible();

    const stale = proposalCard(page, 8);
    await expect(stale.getByText("Out of date")).toBeVisible();
    await expect(stale.getByText(/Changed since this was written: Minimum is now 90, the proposal expected 50/)).toBeVisible();
    // Reject-only: a stale proposal is never applied over the value that moved.
    await expect(stale.getByRole("button", { name: "Approve", exact: true })).toHaveCount(0);
  });

  await test.step("reject one budget line on its own, with a reason", async () => {
    const meals = proposalCard(page, 6);
    await meals.getByRole("button", { name: "Reject", exact: true }).click();
    await meals.getByLabel("Reason for rejecting this").fill("Not budgeting meals yet");
    await meals.getByRole("button", { name: "Reject", exact: true }).click();
    await expect(proposalCard(page, 6).getByText("Rejected: Not budgeting meals yet")).toBeVisible();
  });

  await test.step("reject a scenario together with the line that depends on it", async () => {
    const abandoned = proposalCard(page, 9);
    await abandoned.getByRole("button", { name: "Reject", exact: true }).click();
    await expect(abandoned.getByText(/One item depends on this: item 10 \(new budget line\)/)).toBeVisible();
    await abandoned.getByLabel("Reason for rejecting this").fill("Dropping this idea");
    await abandoned.getByLabel("Reject them too, with this reason").check();
    await abandoned.getByRole("button", { name: "Reject", exact: true }).click();

    await expect(proposalCard(page, 9).getByText("Rejected: Dropping this idea")).toBeVisible();
    await expect(proposalCard(page, 10).getByText("Rejected: Rejected with item 9, which it depends on: Dropping this idea")).toBeVisible();
  });

  await test.step("approve all ready: the chain goes through in one click, the stale one stays", async () => {
    await page.getByRole("button", { name: /Approve all ready/ }).click();
    await expect(page.getByRole("status")).toHaveText("Approved 9 items.");

    for (const n of [1, 2, 3, 4, 5, 7, 11, 12, 13]) {
      await expect(proposalCard(page, n).getByText("Approved -- written to your plan.")).toBeVisible();
    }
    await expect(proposalCard(page, 8).getByText("Out of date")).toBeVisible();
  });

  await test.step("reject the stale update", async () => {
    const stale = proposalCard(page, 8);
    await stale.getByRole("button", { name: "Reject", exact: true }).click();
    await stale.getByLabel("Reason for rejecting this").fill("Minimum moved; asking for a fresh proposal");
    await stale.getByRole("button", { name: "Reject", exact: true }).click();
    await expect(proposalCard(page, 8).getByText("Rejected: Minimum moved; asking for a fresh proposal")).toBeVisible();
    // Nothing left pending: the batch-wide buttons go away.
    await expect(page.getByRole("button", { name: /Approve all ready/ })).toHaveCount(0);
  });

  // The import path checks a proposal against the form it would have
  // gone through (Zod validation) -- never against the 6.4 scenario
  // checks (stay-nights-match-window and friends), which stay warnings
  // everywhere else too. A stay whose nights don't fit the trip's
  // travel window must still approve; the mismatch should only show up
  // afterward, on the Scenario Overview, same as it would for a stay
  // entered by hand.
  await test.step("an import that produces a 6.4 warning still approves -- those checks are warnings, not blocks", async () => {
    const after = await (await page.request.get("/export/download")).json();
    const olympics = after.data.scenarios.find((s: { name: string }) => s.name === "Olympics 2028");
    const olympicsVillage = after.data.locations.find((l: { name: string }) => l.name === "Olympics village");
    expect(after.data.stays.some((s: { locationId: string }) => s.locationId === olympicsVillage?.id)).toBe(true);

    await page.goto(`/scenario?scenario=${olympics.id}`);
    await expect(page.getByText("Stays total 5 nights, but the travel window is 11 nights.")).toBeVisible();
  });

  await test.step("what was approved is in the plan, and nothing else", async () => {
    await page.goto("/");
    await expect(page.getByRole("link", { name: /research proposals? waiting for review/ })).toHaveCount(0);

    await page.goto("/budget-lines");
    await expect(budgetLineRow(page, "Flight deposit").getByText("€105.00")).toBeVisible();

    await page.goto("/scenarios");
    await expect(scenarioCard(page, "Olympics 2028").getByText("Fictional Choir Olympics 2028")).toBeVisible();
    await expect(scenarioCard(page, "Abandoned idea")).toHaveCount(0);

    // The budget page's own scenario switcher; wait for its navigation
    // before looking for the lines.
    await page.goto("/budget-lines");
    await page.getByRole("link", { name: "Olympics 2028", exact: true }).click();
    await expect(page).toHaveURL(/[?&]scenario=[0-9a-f-]{36}/);
    await expect(budgetLineRow(page, "Olympics flights")).toBeVisible();
    await expect(budgetLineRow(page, "Olympics lodging")).toBeVisible();
    await expect(budgetLineRow(page, "Olympics meals")).toHaveCount(0);
  });

  await test.step("export my data and check its contents", async () => {
    await page.goto("/");
    await page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Export" }).click();
    await expect(page).toHaveURL("/export");

    const downloadPromise = page.waitForEvent("download");
    await page.getByRole("link", { name: "Download my data" }).click();
    const download = await downloadPromise;

    expect(download.suggestedFilename()).toMatch(/^trip-planner-export-\d{4}-\d{2}-\d{2}\.json$/);

    const path = await download.path();
    const exported = JSON.parse(readFileSync(path!, "utf-8"));

    expect(typeof exported.exportedAt).toBe("string");
    expect(exported.schemaVersion).toBe(11);
    // The one activity added and then deleted earlier in the journey is gone.
    expect(exported.data.activities).toEqual([]);
    expect(exported.data.trips[0]).toMatchObject({ departureDate: "2029-11-03", returnDate: "2029-11-14" });

    const cardiff = exported.data.locations.find((l: { name: string }) => l.name === "Cardiff");
    const home = exported.data.locations.find((l: { name: string }) => l.name === "Home");
    const exportedStay = exported.data.stays.find((stay: { locationId: string }) => stay.locationId === cardiff?.id);
    expect(exportedStay).toMatchObject({ nights: 11, kind: "event" });
    // Missing from the export from Phase 6.6 until schema version 11.
    expect(
      exported.data.accommodationOptions.find(
        (option: { propertyName: string }) => option.propertyName === "Hotel e2e",
      ),
    ).toMatchObject({ label: "A-e2e-1", stayId: exportedStay.id });
    expect(
      exported.data.movements.some(
        (movement: { fromLocationId: string; toLocationId: string }) =>
          movement.fromLocationId === home?.id && movement.toLocationId === cardiff?.id,
      ),
    ).toBe(true);
    const dateless = exported.data.events.find(
      (event: { name: string }) => event.name === "Global Choir Festival (host TBA)",
    );
    expect(dateless.startDate).toBeNull();
    expect(dateless.city).toBeNull();

    expect(
      exported.data.savingsEntries.some((entry: { note: string | null }) => entry.note === "For the export check"),
    ).toBe(true);
    expect(
      exported.data.payments.some((payment: { description: string }) => payment.description === "Registration fee"),
    ).toBe(true);
    const flightDeposit = exported.data.budgetLines.find(
      (line: { description: string }) => line.description === "Flight deposit",
    );
    expect(flightDeposit.confidence).toBe("medium");
    expect(
      exported.data.budgetLines.find((line: { description: string }) => line.description === "Registration fee")
        .confidence,
    ).toBeNull();
    expect(exported.data.changeLog.length).toBeGreaterThan(0);

    // The import: approved writes are Claude's, each with its proposal's
    // reason; every rejection is recorded with its own.
    type LogEntry = {
      tableName: string;
      action: string;
      actor: string;
      reason: string | null;
      newData: Record<string, unknown> | null;
    };
    const log: LogEntry[] = exported.data.changeLog;
    expect(
      log.some(
        (e) =>
          e.tableName === "budget_lines" &&
          e.action === "insert" &&
          e.actor === "claude" &&
          e.reason === "Fare research for the Olympics" &&
          e.newData?.description === "Olympics flights",
      ),
    ).toBe(true);
    expect(
      log.some(
        (e) =>
          e.tableName === "budget_lines" &&
          e.action === "update" &&
          e.actor === "claude" &&
          e.reason === "Fare dropped" &&
          Number(e.newData?.amount_target) === 105,
      ),
    ).toBe(true);
    expect(
      log.some((e) => e.tableName === "scenarios" && e.action === "insert" && e.actor === "claude" && e.reason === "One scenario per candidate"),
    ).toBe(true);
    for (const reason of ["Not budgeting meals yet", "Dropping this idea", "Minimum moved; asking for a fresh proposal"]) {
      expect(
        log.some((e) => e.tableName === "proposal_items" && e.action === "update" && e.actor === "app" && e.reason === reason),
      ).toBe(true);
    }
    // Never a Claude-originated write without a reason.
    expect(log.filter((e) => e.actor === "claude").every((e) => e.reason)).toBe(true);
    // Nothing from a rejected proposal was written.
    expect(exported.data.budgetLines.some((l: { description: string }) => l.description === "Olympics meals")).toBe(false);
    expect(exported.data.scenarios.some((s: { name: string }) => s.name === "Abandoned idea")).toBe(false);

    const proposals: { position: number; status: string; decisionReason: string | null }[] = exported.data.proposalItems;
    expect(proposals.filter((p) => p.status === "approved")).toHaveLength(9);
    expect(proposals.filter((p) => p.status === "rejected")).toHaveLength(4);
    expect(proposals.find((p) => p.position === 9)!.decisionReason).toBe(
      "Rejected with item 9, which it depends on: Dropping this idea",
    );
    expect(exported.data.proposalBatches[0].note).toBe("Olympics research session");
  });

  // Phase 6.10: more than one trip. Run last, after every earlier step
  // that assumed a single trip (including the export check above, which
  // reads exported.data.trips[0] and would stop being Thornmere 2029
  // once a second trip's own row order became a factor) -- the trip
  // pill this adds to every later page would also collide by name with
  // the "Thornmere 2029" scenario pill visible since the Olympics batch
  // above, so nothing here clicks a pill by that text; it navigates by
  // URL/nav link instead, the same way a trip id is captured everywhere
  // else in this file.
  let firstTripId: string;
  let secondTripId: string;

  await test.step("create a second trip from /trips, and the selection survives a nav click", async () => {
    await page.goto("/");
    firstTripId = new URL(
      (await page.getByRole("link", { name: "Manage trips" }).getAttribute("href"))!,
      "http://x",
    ).searchParams.get("trip")!;

    await page.getByRole("link", { name: "Manage trips" }).click();
    await expect(page).toHaveURL(new RegExp(`/trips\\?trip=${firstTripId}`));
    await expect(page.getByText("Thornmere 2029").first()).toBeVisible();

    await page.getByLabel("Trip name").fill("Second trip 2030");
    await page.getByRole("button", { name: "Create trip", exact: true }).click();
    const secondTripCard = page.locator("div.rounded-xl").filter({ hasText: "Second trip 2030" });
    await expect(secondTripCard).toBeVisible();

    await secondTripCard.getByRole("link", { name: "Go to trip" }).click();
    await expect(page.getByText("Add an event")).toBeVisible();
    secondTripId = new URL(page.url()).searchParams.get("trip")!;
    expect(secondTripId).not.toBe(firstTripId);

    // Also waits for the nav to hydrate: its prerendered fallback has no
    // query, and clicking that one would drop the selection.
    const paymentsLink = page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Payments" });
    await expect(paymentsLink).toHaveAttribute("href", new RegExp(`trip=${secondTripId}`));
    await paymentsLink.click();
    await expect(page).toHaveURL(new RegExp(`/payments\\?trip=${secondTripId}`));

    // Switching trips drops the stale scenario id: this trip has none of
    // its own, so going back resolves Thornmere 2029's first scenario,
    // not an error and not the new trip's (empty) one.
    await page.goto(`/?trip=${firstTripId}`);
    await expect(page.getByText("Required each payday")).toBeVisible();
  });

  await test.step("rename and confirm the second trip, with a reason", async () => {
    await page.goto("/trips");
    const secondTripCard = page.locator("div.rounded-xl").filter({ hasText: "Second trip 2030" });
    await secondTripCard.getByRole("button", { name: "Edit", exact: true }).click();
    await secondTripCard.getByLabel("New name").fill("Second trip, renamed");
    await secondTripCard.getByLabel("Status").selectOption({ label: "Confirmed" });
    await secondTripCard.getByLabel("Reason for this change").fill("Choir confirmed we're going");
    await secondTripCard.getByRole("button", { name: "Save", exact: true }).click();

    await expect(page.locator("div.rounded-xl").filter({ hasText: "Second trip, renamed" })).toBeVisible();
    await expect(page.locator("div.rounded-xl").filter({ hasText: "Second trip, renamed" }).getByText("Confirmed")).toBeVisible();
  });

  await test.step("propose a new trip and a status change for it through /import", async () => {
    const before = await (await page.request.get("/export/download")).json();
    const firstTrip = before.data.trips.find((t: { id: string }) => t.id === firstTripId);
    expect(firstTrip.status).toBe("planning");

    const batch = {
      format: "trip-planner-proposals",
      version: 1,
      note: "A third trip, proposed",
      items: [
        {
          op: "create_trip",
          ref: "third-trip",
          reason: "Another candidate the choir is weighing",
          data: { name: "Imported trip 2031" },
        },
        {
          op: "update_trip",
          target: firstTripId,
          reason: "Thornmere is on",
          changes: { status: { from: "planning", to: "confirmed" } },
        },
      ],
    };

    // With no ?trip=, /import falls back to whichever trip sortTrips()
    // puts first -- Thornmere 2029, the only one with a departure date --
    // and its banner says so before anything is pasted.
    await page.goto("/import");
    await expect(page.getByTestId("import-trip")).toContainText("Thornmere 2029");

    await page.getByLabel("Proposals to review").fill(JSON.stringify(batch, null, 2));
    await page.getByRole("button", { name: "Review proposals", exact: true }).click();
    await expect(page).toHaveURL(/\/import\/[0-9a-f-]{36}$/);

    await expect(proposalCard(page, 1).getByText("New trip")).toBeVisible();
    const update = proposalCard(page, 2);
    await expect(update.getByText("Change trip: Thornmere 2029")).toBeVisible();
    await expect(update.getByText("Planning → Confirmed")).toBeVisible();

    await page.getByRole("button", { name: /Approve all ready/ }).click();
    // Not the status banner: both items approve and nothing is left
    // pending, so (same as the earlier chain-approval step's own note)
    // the whole form -- banner included -- unmounts on the next render.
    await expect(proposalCard(page, 1).getByText("Approved -- written to your plan.")).toBeVisible();
    await expect(proposalCard(page, 2).getByText("Approved -- written to your plan.")).toBeVisible();
  });

  await test.step("the imported trip and status change are both in the plan", async () => {
    await page.goto("/trips");
    await expect(page.locator("div.rounded-xl").filter({ hasText: "Imported trip 2031" })).toBeVisible();
    await expect(
      page.locator("div.rounded-xl").filter({ hasText: "Thornmere 2029" }).getByText("Confirmed"),
    ).toBeVisible();
  });

  // The production bug this guards: a create_scenario meant for a newer,
  // undated trip landed on the first-sorted one, because /import had no
  // way to pick another. Pick the second trip on /import itself, and the
  // scenario has to end up there -- and nowhere on Thornmere 2029.
  await test.step("a batch attaches to the trip picked on /import, not the first-sorted one", async () => {
    await page.goto("/import");
    await expect(page.getByTestId("import-trip")).toContainText("Thornmere 2029");

    await page.getByRole("link", { name: "Second trip, renamed", exact: true }).click();
    await expect(page).toHaveURL(new RegExp(`/import\\?trip=${secondTripId}`));
    await expect(page.getByTestId("import-trip")).toContainText("Second trip, renamed");

    const batch = {
      format: "trip-planner-proposals",
      version: 1,
      note: "Research for the second trip",
      items: [{ op: "create_scenario", reason: "First idea for the second trip", data: { name: "Picked-trip scenario" } }],
    };
    await page.getByLabel("Proposals to review").fill(JSON.stringify(batch, null, 2));
    await page.getByRole("button", { name: "Review proposals", exact: true }).click();
    await expect(page).toHaveURL(/\/import\/[0-9a-f-]{36}$/);
    await expect(page.getByTestId("batch-trip")).toContainText("Second trip, renamed");

    await page.getByRole("button", { name: /Approve all ready/ }).click();
    await expect(proposalCard(page, 1).getByText("Approved -- written to your plan.")).toBeVisible();

    const after = await (await page.request.get("/export/download")).json();
    const created = after.data.scenarios.find((s: { name: string }) => s.name === "Picked-trip scenario");
    expect(created.tripId).toBe(secondTripId);

    // The back link keeps the batch's trip chosen.
    await page.getByRole("link", { name: "← Import research" }).click();
    await expect(page).toHaveURL(new RegExp(`/import\\?trip=${secondTripId}`));
    await expect(page.getByTestId("import-trip")).toContainText("Second trip, renamed");
  });
});
