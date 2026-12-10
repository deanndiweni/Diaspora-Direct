import React, { useEffect, useState } from "react";
import { Heart, Gift, Pencil, UserPlus, MapPin, Phone, ArrowRight } from "lucide-react";
import { supabase } from "../supabaseClient";
import {
  C, SERVICES, liveServices, SERVICE_FEES, SERVICE_FEE_NOTES, gbp,
  Button, Card, TopBar, SectionHead,
} from "../App.jsx";
import { quoteFor } from "./pricing";
import { PAY_METHODS, payCta, payMethodLabel } from "./payments";
import { firstName } from "./peopleStore";
import { REFERRAL_NOTE, referralStatusLine, REWARD_GBP } from "./referrals";

const HEAD = "'Lora', serif";
const BODY = "'Poppins', sans-serif";

const RELATIONSHIPS = ["Mother", "Father", "Sister", "Brother", "Grandmother", "Grandfather", "Aunt", "Uncle", "Friend"];

function fieldStyle(extra) {
  return {
    width: "100%",
    boxSizing: "border-box",
    padding: "11px 12px",
    borderRadius: 10,
    border: `1px solid ${C.line}`,
    fontFamily: BODY,
    fontSize: 13.5,
    background: "#fff",
    color: C.charcoal,
    ...extra,
  };
}

function labelStyle(extra) {
  return {
    fontFamily: BODY,
    fontSize: 12,
    fontWeight: 600,
    color: C.charcoalSoft,
    margin: "14px 0 6px",
    ...extra,
  };
}

function priceOf(serviceId, prices) {
  return quoteFor(serviceId, prices, liveServices(prices), SERVICE_FEES, SERVICE_FEE_NOTES);
}

export function draftForPerson(person, prices) {
  const service = person.usualService || "documents";
  const priced = priceOf(service, prices);
  return {
    personId: person.id,
    service,
    title: `${priced.label} for ${person.name}`,
    city: person.town || "",
    notes: person.notes || "",
    payMethod: "wise",
    snapshot: null,
  };
}

export function draftForRequest(request, people, prices) {
  const person = people.find((p) => p.id === request.personId) || null;
  const service = request.service || (person && person.usualService) || "documents";
  const priced = priceOf(service, prices);
  const name = (person && person.name) || request.personName || "";
  return {
    personId: person ? person.id : null,
    service,
    title: name ? `${priced.label} for ${name}` : (request.title || priced.label),
    city: (person && person.town) || request.city || "",
    notes: (person && person.notes) || request.notes || "",
    payMethod: "wise",
    snapshot: person || !request.personName ? null : {
      name: request.personName,
      relationship: request.personRelationship || "",
      phone: request.personPhone || "",
      town: request.city || "",
    },
  };
}

function MethodPicker({ value, onChange }) {
  return (
    <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
      {PAY_METHODS.map((m) => {
        const on = value === m.id;
        return (
          <button
            key={m.id}
            type="button"
            onClick={() => onChange(m.id)}
            style={{
              padding: "10px 8px",
              borderRadius: 10,
              border: `1px solid ${on ? C.teal : C.line}`,
              background: on ? C.tealDark : "#fff",
              color: on ? "#fff" : C.charcoal,
              fontFamily: BODY,
              fontSize: 12.5,
              fontWeight: 600,
              cursor: "pointer",
            }}
          >
            {m.label}
          </button>
        );
      })}
    </div>
  );
}

function PriceBreakdown({ priced }) {
  if (!priced || priced.quote) {
    return (
      <Card>
        <div style={{ fontFamily: HEAD, fontSize: 18, fontWeight: 700, color: C.charcoal, marginBottom: 6 }}>
          We will send a price
        </div>
        <div style={{ fontFamily: BODY, fontSize: 13, color: C.charcoalSoft, lineHeight: 1.55 }}>
          Nothing to pay now. The price will be in pounds sterling. Any extra costs are agreed with you before the job goes ahead.
        </div>
        <div style={{ fontFamily: BODY, fontSize: 12.5, color: C.tealDark, marginTop: 8 }}>
          We cover all of Zimbabwe.
        </div>
      </Card>
    );
  }
  const amount = gbp(priced.payNow);
  return (
    <Card>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: 12 }}>
        <div style={{ fontFamily: HEAD, fontSize: 18, fontWeight: 700, color: C.charcoal }}>You pay now</div>
        <div style={{ fontFamily: "'IBM Plex Mono', monospace", fontSize: 26, fontWeight: 700, color: C.tealDark }}>{amount}</div>
      </div>
      <div style={{ display: "flex", justifyContent: "space-between", gap: 12, marginTop: 10, paddingTop: 10, borderTop: `1px solid ${C.line}` }}>
        <span style={{ fontFamily: BODY, fontSize: 13.5, color: C.charcoal }}>{priced.label} service fee</span>
        <span style={{ fontFamily: "'IBM Plex Mono', monospace", fontSize: 14, fontWeight: 600, color: C.charcoal }}>{amount}</span>
      </div>
      {priced.extras.map((extra) => (
        <div key={extra.label} style={{ marginTop: 10, background: "#FDF6E4", borderRadius: 10, padding: "10px 12px" }}>
          <div style={{ fontFamily: BODY, fontSize: 12.5, fontWeight: 700, color: "#8A6A21" }}>{extra.label}</div>
          <div style={{ fontFamily: BODY, fontSize: 12.5, color: C.charcoal, lineHeight: 1.5, marginTop: 3 }}>{extra.detail}</div>
        </div>
      ))}
      <div style={{ fontFamily: BODY, fontSize: 12, color: C.charcoalSoft, lineHeight: 1.5, marginTop: 10 }}>
        Every client pays in pounds sterling, wherever you live. We do not convert the price. We cover all of Zimbabwe.
      </div>
    </Card>
  );
}

