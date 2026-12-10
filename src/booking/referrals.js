import { supabase } from "../supabaseClient";
import {
  PREVIEW_CODES,
  loadPreviewMade,
  loadPreviewReferral,
  savePreviewReferral,
} from "./previewStore";

export const REFERRAL_NOTE = "Refer a friend abroad. When their first job is done, you both get £10 off your next job or a free small errand.";
export const REWARD_GBP = 10;

const PAID_PIPELINE = ["requested", "assigned", "in_progress", "completed", "refunded", "payment_review"];

export function referralCodeFromName(fullName) {
  const first = String(fullName || "").trim().split(/\s+/)[0] || "Friend";
  const letters = first.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^A-Za-z]/g, "").toUpperCase() || "FRIEND";
  const digits = String(Math.floor(Math.random() * 100)).padStart(2, "0");
  return `${letters}${digits}`;
}

export function normalizeCode(code) {
  return String(code || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
}

export function hasPaidJob(requests) {
  return (requests || []).some((r) => r.paid || PAID_PIPELINE.includes(r.status));
}

function missingReferralStore(error) {
  if (!error) return false;
  const msg = `${error.code || ""} ${error.message || ""} ${error.details || ""}`.toLowerCase();
  return error.code === "42P01"
    || error.code === "PGRST202"
    || error.code === "PGRST205"
    || msg.includes("referrals")
    || msg.includes("referral_code")
    || msg.includes("ensure_referral_code")
    || msg.includes("redeem_referral_code")
    || msg.includes("schema cache")
    || msg.includes("could not find");
}

function friendlyError(error) {
  const msg = (error && (error.message || error.details)) || "We could not save that code.";
  return msg.replace(/^.*ERROR:\s*/i, "").replace(/\s+/g, " ").trim();
}

export async function ensureReferralCode(profile, { preview = false } = {}) {
  if (preview) return profile.referral_code || referralCodeFromName(profile.full_name || "Friend");
  if (profile.referral_code) return profile.referral_code;
  const rpc = await supabase.rpc("ensure_referral_code");
  if (!rpc.error && rpc.data) return rpc.data;
  if (rpc.error && !missingReferralStore(rpc.error)) {
    // Column may still exist even when the function is not there yet.
  }
  for (let i = 0; i < 6; i += 1) {
    const code = referralCodeFromName(profile.full_name);
    const { error } = await supabase
      .from("profiles")
      .update({ referral_code: code })
      .eq("id", profile.id)
      .is("referral_code", null);
    if (!error) return code;
    if (missingReferralStore(error)) return "";
  }
  const { data } = await supabase.from("profiles").select("referral_code").eq("id", profile.id).maybeSingle();
  return (data && data.referral_code) || "";
}

export async function loadReferralState(clientId, { preview = false } = {}) {
  if (preview) {
    return { mine: loadPreviewReferral(clientId), made: loadPreviewMade(clientId), remote: false };
  }
  const mineRes = await supabase.from("referrals").select("*").eq("referred_id", clientId).maybeSingle();
  const madeRes = await supabase.from("referrals").select("*").eq("referrer_id", clientId).order("created_at", { ascending: false });
  if ((mineRes.error && missingReferralStore(mineRes.error)) || (madeRes.error && missingReferralStore(madeRes.error))) {
    return { mine: null, made: [], remote: false };
  }
  return {
    mine: mineRes.error ? null : mineRes.data,
    made: madeRes.error ? [] : (madeRes.data || []),
    remote: !mineRes.error,
  };
}

function redeemPreview({ clientId, ownCode, code, requestId }) {
  const normalized = normalizeCode(code);
  if (!normalized) return { error: "Enter your friend's code." };
  if (ownCode && normalized === normalizeCode(ownCode)) return { error: "You cannot use your own code." };
  const owner = PREVIEW_CODES[normalized];
  if (!owner) return { error: "That code is not recognised." };
  if (owner.id === clientId) return { error: "You cannot use your own code." };
  const existing = loadPreviewReferral(clientId);
  if (existing && existing.status && existing.status !== "pending") {
    return { error: "A referral is already saved on your account." };
  }
  const row = {
    id: `local-${Date.now()}`,
    code: normalized,
    status: "pending",
    request_id: requestId,
    referrer_name: owner.name,
    referred_id: clientId,
    reward_gbp: REWARD_GBP,
  };
  savePreviewReferral(clientId, row);
  return { referral: row };
}

export async function redeemReferral({ code, requestId, preview = false, clientId, ownCode }) {
  if (!normalizeCode(code)) return { error: null, skipped: true };
  if (preview) return redeemPreview({ clientId, ownCode, code, requestId });
  if (ownCode && normalizeCode(code) === normalizeCode(ownCode)) {
    return { error: "You cannot use your own code." };
  }
  const { data, error } = await supabase.rpc("redeem_referral_code", {
    p_code: normalizeCode(code),
    p_request_id: requestId,
  });
  if (error) {
    if (missingReferralStore(error)) {
      return { error: "Referral codes are not switched on in the database yet. You can pay without a code, and our team can note it once the update is in place." };
    }
    return { error: friendlyError(error) };
  }
  return { referral: data };
}

export function referralStatusLine(row) {
  if (!row) return "";
  const name = row.referred_name || "Your friend";
  if (row.status === "rewarded") return `£10 has been applied for you and ${name}.`;
  if (row.status === "ready") {
    return `£10 is ready for you and ${name}. We will take it off your next job, or book a free small errand. Our team applies this by hand.`;
  }
  return `${name} used your code. You both get £10 once their first job is finished and the payment has cleared.`;
}
