// Fixed price help is a service fee plus extra costs. The fee charged is the
// live services table when it has loaded, otherwise the in app fallback.
// Extra costs are never added to the amount paid today. They are agreed first.

const EXTRA_DETAIL = {
  documents: "Official or additional fees, such as registry, notarisation or courier charges, are extra.",
  land: "Deeds office or other official fees are extra.",
  family: "Anything beyond the visit is extra.",
  errand: "Official charges or other costs are extra.",
  shopping: "The cost of the goods is extra.",
  property: "Time beyond the included visit is extra.",
  urgent: "Time beyond the included visit is extra.",
  funeral: "Costs beyond the service fee are extra.",
};

const AGREE = "We agree any extra cost with you before the job goes ahead.";

export function extraLines(serviceId) {
  const specific = EXTRA_DETAIL[serviceId] || "Any costs beyond the service fee are extra.";
  return [{ label: "Extra costs", detail: `${specific} ${AGREE}` }];
}

export function quoteFor(serviceId, prices, services, fees, notes) {
  const s = (services || []).find((x) => x.id === serviceId);
  const live = prices && prices[serviceId];
  const quote = live ? Boolean(live.quote) : Boolean(s && s.quote);
  const rawFee = live && live.fee != null ? Number(live.fee) : fees ? fees[serviceId] : null;
  const fee = rawFee == null || Number.isNaN(Number(rawFee)) ? null : Number(rawFee);
  const note = live && live.note != null && String(live.note).trim() !== ""
    ? live.note
    : notes ? notes[serviceId] : null;
  const label = (live && live.label) || (s && s.label) || "This service";
  return {
    id: serviceId,
    label,
    quote,
    payNow: quote || fee == null ? null : fee,
    extras: quote ? [] : extraLines(serviceId),
    note: quote ? note : null,
  };
}