function ReferralField({ value, onChange, ownCode }) {
  return (
    <div style={{ marginTop: 4 }}>
      <div style={labelStyle({ marginTop: 0 })}>FRIEND'S CODE</div>
      <input
        value={value}
        onChange={(e) => onChange(e.target.value.toUpperCase())}
        placeholder="Their code"
        autoCapitalize="characters"
        style={fieldStyle()}
      />
      <div style={{ fontFamily: BODY, fontSize: 12, color: C.charcoalSoft, lineHeight: 1.5, marginTop: 6 }}>
        If this is your first job, enter their code before you pay. You cannot use your own code{ownCode ? ` ${ownCode}` : ""}.
      </div>
    </div>
  );
}

function PersonFields({ value, onChange, prices, showUsual }) {
  const services = liveServices(prices);
  const set = (patch) => onChange({ ...value, ...patch });
  const known = RELATIONSHIPS.includes(value.relationship);
  return (
    <div>
      <div style={labelStyle({ marginTop: 0 })}>NAME</div>
      <input value={value.name} onChange={(e) => set({ name: e.target.value })} placeholder="Their name" style={fieldStyle()} />
      <div style={labelStyle()}>HOW YOU KNOW THEM</div>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
        {RELATIONSHIPS.map((rel) => {
          const on = value.relationship === rel;
          return (
            <button
              key={rel}
              type="button"
              onClick={() => set({ relationship: rel })}
              style={{
                padding: "7px 10px",
                borderRadius: 999,
                border: `1px solid ${on ? C.teal : C.line}`,
                background: on ? C.tealLight : "#fff",
                color: on ? C.tealDark : C.charcoal,
                fontFamily: BODY,
                fontSize: 12,
                cursor: "pointer",
              }}
            >
              {rel}
            </button>
          );
        })}
      </div>
      {!known && (
        <input
          value={value.relationship}
          onChange={(e) => set({ relationship: e.target.value })}
          placeholder="Or type it, for example cousin"
          style={fieldStyle({ marginTop: 8 })}
        />
      )}
      {known && (
        <button type="button" onClick={() => set({ relationship: "" })} style={{ marginTop: 6, background: "none", border: "none", padding: 0, color: C.teal, fontFamily: BODY, fontSize: 12, cursor: "pointer" }}>
          Someone else
        </button>
      )}
      <div style={labelStyle()}>PHONE IN ZIMBABWE</div>
      <input value={value.phone} onChange={(e) => set({ phone: e.target.value })} placeholder="Optional, so the agent can call" style={fieldStyle()} />
      <div style={labelStyle()}>TOWN OR AREA</div>
      <input value={value.town} onChange={(e) => set({ town: e.target.value })} placeholder="Anywhere in Zimbabwe, for example Gweru" style={fieldStyle()} />
      <div style={labelStyle()}>NOTES</div>
      <textarea value={value.notes} onChange={(e) => set({ notes: e.target.value })} rows={3} placeholder="Anything we should remember for next time" style={fieldStyle({ resize: "none" })} />
      {showUsual && (
        <>
          <div style={labelStyle()}>USUAL HELP</div>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
            {services.map((s) => {
              const on = value.usualService === s.id;
              const priced = priceOf(s.id, prices);
              return (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => set({ usualService: s.id })}
                  style={{
                    padding: "7px 10px",
                    borderRadius: 999,
                    border: `1px solid ${on ? C.teal : C.line}`,
                    background: on ? C.tealLight : "#fff",
                    color: on ? C.tealDark : C.charcoal,
                    fontFamily: BODY,
                    fontSize: 12,
                    cursor: "pointer",
                  }}
                >
                  {s.label}{priced.quote || priced.payNow == null ? "" : `, ${gbp(priced.payNow)}`}
                </button>
              );
            })}
          </div>
        </>
      )}
    </div>
  );
}

