// Pure helpers for the client rebooking flow. No React, no network.
// Prices passed in come from the live services table, with the app fallback
// only when that row has not loaded.

const FRIENDLY = {
  documents: "Document collection",
  errand: "Errand",
  family: "Welfare check",
  shopping: "Grocery drop",
  property: "Property check",
  land: "Land title check",
  urgent: "Urgent support",
  funeral: "Funeral care",
  doctor: "Doctor home visit",
  ambulance: "Ambulance call out",
  legal: "Legal help",
  careplan: "Monthly care plan",
  other: "Something else",
};

// Paid job statuses already stored on requests. Proof sent is not its own
// database status: it lights up with completed, because finishing a job is
// when the photo report goes to the client.
const RANK = {
  requested: 0,
  assigned: 1,
  in_progress: 2,
  completed: 3,
};

export const CLIENT_JOURNEY = [
  { id: "booked", label: "Booked", minRank: 0 },
  { id: "assigned", label: "Agent assigned", minRank: 1 },
  { id: "on_the_way", label: "On the way", minRank: 2 },
  { id: "done", label: "Done", minRank: 3 },
  { id: "proof", label: "Proof sent", minRank: 3 },
];

export const CLIENT_STATUS_LABEL = {
  requested: "Booked",
  assigned: "Agent assigned",
  in_progress: "On the way",
  completed: "Done",
};

export function bookingTitle(serviceId, label, personName) {
  const what = FRIENDLY[serviceId] || label || "Help";
  const name = (personName || "").trim();
  return name ? `${what} for ${name}` : what;
}

export function tracksPaidJob(status) {
  return Object.prototype.hasOwnProperty.call(RANK, status);
}

export function clientJourney(status) {
  const rank = tracksPaidJob(status) ? RANK[status] : -1;
  return CLIENT_JOURNEY.map((step) => ({
    step: step.id,
    label: step.label,
    done: rank >= step.minRank,
  }));
}

// A fixed price the client can pay again without waiting for a quote.
export function repeatableFee(meta, prices, fallbackFees) {
  if (!meta || meta.quote) return null;
  const live = prices && prices[meta.id];
  if (live && live.quote) return null;
  const raw = live ? Number(live.fee) : Number(fallbackFees?.[meta.id]);
  if (!Number.isFinite(raw) || raw <= 0) return null;
  return raw;
}

export function buildPriceBreakdown({ serviceId, label, fee, note, quote }) {
  const numeric = fee == null || fee === "" ? null : Number(fee);
  if (quote || numeric == null || Number.isNaN(numeric)) {
    return {
      quote: true,
      lines: [],
      totalNow: null,
      note: note || "We will send you a price before you pay.",
      exact: "Tell us what you need and we will reply with a price. Nothing to pay until you accept it.",
    };
  }

  const lines = [
    {
      id: "service",
      label: `${label || "Service"} service fee`,
      amount: numeric,
      extra: false,
      detail: null,
    },
  ];

  let exact = "This is the exact amount you pay now.";
  if (note && serviceId !== "documents" && serviceId !== "shopping") {
    exact = "This is the exact amount you pay now. " + note;
  }

  if (serviceId === "documents") {
    lines.push({
      id: "official",
      label: "Official or additional fees",
      amount: 0,
      extra: true,
      detail: "Kept separate so they are never hidden inside the service fee. None are due today. If an office charges a fee, we tell you that amount before it is added.",
    });
    exact = "This is the exact amount you pay now. Official or additional fees are listed on their own, and none are due today.";
  } else if (serviceId === "shopping") {
    lines.push({
      id: "goods",
      label: "Cost of goods",
      amount: null,
      extra: true,
      detail: "Not part of what you pay now. We agree the cost of the groceries or gifts with you before anyone spends it.",
    });
    exact = "This is the exact amount you pay now. The cost of goods is separate, and only after you agree.";
  }

  return {
    quote: false,
    lines,
    totalNow: numeric,
    note: serviceId === "documents" || serviceId === "shopping" ? null : (note || null),
    exact,
  };
}

export function draftFromPerson(person, meta) {
  return {
    repeat: true,
    personId: person.id,
    service: meta.id,
    title: bookingTitle(meta.id, meta.label, person.name),
    city: person.town || "",
    notes: person.notes || "",
  };
}

export function draftFromRequest(request, person, meta) {
  const name = person?.name || "";
  return {
    repeat: true,
    personId: person?.id || request.personId || null,
    service: request.service,
    title: name
      ? bookingTitle(request.service, meta?.label, name)
      : (request.title || bookingTitle(request.service, meta?.label, "")),
    city: person?.town || request.city || "",
    notes: person ? (person.notes || "") : (request.notes || ""),
  };
}

export function isMissingPeopleTable(error) {
  const msg = `${error?.message || ""} ${error?.code || ""} ${error?.details || ""}`.toLowerCase();
  return (
    msg.includes("saved_people")
    || msg.includes("pgrst205")
    || msg.includes("42p01")
    || msg.includes("schema cache")
    || msg.includes("does not exist")
  );
}

export function isMissingPersonColumn(error) {
  const msg = `${error?.message || ""} ${error?.code || ""}`.toLowerCase();
  return msg.includes("person_id");
}

export const REFERRAL_NOTE = "Refer a friend abroad, you both get £10 off";
