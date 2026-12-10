import { peopleStorageKey } from "./peopleStore";

export const PREVIEW_CODES = {
  RUDO42: { id: "preview-client", name: "Rudo Moyo" },
  TENDAI27: { id: "preview-new", name: "Tendai Ncube" },
};

const reqKey = (clientId) => `dd-preview-requests:${clientId}`;
const mineKey = (clientId) => `dd-preview-referral:${clientId}`;
const madeKey = (clientId) => `dd-preview-made:${clientId}`;

const SEED_REQUESTS = [
  {
    id: "DD-PREVIEW-1",
    service: "documents",
    title: "Documents for Mai Moyo",
    country: "Zimbabwe",
    city: "Bulawayo",
    status: "completed",
    agent: "Thandi K.",
    notes: "Collect the birth certificate from the registry.",
    fee: 45,
    payMethod: "wise",
    paid: true,
    paymentRef: "DD-PRE001",
    personId: "local-mai",
    personName: "Mai Moyo",
    personPhone: "+263 77 123 4567",
    personRelationship: "Mother",
    proofSent: true,
    messages: [{ from: "team", text: "The birth certificate photos are in your email.", time: "Fri 16:40" }],
  },
  {
    id: "DD-PREVIEW-2",
    service: "family",
    title: "Family welfare for Baba Moyo",
    country: "Zimbabwe",
    city: "Filabusi",
    status: "in_progress",
    agent: "Nkosi M.",
    notes: "Call before you arrive. The gate is on the school road.",
    fee: 45,
    payMethod: "card",
    paid: true,
    paymentRef: "DD-PRE002",
    personId: "local-baba",
    personName: "Baba Moyo",
    personPhone: "+263 71 555 0199",
    personRelationship: "Father",
    proofSent: false,
    messages: [{ from: "team", text: "Nkosi is on the way to Filabusi.", time: "Mon 11:05" }],
  },
];

const SEED_MADE = {
  "preview-client": [
    {
      id: "ref-chipo",
      code: "RUDO42",
      referred_name: "Chipo Dube",
      referrer_name: "Rudo Moyo",
      status: "ready",
      reward_gbp: 10,
    },
  ],
};

export function clearPreview(clientId) {
  localStorage.removeItem(peopleStorageKey(clientId));
  localStorage.removeItem(reqKey(clientId));
  localStorage.removeItem(mineKey(clientId));
  localStorage.removeItem(madeKey(clientId));
}

export function loadPreviewRequests(clientId) {
  const raw = localStorage.getItem(reqKey(clientId));
  if (raw) {
    try {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) return parsed;
    } catch (e) { /* reseed */ }
  }
  const seed = clientId === "preview-new" ? [] : SEED_REQUESTS;
  localStorage.setItem(reqKey(clientId), JSON.stringify(seed));
  return seed.map((r) => ({ ...r }));
}

export function savePreviewRequests(clientId, requests) {
  const slim = requests.map(({ log, ...rest }) => rest);
  localStorage.setItem(reqKey(clientId), JSON.stringify(slim));
}

export function loadPreviewReferral(clientId) {
  const raw = localStorage.getItem(mineKey(clientId));
  if (!raw) return null;
  try { return JSON.parse(raw); } catch (e) { return null; }
}

export function savePreviewReferral(clientId, referral) {
  if (!referral) localStorage.removeItem(mineKey(clientId));
  else localStorage.setItem(mineKey(clientId), JSON.stringify(referral));
}

export function loadPreviewMade(clientId) {
  const raw = localStorage.getItem(madeKey(clientId));
  if (raw) {
    try {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) return parsed;
    } catch (e) { /* reseed */ }
  }
  const seed = SEED_MADE[clientId] || [];
  localStorage.setItem(madeKey(clientId), JSON.stringify(seed));
  return seed;
}