function emptyPerson() {
  return { name: "", relationship: "Mother", phone: "", town: "", notes: "", usualService: "documents" };
}

function validatePerson(person) {
  if (!person.name.trim()) return "Add their name.";
  if (!person.relationship.trim()) return "Tell us how you know them.";
  if (!person.town.trim()) return "Add the town or area.";
  if (!person.usualService) return "Choose the help you usually book.";
  return "";
}

export function PeopleHomeSection({ people, prices, onBookPerson, onAdd, onManage }) {
  return (
    <>
      <SectionHead>Your people</SectionHead>
      {people.length === 0 && (
        <Card>
          <div style={{ fontFamily: HEAD, fontSize: 18, fontWeight: 700, color: C.charcoal, marginBottom: 4 }}>
            Save someone in Zimbabwe
          </div>
          <div style={{ fontFamily: BODY, fontSize: 13, color: C.charcoalSoft, lineHeight: 1.55, marginBottom: 12 }}>
            Add their name, how you know them, a phone number and their town. We remember the help they usually need, so next time you can book again in one go.
          </div>
          <Button full onClick={onAdd}><UserPlus size={15} /> Add someone</Button>
        </Card>
      )}
      {people.map((person) => {
        const priced = person.usualService ? priceOf(person.usualService, prices) : null;
        const svc = priced ? priced.label : "Choose help";
        return (
          <div
            key={person.id}
            style={{
              background: C.tealDark,
              borderRadius: 18,
              padding: "14px 14px",
              color: "#fff",
              marginBottom: 10,
              boxShadow: "0 10px 24px rgba(12,43,29,0.18)",
            }}
          >
            <div style={{ display: "flex", gap: 12, alignItems: "center" }}>
              <div style={{ width: 46, height: 46, borderRadius: "50%", background: C.marigold, color: "#231A00", display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
                <Heart size={20} />
              </div>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontFamily: HEAD, fontSize: 18, fontWeight: 700 }}>{person.name}</div>
                <div style={{ fontFamily: BODY, fontSize: 12.5, color: "#D6E7DB" }}>
                  {person.relationship}{person.town ? `, ${person.town}` : ""}
                </div>
                <div style={{ fontFamily: BODY, fontSize: 12.5, color: "#fff", marginTop: 2 }}>
                  Usual help: {svc}
                  {priced && !priced.quote && priced.payNow != null ? `, ${gbp(priced.payNow)}` : ""}
                </div>
              </div>
            </div>
            <button
              type="button"
              onClick={() => onBookPerson(person)}
              style={{
                marginTop: 12,
                width: "100%",
                border: "none",
                borderRadius: 999,
                background: C.marigold,
                color: "#231A00",
                fontFamily: BODY,
                fontWeight: 700,
                fontSize: 13.5,
                padding: "10px 12px",
                cursor: "pointer",
              }}
            >
              Book again for {firstName(person.name)}
            </button>
          </div>
        );
      })}
      {people.length > 0 && (
        <div style={{ display: "flex", gap: 8 }}>
          <Button variant="ghost" full onClick={onAdd}><UserPlus size={15} /> Add someone</Button>
          <Button variant="secondary" full onClick={onManage}>Manage</Button>
        </div>
      )}
    </>
  );
}

