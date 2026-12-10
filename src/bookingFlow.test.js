import test from "node:test";
import assert from "node:assert/strict";
import {
  bookingTitle,
  buildPriceBreakdown,
  clientJourney,
  draftFromPerson,
  isMissingPeopleTable,
  repeatableFee,
} from "./bookingFlow.js";

test("document collection shows a £45 service fee and official fees as extra", () => {
  const price = buildPriceBreakdown({
    serviceId: "documents",
    label: "Document collection",
    fee: 45,
    note: "Per task",
    quote: false,
  });
  assert.equal(price.quote, false);
  assert.equal(price.totalNow, 45);
  assert.equal(price.lines[0].label, "Document collection service fee");
  assert.equal(price.lines[0].amount, 45);
  assert.equal(price.lines[1].id, "official");
  assert.equal(price.lines[1].label, "Official or additional fees");
  assert.equal(price.lines[1].amount, 0);
  assert.equal(price.lines[1].extra, true);
  assert.match(price.exact, /exact amount you pay now/i);
});

test("shopping keeps the service fee exact and lists goods as extra", () => {
  const price = buildPriceBreakdown({
    serviceId: "shopping",
    label: "Grocery drop",
    fee: 45,
    note: "Plus cost of goods",
    quote: false,
  });
  assert.equal(price.totalNow, 45);
  assert.equal(price.lines[1].id, "goods");
  assert.equal(price.lines[1].amount, null);
});

test("quote services have no amount due", () => {
  const price = buildPriceBreakdown({
    serviceId: "other",
    label: "Something else",
    fee: 0,
    note: "",
    quote: true,
  });
  assert.equal(price.quote, true);
  assert.equal(price.totalNow, null);
});

test("tracking follows the existing paid statuses and marks proof with done", () => {
  assert.deepEqual(clientJourney("requested").map((s) => s.done), [true, false, false, false, false]);
  assert.deepEqual(clientJourney("assigned").map((s) => s.label), [
    "Booked",
    "Agent assigned",
    "On the way",
    "Done",
    "Proof sent",
  ]);
  assert.deepEqual(clientJourney("in_progress").map((s) => s.done), [true, true, true, false, false]);
  assert.deepEqual(clientJourney("completed").map((s) => s.done), [true, true, true, true, true]);
  assert.equal(clientJourney("pending_payment").every((s) => s.done === false), true);
  assert.equal(clientJourney("quote_requested").every((s) => s.done === false), true);
});

test("one tap draft uses the person's usual service, town, and notes", () => {
  const person = {
    id: "p1",
    name: "Amai Tendai",
    town: "Bulawayo",
    notes: "National ID at the registry",
    usualService: "documents",
  };
  const draft = draftFromPerson(person, { id: "documents", label: "Documents" });
  assert.equal(draft.repeat, true);
  assert.equal(draft.personId, "p1");
  assert.equal(draft.service, "documents");
  assert.equal(draft.title, "Document collection for Amai Tendai");
  assert.equal(draft.city, "Bulawayo");
  assert.equal(draft.notes, "National ID at the registry");
  assert.equal(bookingTitle("family", "Family welfare", "Baba Joseph"), "Welfare check for Baba Joseph");
});

test("repeat pay is only offered for a fixed price", () => {
  const fees = { documents: 45, other: 0 };
  assert.equal(repeatableFee({ id: "documents", quote: false }, null, fees), 45);
  assert.equal(repeatableFee({ id: "other", quote: true }, null, fees), null);
  assert.equal(repeatableFee({ id: "documents", quote: false }, { documents: { fee: 45, quote: false } }, fees), 45);
  assert.equal(repeatableFee({ id: "documents", quote: false }, { documents: { fee: 50, quote: true } }, fees), null);
});

test("a missing saved people table is recognisable", () => {
  assert.equal(isMissingPeopleTable({ code: "PGRST205", message: "Could not find the table public.saved_people in the schema cache" }), true);
  assert.equal(isMissingPeopleTable({ message: "permission denied" }), false);
});