export function ReferralCard({ code, made, used }) {
  const [copied, setCopied] = useState(false);
  const shareText = code
    ? `${REFERRAL_NOTE} My code is ${code}. https://app.diaspora-direct.com`
    : REFERRAL_NOTE;
  const share = async () => {
    try {
      if (navigator.share) {
        await navigator.share({ title: "Diaspora Direct", text: shareText });
        return;
      }
    } catch (e) {
      if (e && e.name === "AbortError") return;
    }
    try {
      await navigator.clipboard.writeText(shareText);
      setCopied(true);
    } catch (e) {
      setCopied(false);
    }
  };
  return (
    <Card style={{ border: `1px solid ${C.marigold}` }}>
      <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 6 }}>
        <Gift size={18} color={C.marigold} />
        <div style={{ fontFamily: HEAD, fontSize: 18, fontWeight: 700, color: C.charcoal }}>Your code</div>
      </div>
      {code ? (
        <div style={{ fontFamily: "'IBM Plex Mono', monospace", fontSize: 28, fontWeight: 700, letterSpacing: 1, color: C.tealDark }}>{code}</div>
      ) : (
        <div style={{ fontFamily: BODY, fontSize: 13, color: C.charcoalSoft, lineHeight: 1.5 }}>
          Your code will appear here once referral codes are switched on.
        </div>
      )}
      <div style={{ fontFamily: BODY, fontSize: 13.5, color: C.charcoal, lineHeight: 1.55, marginTop: 8 }}>{REFERRAL_NOTE}</div>
      <div style={{ fontFamily: BODY, fontSize: 12, color: C.charcoalSoft, lineHeight: 1.5, marginTop: 6 }}>
        One reward for each new client. It starts once their first job is finished and the payment has cleared. £{REWARD_GBP} for each of you, off the next job or a free small errand. You cannot use your own code.
      </div>
      {code && (
        <div style={{ marginTop: 12 }}>
          <Button full onClick={share}>{copied ? "Copied" : "Share your code"}</Button>
        </div>
      )}
      {used && used.code && (
        <div style={{ fontFamily: BODY, fontSize: 12.5, color: C.charcoal, lineHeight: 1.5, marginTop: 10 }}>
          {used.status === "rewarded"
            ? `Code ${used.code} has been rewarded. £10 has been applied for you both.`
            : used.status === "ready"
              ? `Code ${used.code} is ready. £10 will come off your next job, or you can have a free small errand. Our team applies this by hand.`
              : `Code ${used.code} is saved. You both get £10 when your first job is finished and the payment has cleared.`}
        </div>
      )}
      {made && made.length > 0 && (
        <div style={{ marginTop: 12 }}>
          {made.map((row) => (
            <div key={row.id || row.code + (row.referred_name || "")} style={{ fontFamily: BODY, fontSize: 12.5, color: C.charcoal, lineHeight: 1.45, padding: "8px 0", borderTop: `1px solid ${C.line}` }}>
              {referralStatusLine(row)}
            </div>
          ))}
        </div>
      )}
    </Card>
  );
}

export function PeopleScreen({ initialMode, people, prices, onSave, onDelete, onBook, onBack }) {
  const [mode, setMode] = useState(initialMode || "list");
  const [form, setForm] = useState(() => {
    if (initialMode && initialMode !== "list" && initialMode !== "new") {
      const existing = people.find((p) => p.id === initialMode);
      return existing ? { ...existing } : emptyPerson();
    }
    return emptyPerson();
  });
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [pendingDelete, setPendingDelete] = useState(null);

  const startNew = () => {
    setForm(emptyPerson());
    setError("");
    setMode("new");
  };
  const startEdit = (person) => {
    setForm({ ...person });
    setError("");
    setMode(person.id);
  };
  const save = async () => {
    const problem = validatePerson(form);
    if (problem) { setError(problem); return; }
    setBusy(true);
    setError("");
    try {
      await onSave(mode === "new" ? { ...form, id: undefined } : form);
      setMode("list");
    } catch (e) {
      setError(e.message || "We could not save this person.");
    } finally {
      setBusy(false);
    }
  };
  const remove = async (person) => {
    setBusy(true);
    setError("");
    try {
      await onDelete(person.id);
      setPendingDelete(null);
      setMode("list");
    } catch (e) {
      setError(e.message || "We could not remove this person.");
    } finally {
      setBusy(false);
    }
  };

  if (mode !== "list") {
    const editing = mode !== "new";
    return (
      <div>
        <TopBar title={editing ? "Edit person" : "Add someone"} onBack={() => (initialMode === "list" || !initialMode ? setMode("list") : onBack())} />
        <div style={{ padding: 16 }}>
          <div style={{ fontFamily: BODY, fontSize: 13, color: C.charcoalSoft, lineHeight: 1.5, marginBottom: 8 }}>
            Save someone you look after in Zimbabwe. We cover all of Zimbabwe.
          </div>
          <PersonFields value={form} onChange={setForm} prices={prices} showUsual />
          {error && <div style={{ fontFamily: BODY, fontSize: 12.5, color: C.alert, marginTop: 10 }}>{error}</div>}
          <div style={{ marginTop: 16 }}>
            <Button full disabled={busy} onClick={save}>{busy ? "Saving..." : "Save"}</Button>
          </div>
          {editing && (
            <button type="button" onClick={() => setPendingDelete(form)} style={{ marginTop: 12, width: "100%", background: "none", border: "none", color: C.alert, fontFamily: BODY, fontSize: 13, cursor: "pointer" }}>
              Remove {firstName(form.name)}
            </button>
          )}
        </div>
        {pendingDelete && (
          <div style={{ position: "fixed", inset: 0, background: "rgba(20,20,10,0.45)", display: "flex", alignItems: "center", justifyContent: "center", zIndex: 80, padding: 24 }}>
            <div style={{ background: "#fff", borderRadius: 16, padding: 18, width: "100%", maxWidth: 340 }}>
              <div style={{ fontFamily: HEAD, fontSize: 18, fontWeight: 700, color: C.charcoal, marginBottom: 6 }}>
                Remove {pendingDelete.name}?
              </div>
              <div style={{ fontFamily: BODY, fontSize: 13, color: C.charcoalSoft, lineHeight: 1.5, marginBottom: 14 }}>
                Jobs you already booked stay as they are.
              </div>
              <div style={{ display: "flex", gap: 8 }}>
                <Button variant="ghost" full onClick={() => setPendingDelete(null)}>Keep</Button>
                <Button variant="danger" full onClick={() => remove(pendingDelete)}>Remove</Button>
              </div>
            </div>
          </div>
        )}
      </div>
    );
  }

  return (
    <div>
      <TopBar title="Your people" onBack={onBack} />
      <div style={{ padding: 16 }}>
        {people.length === 0 && (
          <div style={{ fontFamily: BODY, fontSize: 13.5, color: C.charcoalSoft, lineHeight: 1.5, marginBottom: 12 }}>
            No one saved yet. Add the first person you look after back home.
          </div>
        )}
        {people.map((person) => (
          <Card key={person.id}>
            <div style={{ display: "flex", justifyContent: "space-between", gap: 8 }}>
              <div>
                <div style={{ fontFamily: HEAD, fontSize: 17, fontWeight: 700, color: C.charcoal }}>{person.name}</div>
                <div style={{ fontFamily: BODY, fontSize: 12.5, color: C.charcoalSoft, marginTop: 2 }}>
                  {person.relationship}{person.town ? `, ${person.town}` : ""}
                </div>
                {person.phone && (
                  <div style={{ fontFamily: BODY, fontSize: 12.5, color: C.charcoal, marginTop: 4, display: "flex", alignItems: "center", gap: 6 }}>
                    <Phone size={13} color={C.teal} /> {person.phone}
                  </div>
                )}
                <div style={{ fontFamily: BODY, fontSize: 12.5, color: C.tealDark, marginTop: 4 }}>
                  Usual help: {person.usualService ? (SERVICES.find((s) => s.id === person.usualService)?.label || person.usualService) : "Not set"}
                </div>
              </div>
              <button type="button" onClick={() => startEdit(person)} style={{ background: C.tealLight, border: "none", borderRadius: 10, width: 36, height: 36, cursor: "pointer" }}>
                <Pencil size={15} color={C.tealDark} />
              </button>
            </div>
            <div style={{ marginTop: 10 }}>
              <Button full onClick={() => onBook(person)}>Book again for {firstName(person.name)}</Button>
            </div>
          </Card>
        ))}
        {error && <div style={{ fontFamily: BODY, fontSize: 12.5, color: C.alert, marginBottom: 8 }}>{error}</div>}
        <Button full onClick={startNew}><UserPlus size={15} /> Add someone</Button>
      </div>
    </div>
  );
}

export function BookFlow({
  startAt,
  presetService,
  initialDraft,
  people,
  prices,
  showReferral,
  ownCode,
  onCreate,
  onSavePerson,
  onBack,
}) {
  const services = liveServices(prices);
  const [step, setStep] = useState(startAt || "person");
  const [fromConfirm, setFromConfirm] = useState(startAt === "confirm");
  const [personId, setPersonId] = useState(initialDraft?.personId || null);
  const [snapshot, setSnapshot] = useState(initialDraft?.snapshot || null);
  const [service, setService] = useState(initialDraft?.service || presetService || "");
  const [title, setTitle] = useState(initialDraft?.title || "");
  const [titleTouched, setTitleTouched] = useState(Boolean(initialDraft?.title));
  const [city, setCity] = useState(initialDraft?.city || "");
  const [notes, setNotes] = useState(initialDraft?.notes || "");
  const [payMethod, setPayMethod] = useState(initialDraft?.payMethod || "wise");
  const [code, setCode] = useState("");
  const [adding, setAdding] = useState(people.length === 0 && startAt !== "confirm");
  const [form, setForm] = useState(emptyPerson());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    const scroller = document.getElementById("app-scroller");
    if (scroller) scroller.scrollTop = 0;
  }, [step]);

  const person = people.find((p) => p.id === personId) || null;
  const display = person || snapshot;
  const priced = service ? priceOf(service, prices) : null;

  const applyTitle = (nextService, nextName, touched) => {
    if (touched) return;
    const label = nextService ? priceOf(nextService, prices).label : "Help";
    setTitle(nextName ? `${label} for ${nextName}` : label);
  };

  const choosePerson = (p) => {
    const nextService = service || p.usualService || "";
    setPersonId(p.id);
    setSnapshot(null);
    setCity(p.town || "");
    setNotes(p.notes || "");
    if (!service && p.usualService) setService(p.usualService);
    applyTitle(nextService, p.name, titleTouched);
    setAdding(false);
    setError("");
    if (nextService) setStep("confirm");
    else setStep("service");
  };

  const chooseService = (id) => {
    setService(id);
    applyTitle(id, display && display.name, titleTouched);
    setStep("confirm");
  };

  const saveNew = async () => {
    const problem = validatePerson(form);
    if (problem) { setError(problem); return; }
    setBusy(true);
    setError("");
    try {
      const saved = await onSavePerson(form);
      if (!saved) throw new Error("We could not save this person.");
      choosePerson(saved);
    } catch (e) {
      setError(e.message || "We could not save this person.");
    } finally {
      setBusy(false);
    }
  };

  const submit = async () => {
    if (!display || !display.name) { setError("Choose who this is for."); setStep("person"); return; }
    if (!service) { setError("Choose the help they need."); setStep("service"); return; }
    if (!city.trim()) { setError("Add the town or area."); return; }
    if (priced && priced.quote && !notes.trim()) { setError("Tell us what you need so we can price it."); return; }
    if (priced && !priced.quote && priced.payNow == null) { setError("This service has no price yet. Please contact us."); return; }
    setBusy(true);
    setError("");
    const result = await onCreate({
      service,
      title: title.trim() || `${priced.label} for ${display.name}`,
      city: city.trim(),
      notes: notes.trim(),
      payMethod,
      quote: Boolean(priced && priced.quote),
      person: person || {
        id: personId,
        name: display.name,
        relationship: display.relationship || "",
        phone: display.phone || "",
        town: display.town || city,
        usualService: service,
      },
      referralCode: showReferral ? code.trim() : "",
    });
    setBusy(false);
    if (result && result.ok === false) setError(result.error || "We could not book this.");
  };

  if (step === "person") {
    return (
      <div>
        <TopBar title="Who is this for?" onBack={() => (fromConfirm ? setStep("confirm") : onBack())} />
        <div style={{ padding: 16 }}>
          <div style={{ fontFamily: BODY, fontSize: 13.5, color: C.charcoalSoft, lineHeight: 1.5, marginBottom: 12 }}>
            Pick someone you have saved, or add a person in Zimbabwe. We cover the whole country.
          </div>
          {people.map((p) => (
            <Card key={p.id} onClick={() => choosePerson(p)} style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              <div>
                <div style={{ fontFamily: HEAD, fontSize: 16, fontWeight: 700, color: C.charcoal }}>{p.name}</div>
                <div style={{ fontFamily: BODY, fontSize: 12.5, color: C.charcoalSoft }}>{p.relationship}{p.town ? `, ${p.town}` : ""}</div>
              </div>
              <ArrowRight size={16} color={C.charcoalSoft} />
            </Card>
          ))}
          {!adding && (
            <Button variant="ghost" full onClick={() => { setAdding(true); setError(""); }}><UserPlus size={15} /> Someone new</Button>
          )}
          {adding && (
            <Card>
              <div style={{ fontFamily: HEAD, fontSize: 16, fontWeight: 700, color: C.charcoal, marginBottom: 8 }}>Someone new</div>
              <PersonFields value={form} onChange={setForm} prices={prices} showUsual />
              <div style={{ marginTop: 12 }}>
                <Button full disabled={busy} onClick={saveNew}>{busy ? "Saving..." : "Save and continue"}</Button>
              </div>
            </Card>
          )}
          {error && <div style={{ fontFamily: BODY, fontSize: 12.5, color: C.alert, marginTop: 8 }}>{error}</div>}
        </div>
      </div>
    );
  }

  if (step === "service") {
    return (
      <div>
        <TopBar title="What do they need?" onBack={() => setStep("person")} />
        <div style={{ padding: 16 }}>
          {display && (
            <div style={{ fontFamily: BODY, fontSize: 13, color: C.charcoalSoft, marginBottom: 10 }}>
              For {display.name}{display.town ? `, ${display.town}` : ""}
            </div>
          )}
          {services.map((s) => {
            const item = priceOf(s.id, prices);
            return (
              <Card key={s.id} onClick={() => chooseService(s.id)} style={{ display: "flex", gap: 10, alignItems: "center" }}>
                <s.icon size={18} color={C.teal} />
                <div style={{ flex: 1 }}>
                  <div style={{ fontFamily: BODY, fontWeight: 600, fontSize: 14, color: C.charcoal }}>{s.label}</div>
                  <div style={{ fontFamily: BODY, fontSize: 12, color: C.charcoalSoft }}>{s.blurb}</div>
                </div>
                <div style={{ fontFamily: BODY, fontWeight: 700, fontSize: 13, color: C.tealDark }}>
                  {item.quote ? "Get a price" : item.payNow != null ? gbp(item.payNow) : ""}
                </div>
              </Card>
            );
          })}
        </div>
      </div>
    );
  }

  const amount = priced && priced.payNow != null ? gbp(priced.payNow) : "";
  return (
    <div>
      <TopBar title={priced && priced.quote ? "Confirm" : "Confirm and pay"} onBack={() => (fromConfirm ? onBack() : setStep("person"))} />
      <div style={{ padding: 16 }}>
        <Card>
          <div style={{ display: "flex", justifyContent: "space-between", gap: 8 }}>
            <div>
              <div style={{ fontFamily: BODY, fontSize: 11, fontWeight: 600, color: C.charcoalSoft }}>WHO IT IS FOR</div>
              <div style={{ fontFamily: HEAD, fontSize: 20, fontWeight: 700, color: C.charcoal }}>{display ? display.name : "Choose someone"}</div>
              {display && (
                <div style={{ fontFamily: BODY, fontSize: 13, color: C.charcoalSoft, marginTop: 2 }}>
                  {display.relationship}{display.relationship && display.town ? ", " : ""}{display.town || ""}
                </div>
              )}
              {display && display.phone && (
                <div style={{ fontFamily: BODY, fontSize: 13, color: C.charcoal, marginTop: 4, display: "flex", alignItems: "center", gap: 6 }}>
                  <Phone size={13} color={C.teal} /> {display.phone}
                </div>
              )}
            </div>
            <button type="button" onClick={() => { setFromConfirm(true); setStep("person"); }} style={{ background: "none", border: "none", color: C.teal, fontFamily: BODY, fontWeight: 600, fontSize: 13, cursor: "pointer" }}>
              Change
            </button>
          </div>
          {display && (display.town || city) && (
            <div style={{ display: "flex", alignItems: "center", gap: 6, marginTop: 8, fontFamily: BODY, fontSize: 12.5, color: C.charcoalSoft }}>
              <MapPin size={13} /> {city || display.town}, Zimbabwe
            </div>
          )}
        </Card>

        <div style={labelStyle({ marginTop: 0 })}>HELP</div>
        <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginBottom: 8 }}>
          {services.map((s) => {
            const on = service === s.id;
            return (
              <button
                key={s.id}
                type="button"
                onClick={() => {
                  setService(s.id);
                  applyTitle(s.id, display && display.name, titleTouched);
                }}
                style={{
                  padding: "7px 10px",
                  borderRadius: 999,
                  border: `1px solid ${on ? C.teal : C.line}`,
                  background: on ? C.tealLight : "#fff",
                  color: on ? C.tealDark : C.charcoal,
                  fontFamily: BODY,
                  fontSize: 12,
                  cursor: "pointer",
                }}
              >
                {s.label}
              </button>
            );
          })}
        </div>

        <div style={labelStyle()}>JOB NAME</div>
        <input
          value={title}
          onChange={(e) => { setTitleTouched(true); setTitle(e.target.value); }}
          style={fieldStyle()}
        />
        <div style={labelStyle()}>TOWN OR AREA</div>
        <input value={city} onChange={(e) => setCity(e.target.value)} placeholder="Anywhere in Zimbabwe" style={fieldStyle()} />
        <div style={labelStyle()}>{priced && priced.quote ? "WHAT YOU NEED" : "NOTES FOR THE AGENT"}</div>
        <textarea value={notes} onChange={(e) => setNotes(e.target.value)} rows={3} style={fieldStyle({ resize: "none" })} />

        <div style={{ height: 12 }} />
        <PriceBreakdown priced={priced} />

        {priced && !priced.quote && (
          <>
            <div style={{ fontFamily: HEAD, fontSize: 18, fontWeight: 700, color: C.charcoal, margin: "6px 0 8px" }}>How would you like to pay?</div>
            <MethodPicker value={payMethod} onChange={setPayMethod} />
            <div style={{ fontFamily: BODY, fontSize: 12, color: C.charcoalSoft, lineHeight: 1.5, margin: "8px 0 12px" }}>
              Wise, PayPal, bank transfer or card. All in pounds sterling. {payMethodLabel(payMethod)} is selected.
            </div>
          </>
        )}

        {showReferral && <ReferralField value={code} onChange={setCode} ownCode={ownCode} />}

        {error && <div style={{ fontFamily: BODY, fontSize: 12.5, color: C.alert, marginTop: 10 }}>{error}</div>}

        <div style={{ marginTop: 14 }}>
          <Button full disabled={busy} onClick={submit}>
            {priced && priced.quote ? "Send request for a price" : payCta(payMethod, amount)} <ArrowRight size={15} />
          </Button>
          {priced && !priced.quote && (
            <div style={{ fontFamily: BODY, fontSize: 11.5, color: C.charcoalSoft, textAlign: "center", marginTop: 8, lineHeight: 1.45 }}>
              The service fee is taken in pounds. Extra costs are not included today. Refunded in full if no agent is available.
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

const REFERRAL_ADMIN = {
  pending: "Waiting for their first job to be finished and paid",
  ready: "Ready to give £10 to both",
  rewarded: "£10 given",
};

export function AdminReferrals({ goto }) {
  const [rows, setRows] = useState(null);
  const [error, setError] = useState("");
  const [busyId, setBusyId] = useState(null);

  const load = async () => {
    const { data, error: loadError } = await supabase.from("referrals").select("*").order("created_at", { ascending: false }).limit(40);
    if (loadError) {
      const msg = `${loadError.code || ""} ${loadError.message || ""}`.toLowerCase();
      if (msg.includes("referrals") || msg.includes("schema") || loadError.code === "42P01" || loadError.code === "PGRST205") {
        setRows([]);
        setError("Referral tracking appears here once the database update is applied.");
        return;
      }
      setError(loadError.message || "We could not load referrals.");
      setRows([]);
      return;
    }
    setError("");
    setRows(data || []);
  };

  React.useEffect(() => { load(); }, []);

  const markGiven = async (row) => {
    setBusyId(row.id);
    const { error: updateError } = await supabase
      .from("referrals")
      .update({ status: "rewarded", rewarded_at: new Date().toISOString() })
      .eq("id", row.id)
      .eq("status", "ready");
    setBusyId(null);
    if (updateError) setError(updateError.message || "We could not update this referral.");
    else load();
  };

  return (
    <div style={{ marginTop: 8 }}>
      <div style={{ fontFamily: "'Spectral', serif", fontSize: 15, fontWeight: 600, margin: "18px 0 8px", color: C.charcoal }}>
        Referrals ({rows ? rows.length : "…"})
      </div>
      <div style={{ fontFamily: "'Work Sans', sans-serif", fontSize: 12, color: C.charcoalSoft, lineHeight: 1.5, marginBottom: 8 }}>
        £10 each, once the new client's first job is finished and paid. Give both people £10 off the next job, or a free small errand, then mark it given. One reward per new client. No self referral.
      </div>
      {error && <div style={{ fontFamily: "'Work Sans', sans-serif", fontSize: 12.5, color: C.alert, marginBottom: 8 }}>{error}</div>}
      {rows && rows.length === 0 && !error && (
        <div style={{ fontFamily: "'Work Sans', sans-serif", fontSize: 12.5, color: C.charcoalSoft, marginBottom: 12 }}>No referrals yet.</div>
      )}
      {(rows || []).map((row) => (
        <Card key={row.id}>
          <div style={{ fontFamily: "'IBM Plex Mono', monospace", fontSize: 13, fontWeight: 700, color: C.tealDark }}>{row.code}</div>
          <div style={{ fontFamily: "'Work Sans', sans-serif", fontSize: 13, color: C.charcoal, marginTop: 4 }}>
            {row.referrer_name || "Referrer"} introduced {row.referred_name || "a new client"}
          </div>
          <div style={{ fontFamily: "'Work Sans', sans-serif", fontSize: 12, color: C.charcoalSoft, marginTop: 4 }}>
            {REFERRAL_ADMIN[row.status] || row.status} · £{Number(row.reward_gbp || REWARD_GBP).toFixed(0)} each
          </div>
          {row.request_id && goto && (
            <button type="button" onClick={() => goto("adminRequest", row.request_id)} style={{ marginTop: 6, background: "none", border: "none", padding: 0, color: C.teal, fontFamily: "'Work Sans', sans-serif", fontSize: 12, fontWeight: 600, cursor: "pointer" }}>
              Open the job
            </button>
          )}
          {row.status === "ready" && (
            <div style={{ marginTop: 8 }}>
              <Button variant="dark" full disabled={busyId === row.id} onClick={() => markGiven(row)}>
                {busyId === row.id ? "Saving..." : "Mark £10 given"}
              </Button>
            </div>
          )}
        </Card>
      ))}
    </div>
  );
}
