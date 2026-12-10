import React, { useState } from "react";
import {
  ArrowRight, ChevronLeft, Heart, Pencil, Plus, Trash2,
} from "lucide-react";
import { C } from "./brand.js";
import { REFERRAL_NOTE, bookingTitle, buildPriceBreakdown } from "./bookingFlow.js";

const money = (n) => "£" + Number(n || 0).toFixed(2);

const fieldStyle = {
  width: "100%",
  boxSizing: "border-box",
  padding: "11px 12px",
  borderRadius: 10,
  border: `1px solid ${C.line}`,
  fontFamily: "'Poppins', sans-serif",
  fontSize: 13.5,
  background: "#fff",
  color: C.charcoal,
};

const labelStyle = {
  fontFamily: "'Poppins', sans-serif",
  fontSize: 12,
  fontWeight: 600,
  color: C.charcoalSoft,
  margin: "14px 0 6px",
};

const RELATIONSHIPS = ["Mother", "Father", "Sister", "Brother", "Grandmother", "Grandfather", "Aunt", "Uncle", "Child", "Neighbour", "Friend"];

function Btn({ children, onClick, variant = "primary", full, disabled, type = "button" }) {
  const styles = {
    primary: { background: disabled ? "#C9B98E" : C.marigold, color: "#3A2A00" },
    dark: { background: disabled ? "#8AA08A" : C.tealDark, color: "#fff" },
    ghost: { background: "transparent", color: C.teal, border: `1px solid ${C.teal}` },
    danger: { background: "transparent", color: C.alert, border: `1px solid ${C.alert}` },
  };
  return (
    <button
      type={type}
      onClick={disabled ? undefined : onClick}
      style={{
        ...styles[variant],
        border: styles[variant].border || "none",
        borderRadius: 10,
        padding: "12px 16px",
        fontFamily: "'Poppins', sans-serif",
        fontWeight: 600,
        fontSize: 14,
        width: full ? "100%" : "auto",
        cursor: disabled ? "default" : "pointer",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        gap: 6,
      }}
    >
      {children}
    </button>
  );
}

function Bar({ title, onBack }) {
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 8, padding: "14px 16px 12px", background: C.teal, color: "#fff" }}>
      {onBack && (
        <button type="button" onClick={onBack} style={{ background: "none", border: "none", color: "#fff", cursor: "pointer", padding: 0 }}>
          <ChevronLeft size={22} />
        </button>
      )}
      <span style={{ fontFamily: "'Lora', serif", fontSize: 18, fontWeight: 600 }}>{title}</span>
    </div>
  );
}

function Panel({ children }) {
  return (
    <div style={{ background: "#fff", borderRadius: 14, padding: 14, marginBottom: 12, border: `1px solid ${C.line}` }}>
      {children}
    </div>
  );
}

export function ReferralCard() {
  const [copied, setCopied] = useState(false);
  const shareText = `${REFERRAL_NOTE}. I use Diaspora Direct when family in Zimbabwe need a hand: https://app.diaspora-direct.com`;
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(shareText);
      setCopied(true);
    } catch (e) {
      setCopied(false);
    }
  };
  return (
    <div style={{ background: "#fff", borderRadius: 16, padding: 14, margin: "16px 0", border: `1px solid ${C.line}`, borderLeft: `4px solid ${C.marigold}` }}>
      <div style={{ fontFamily: "'Lora', serif", fontSize: 16, fontWeight: 700, color: C.charcoal, marginBottom: 6 }}>
        {REFERRAL_NOTE}
      </div>
      <div style={{ fontFamily: "'Poppins', sans-serif", fontSize: 12.5, color: C.charcoalSoft, lineHeight: 1.5, marginBottom: 12 }}>
        Share this with someone you know overseas. Message us once they join and we will take £10 off for each of you.
      </div>
      <div style={{ display: "flex", gap: 8 }}>
        <button
          type="button"
          onClick={copy}
          style={{ flex: 1, background: C.tealLight, color: C.tealDark, border: "none", borderRadius: 10, padding: "10px 8px", fontFamily: "'Poppins', sans-serif", fontWeight: 600, fontSize: 12.5, cursor: "pointer" }}
        >
          {copied ? "Copied" : "Copy the note"}
        </button>
        <a
          href={`https://wa.me/?text=${encodeURIComponent(shareText)}`}
          target="_blank"
          rel="noopener noreferrer"
          style={{ flex: 1, textAlign: "center", background: C.marigold, color: "#3A2A00", borderRadius: 10, padding: "10px 8px", fontFamily: "'Poppins', sans-serif", fontWeight: 600, fontSize: 12.5, textDecoration: "none" }}
        >
          Send on WhatsApp
        </a>
      </div>
    </div>
  );
}

export function PriceBreakdown({ breakdown }) {
  if (!breakdown) return null;
  if (breakdown.quote) {
    return (
      <Panel>
        <div style={{ fontFamily: "'Lora', serif", fontSize: 16, fontWeight: 700, color: C.charcoal, marginBottom: 6 }}>Price on request</div>
        <div style={{ fontFamily: "'Poppins', sans-serif", fontSize: 12.5, color: C.charcoalSoft, lineHeight: 1.5 }}>{breakdown.exact}</div>
      </Panel>
    );
  }
  return (
    <Panel>
      <div style={{ fontFamily: "'Lora', serif", fontSize: 16, fontWeight: 700, color: C.charcoal, marginBottom: 10 }}>Exact price</div>
      {breakdown.lines.map((line) => (
        <div key={line.id} style={{ marginBottom: 10 }}>
          <div style={{ display: "flex", justifyContent: "space-between", gap: 12, alignItems: "baseline" }}>
            <span style={{ fontFamily: "'Poppins', sans-serif", fontSize: 13, color: C.charcoal, flex: 1, minWidth: 0 }}>{line.label}</span>
            <span style={{ fontFamily: "'IBM Plex Mono', monospace", fontSize: 15, fontWeight: 600, color: line.extra ? C.charcoalSoft : C.tealDark, whiteSpace: "nowrap", flexShrink: 0 }}>
              {line.amount == null ? "Extra" : money(line.amount)}
            </span>
          </div>
          {line.detail && (
            <div style={{ fontFamily: "'Poppins', sans-serif", fontSize: 11.5, color: C.charcoalSoft, lineHeight: 1.45, marginTop: 4 }}>{line.detail}</div>
          )}
        </div>
      ))}
      <div style={{ display: "flex", justifyContent: "space-between", gap: 12, alignItems: "baseline", borderTop: `1px solid ${C.line}`, paddingTop: 10, marginTop: 4 }}>
        <span style={{ fontFamily: "'Poppins', sans-serif", fontWeight: 700, fontSize: 14, color: C.charcoal }}>You pay now</span>
        <span style={{ fontFamily: "'IBM Plex Mono', monospace", fontSize: 20, fontWeight: 700, color: C.tealDark, whiteSpace: "nowrap" }}>{money(breakdown.totalNow)}</span>
      </div>
      <div style={{ fontFamily: "'Poppins', sans-serif", fontSize: 12, color: C.tealDark, lineHeight: 1.5, marginTop: 8 }}>{breakdown.exact}</div>
    </Panel>
  );
}

function validatePerson(fields) {
  if (!fields.name.trim()) return "Add their name.";
  if (!fields.relationship.trim()) return "Add how you know them.";
  if (!fields.phone.trim()) return "Add a phone number for them in Zimbabwe.";
  if (!fields.town.trim()) return "Add the town or area.";
  return "";
}

export function PersonForm({ initial, services, onSubmit, onCancel, onDelete, saving }) {
  const [name, setName] = useState(initial?.name || "");
  const [relationship, setRelationship] = useState(initial?.relationship || "");
  const [phone, setPhone] = useState(initial?.phone || "");
  const [town, setTown] = useState(initial?.town || "");
  const [notes, setNotes] = useState(initial?.notes || "");
  const [usualService, setUsualService] = useState(initial?.usualService || "");
  const [error, setError] = useState("");
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const fixed = (services || []).filter((s) => !s.quote);

  const submit = async () => {
    const fields = { id: initial?.id, name, relationship, phone, town, notes, usualService };
    const problem = validatePerson(fields);
    if (problem) {
      setError(problem);
      return;
    }
    setError("");
    try {
      await onSubmit(fields);
    } catch (e) {
      setError(e.message || "We could not save them just now. Please try again.");
    }
  };

  return (
    <div>
      <div style={labelStyle}>NAME</div>
      <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Their name" style={fieldStyle} />

      <div style={labelStyle}>RELATIONSHIP</div>
      <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginBottom: 8 }}>
        {RELATIONSHIPS.map((rel) => (
          <button
            key={rel}
            type="button"
            onClick={() => setRelationship(rel)}
            style={{
              padding: "6px 10px",
              borderRadius: 20,
              border: `1px solid ${relationship === rel ? C.teal : C.line}`,
              background: relationship === rel ? C.tealLight : "#fff",
              color: relationship === rel ? C.tealDark : C.charcoal,
              fontFamily: "'Poppins', sans-serif",
              fontSize: 12,
              cursor: "pointer",
            }}
          >
            {rel}
          </button>
        ))}
      </div>
      <input value={relationship} onChange={(e) => setRelationship(e.target.value)} placeholder="Or type your own, such as cousin" style={fieldStyle} />

      <div style={labelStyle}>PHONE</div>
      <input value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="+263 77 000 0000" inputMode="tel" style={fieldStyle} />

      <div style={labelStyle}>TOWN OR AREA</div>
      <input value={town} onChange={(e) => setTown(e.target.value)} placeholder="Bulawayo, Hillside" style={fieldStyle} />

      <div style={labelStyle}>NOTES</div>
      <textarea
        value={notes}
        onChange={(e) => setNotes(e.target.value)}
        placeholder="Anything an agent should know before they go"
        rows={3}
        style={{ ...fieldStyle, resize: "none" }}
      />

      <div style={labelStyle}>USUAL HELP</div>
      <div style={{ fontFamily: "'Poppins', sans-serif", fontSize: 12, color: C.charcoalSoft, marginBottom: 8, lineHeight: 1.45 }}>
        We remember this so next time you can book it in one tap.
      </div>
      <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
        <button
          type="button"
          onClick={() => setUsualService("")}
          style={{
            padding: "6px 10px",
            borderRadius: 20,
            border: `1px solid ${usualService === "" ? C.teal : C.line}`,
            background: usualService === "" ? C.tealLight : "#fff",
            color: usualService === "" ? C.tealDark : C.charcoal,
            fontFamily: "'Poppins', sans-serif",
            fontSize: 12,
            cursor: "pointer",
          }}
        >
          Not yet
        </button>
        {fixed.map((s) => (
          <button
            key={s.id}
            type="button"
            onClick={() => setUsualService(s.id)}
            style={{
              padding: "6px 10px",
              borderRadius: 20,
              border: `1px solid ${usualService === s.id ? C.teal : C.line}`,
              background: usualService === s.id ? C.tealLight : "#fff",
              color: usualService === s.id ? C.tealDark : C.charcoal,
              fontFamily: "'Poppins', sans-serif",
              fontSize: 12,
              cursor: "pointer",
            }}
          >
            {bookingTitle(s.id, s.label)}
          </button>
        ))}
      </div>

      {error && <div style={{ fontFamily: "'Poppins', sans-serif", fontSize: 12.5, color: C.alert, marginTop: 12 }}>{error}</div>}

      <div style={{ marginTop: 18 }}>
        <Btn full disabled={saving} onClick={submit}>{saving ? "Saving..." : initial?.id ? "Save changes" : "Save this person"}</Btn>
      </div>
      {onCancel && (
        <div style={{ marginTop: 8 }}>
          <Btn full variant="ghost" onClick={onCancel}>Back</Btn>
        </div>
      )}

      {initial?.id && onDelete && !confirmingDelete && (
        <button
          type="button"
          onClick={() => setConfirmingDelete(true)}
          style={{ marginTop: 16, background: "none", border: "none", color: C.alert, fontFamily: "'Poppins', sans-serif", fontSize: 13, cursor: "pointer", display: "flex", alignItems: "center", gap: 6, padding: 0 }}
        >
          <Trash2 size={14} /> Remove this person
        </button>
      )}
      {confirmingDelete && (
        <Panel>
          <div style={{ fontFamily: "'Poppins', sans-serif", fontSize: 13, color: C.charcoal, marginBottom: 10, lineHeight: 1.45 }}>
            Remove {name || "this person"} from your people? Past visits stay in your requests.
          </div>
          <div style={{ display: "flex", gap: 8 }}>
            <Btn variant="ghost" full onClick={() => setConfirmingDelete(false)}>Keep them</Btn>
            <Btn variant="danger" full onClick={() => onDelete(initial.id)}>Yes, remove</Btn>
          </div>
        </Panel>
      )}
    </div>
  );
}

export function PeopleScreen({ mode, people, services, editing, onBack, onAdd, onEdit, onSave, onDelete, onBook, getPrice }) {
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  if (mode === "edit") {
    return (
      <div>
        <Bar title={editing ? "Edit person" : "Add someone"} onBack={onBack} />
        <div style={{ padding: 16 }}>
          <PersonForm
            key={editing?.id || "new"}
            initial={editing}
            services={services}
            saving={saving}
            onCancel={onBack}
            onDelete={editing ? async (id) => {
              setError("");
              try {
                await onDelete(id);
              } catch (e) {
                setError(e.message || "We could not remove them just now.");
              }
            } : null}
            onSubmit={async (fields) => {
              setSaving(true);
              setError("");
              try {
                await onSave(fields);
              } finally {
                setSaving(false);
              }
            }}
          />
          {error && <div style={{ fontFamily: "'Poppins', sans-serif", fontSize: 12.5, color: C.alert, marginTop: 8 }}>{error}</div>}
        </div>
      </div>
    );
  }

  return (
    <div>
      <Bar title="Your people" onBack={onBack} />
      <div style={{ padding: 16 }}>
        <div style={{ fontFamily: "'Poppins', sans-serif", fontSize: 13, color: C.charcoalSoft, lineHeight: 1.5, marginBottom: 14 }}>
          Save the people you look after in Zimbabwe. Their usual help stays ready for next time.
        </div>
        {people.length === 0 && (
          <Panel>
            <Heart size={18} color={C.marigold} />
            <div style={{ fontFamily: "'Lora', serif", fontSize: 16, fontWeight: 700, color: C.charcoal, margin: "8px 0 4px" }}>No one saved yet</div>
            <div style={{ fontFamily: "'Poppins', sans-serif", fontSize: 12.5, color: C.charcoalSoft, lineHeight: 1.45 }}>
              Add a parent, a sister, a neighbour. Then booking them is one tap.
            </div>
          </Panel>
        )}
        {people.map((person) => {
          const price = person.usualService ? getPrice(person.usualService) : null;
          const usual = price && !price.quote ? bookingTitle(person.usualService, price.label) : "";
          return (
            <Panel key={person.id}>
              <div style={{ display: "flex", justifyContent: "space-between", gap: 10 }}>
                <div>
                  <div style={{ fontFamily: "'Lora', serif", fontSize: 17, fontWeight: 700, color: C.charcoal }}>{person.name}</div>
                  <div style={{ fontFamily: "'Poppins', sans-serif", fontSize: 12.5, color: C.charcoalSoft, marginTop: 2 }}>
                    {[person.relationship, person.town].filter(Boolean).join(", ")}
                  </div>
                  {person.phone && (
                    <div style={{ fontFamily: "'Poppins', sans-serif", fontSize: 12, color: C.charcoalSoft, marginTop: 2 }}>{person.phone}</div>
                  )}
                  {usual && (
                    <div style={{ fontFamily: "'Poppins', sans-serif", fontSize: 12.5, color: C.tealDark, marginTop: 6 }}>
                      Usual help: {usual}{price.fee != null ? `, ${money(price.fee)}` : ""}
                    </div>
                  )}
                </div>
                <button type="button" onClick={() => onEdit(person.id)} style={{ background: "none", border: "none", color: C.teal, cursor: "pointer", padding: 0, height: 28 }}>
                  <Pencil size={16} />
                </button>
              </div>
              <div style={{ marginTop: 12 }}>
                <Btn full onClick={() => onBook(person)}>
                  {usual ? `Book again for ${person.name}` : `Book for ${person.name}`} <ArrowRight size={15} />
                </Btn>
              </div>
            </Panel>
          );
        })}
        <Btn full variant="dark" onClick={onAdd}><Plus size={16} /> Add someone</Btn>
      </div>
    </div>
  );
}

function personLine(person) {
  if (!person) return "";
  return [person.relationship, person.town, person.phone].filter(Boolean).join(", ");
}

export function BookScreen({
  draft,
  presetService,
  people,
  services,
  peopleLoading,
  getPrice,
  onSavePerson,
  onCreate,
  onBack,
}) {
  const initialStep = (() => {
    if (!draft?.personId) return "who";
    if (draft.pickService || !draft.service) return "service";
    const meta = (services || []).find((s) => s.id === draft.service);
    if (meta?.quote) return "quote";
    return "confirm";
  })();

  const [step, setStep] = useState(initialStep);
  const [personId, setPersonId] = useState(draft?.personId || null);
  const [service, setService] = useState(draft?.service || presetService || "");
  const [title, setTitle] = useState(draft?.title || "");
  const [city, setCity] = useState(draft?.city || "");
  const [notes, setNotes] = useState(draft?.notes || "");
  const [payMethod, setPayMethod] = useState("card");
  const [adding, setAdding] = useState(false);
  const [editingId, setEditingId] = useState(null);
  const [savingPerson, setSavingPerson] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [showDetails, setShowDetails] = useState(!draft?.repeat);

  const person = people.find((p) => p.id === personId) || null;
  const price = service ? getPrice(service) : null;
  const breakdown = price
    ? buildPriceBreakdown({
      serviceId: service,
      label: bookingTitle(service, price.label),
      fee: price.fee,
      note: price.note,
      quote: price.quote,
    })
    : null;

  const choosePerson = (p, preferredService) => {
    const nextId = preferredService || service || p.usualService || "";
    const meta = services.find((s) => s.id === nextId);
    setPersonId(p.id);
    setCity(p.town || "");
    setNotes(p.notes || "");
    setAdding(false);
    setEditingId(null);
    setError("");
    if (!meta) {
      setService("");
      setStep("service");
      return;
    }
    setService(meta.id);
    setTitle(bookingTitle(meta.id, meta.label, p.name));
    setStep(meta.quote ? "quote" : "confirm");
  };

  const composedNotes = () => {
    const parts = [];
    if (person) {
      let line = `For ${person.name}`;
      if (person.relationship) line += `, ${person.relationship}`;
      if (person.phone) line += `. Phone ${person.phone}`;
      parts.push(line);
    }
    if (notes.trim()) parts.push(notes.trim());
    return parts.join(". ");
  };

  const pay = async () => {
    if (!person) {
      setError("Choose who this is for.");
      setStep("who");
      return;
    }
    if (!title.trim() || !city.trim()) {
      setError("Add a title and the town or area.");
      setShowDetails(true);
      return;
    }
    if (!breakdown || !(breakdown.totalNow > 0)) {
      setError("This help does not have a price yet.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      await onCreate({
        service,
        title: title.trim(),
        city: city.trim(),
        notes: composedNotes(),
        payMethod,
        personId: person.id,
        quote: false,
      });
    } finally {
      setBusy(false);
    }
  };

  const sendQuote = async () => {
    if (!person) {
      setError("Choose who this is for.");
      setStep("who");
      return;
    }
    if (!title.trim() || !city.trim() || !notes.trim()) {
      setError("Tell us what you need, and where, so we can price it.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      await onCreate({
        service,
        title: title.trim(),
        city: city.trim(),
        notes: composedNotes(),
        personId: person.id,
        quote: true,
      });
    } finally {
      setBusy(false);
    }
  };

  const saveAndContinue = async (fields) => {
    setSavingPerson(true);
    try {
      const saved = await onSavePerson(fields);
      choosePerson(saved, service || saved.usualService);
    } finally {
      setSavingPerson(false);
    }
  };

  if (step === "who" || adding || editingId) {
    const editing = editingId ? people.find((p) => p.id === editingId) : null;
    return (
      <div>
        <Bar title={adding || editingId ? (editing ? "Edit person" : "Add someone") : "Who is this for?"} onBack={adding || editingId ? () => { setAdding(false); setEditingId(null); } : onBack} />
        <div style={{ padding: 16 }}>
          {(adding || editingId) ? (
            <PersonForm
              key={editing?.id || "new-person"}
              initial={editing}
              services={services}
              saving={savingPerson}
              onCancel={() => { setAdding(false); setEditingId(null); }}
              onSubmit={saveAndContinue}
            />
          ) : (
            <>
              <div style={{ fontFamily: "'Poppins', sans-serif", fontSize: 13, color: C.charcoalSoft, lineHeight: 1.5, marginBottom: 14 }}>
                Pick someone you have saved, or add them now. We will use their town, phone, and usual help.
              </div>
              {peopleLoading && (
                <div style={{ fontFamily: "'Poppins', sans-serif", fontSize: 13, color: C.charcoalSoft }}>Loading your people...</div>
              )}
              {!peopleLoading && people.length === 0 && (
                <Panel>
                  <div style={{ fontFamily: "'Lora', serif", fontSize: 16, fontWeight: 700, color: C.charcoal, marginBottom: 4 }}>Save someone back home</div>
                  <div style={{ fontFamily: "'Poppins', sans-serif", fontSize: 12.5, color: C.charcoalSoft, lineHeight: 1.45 }}>
                    A name, how you know them, a phone number, and the town. That is enough to book.
                  </div>
                </Panel>
              )}
              {people.map((p) => (
                <div
                  key={p.id}
                  style={{
                    background: "#fff",
                    border: `1px solid ${C.line}`,
                    borderRadius: 14,
                    padding: 14,
                    marginBottom: 10,
                    display: "flex",
                    justifyContent: "space-between",
                    gap: 10,
                    alignItems: "center",
                  }}
                >
                  <button
                    type="button"
                    onClick={() => choosePerson(p, service || p.usualService)}
                    style={{ flex: 1, textAlign: "left", background: "none", border: "none", padding: 0, cursor: "pointer" }}
                  >
                    <span style={{ display: "block", fontFamily: "'Lora', serif", fontSize: 16, fontWeight: 700, color: C.charcoal }}>{p.name}</span>
                    <span style={{ display: "block", fontFamily: "'Poppins', sans-serif", fontSize: 12.5, color: C.charcoalSoft, marginTop: 2 }}>
                      {[p.relationship, p.town].filter(Boolean).join(", ")}
                    </span>
                  </button>
                  <button type="button" onClick={() => setEditingId(p.id)} style={{ background: "none", border: "none", color: C.teal, cursor: "pointer", padding: 4 }}>
                    <Pencil size={15} />
                  </button>
                  <button type="button" onClick={() => choosePerson(p, service || p.usualService)} style={{ background: "none", border: "none", color: C.charcoalSoft, cursor: "pointer", padding: 4 }}>
                    <ArrowRight size={16} />
                  </button>
                </div>
              ))}
              <Btn full variant="dark" onClick={() => setAdding(true)}><Plus size={16} /> Add someone</Btn>
            </>
          )}
          {error && <div style={{ fontFamily: "'Poppins', sans-serif", fontSize: 12.5, color: C.alert, marginTop: 10 }}>{error}</div>}
        </div>
      </div>
    );
  }

  if (step === "service") {
    return (
      <div>
        <Bar title={person ? `Help for ${person.name}` : "What do you need?"} onBack={() => setStep("who")} />
        <div style={{ padding: 16 }}>
          {services.map((s) => {
            const info = getPrice(s.id);
            const amount = s.quote || info.quote ? "Get a price" : (info.fee != null ? money(info.fee) : "");
            return (
              <button
                key={s.id}
                type="button"
                onClick={() => {
                  setService(s.id);
                  setTitle(bookingTitle(s.id, s.label, person?.name));
                  setError("");
                  setStep(s.quote ? "quote" : "confirm");
                }}
                style={{
                  width: "100%",
                  textAlign: "left",
                  background: "#fff",
                  border: `1px solid ${C.line}`,
                  borderRadius: 14,
                  padding: "12px 14px",
                  marginBottom: 8,
                  cursor: "pointer",
                  display: "flex",
                  justifyContent: "space-between",
                  gap: 10,
                  alignItems: "center",
                }}
              >
                <span>
                  <span style={{ display: "block", fontFamily: "'Poppins', sans-serif", fontWeight: 600, fontSize: 14, color: C.charcoal }}>{bookingTitle(s.id, s.label)}</span>
                  <span style={{ display: "block", fontFamily: "'Poppins', sans-serif", fontSize: 12, color: C.charcoalSoft, marginTop: 2 }}>{s.blurb}</span>
                </span>
                <span style={{ fontFamily: "'IBM Plex Mono', monospace", fontSize: 12.5, fontWeight: 700, color: C.tealDark, whiteSpace: "nowrap" }}>{amount}</span>
              </button>
            );
          })}
        </div>
      </div>
    );
  }

  if (step === "quote") {
    return (
      <div>
        <Bar title="Ask for a price" onBack={() => setStep(person ? "service" : "who")} />
        <div style={{ padding: 16 }}>
          <Panel>
            <div style={{ fontFamily: "'Lora', serif", fontSize: 17, fontWeight: 700, color: C.charcoal }}>{person?.name}</div>
            <div style={{ fontFamily: "'Poppins', sans-serif", fontSize: 12.5, color: C.charcoalSoft, marginTop: 2 }}>{personLine(person)}</div>
          </Panel>
          <PriceBreakdown breakdown={breakdown} />
          <div style={labelStyle}>TITLE</div>
          <input value={title} onChange={(e) => setTitle(e.target.value)} style={fieldStyle} />
          <div style={labelStyle}>TOWN OR AREA</div>
          <input value={city} onChange={(e) => setCity(e.target.value)} style={fieldStyle} />
          <div style={labelStyle}>WHAT YOU NEED</div>
          <textarea value={notes} onChange={(e) => setNotes(e.target.value)} rows={5} style={{ ...fieldStyle, resize: "none" }} />
          {error && <div style={{ fontFamily: "'Poppins', sans-serif", fontSize: 12.5, color: C.alert, marginTop: 10 }}>{error}</div>}
          <div style={{ marginTop: 16 }}>
            <Btn full disabled={busy} onClick={sendQuote}>{busy ? "Sending..." : "Send request for a price"} <ArrowRight size={15} /></Btn>
          </div>
        </div>
      </div>
    );
  }

  const canPay = Boolean(person && title.trim() && city.trim() && breakdown && breakdown.totalNow > 0 && !busy);

  return (
    <div>
      <Bar title="Confirm and pay" onBack={draft?.repeat ? onBack : () => setStep("service")} />
      <div style={{ padding: 16 }}>
        <Panel>
          <div style={{ display: "flex", justifyContent: "space-between", gap: 8, alignItems: "flex-start" }}>
            <div>
              <div style={{ fontFamily: "'Poppins', sans-serif", fontSize: 11, fontWeight: 600, letterSpacing: 0.4, color: C.charcoalSoft }}>FOR</div>
              <div style={{ fontFamily: "'Lora', serif", fontSize: 20, fontWeight: 700, color: C.charcoal, marginTop: 2 }}>{person?.name || "Choose someone"}</div>
              {person && <div style={{ fontFamily: "'Poppins', sans-serif", fontSize: 12.5, color: C.charcoalSoft, marginTop: 3 }}>{personLine(person)}</div>}
            </div>
            <button type="button" onClick={() => setStep("who")} style={{ background: "none", border: "none", color: C.teal, fontFamily: "'Poppins', sans-serif", fontWeight: 600, fontSize: 12.5, cursor: "pointer" }}>
              Change
            </button>
          </div>
          <div style={{ height: 1, background: C.line, margin: "12px 0" }} />
          <div style={{ display: "flex", justifyContent: "space-between", gap: 8, alignItems: "flex-start" }}>
            <div>
              <div style={{ fontFamily: "'Poppins', sans-serif", fontSize: 11, fontWeight: 600, letterSpacing: 0.4, color: C.charcoalSoft }}>HELP</div>
              <div style={{ fontFamily: "'Poppins', sans-serif", fontWeight: 600, fontSize: 14.5, color: C.charcoal, marginTop: 2 }}>{title || bookingTitle(service, price?.label, person?.name)}</div>
              <div style={{ fontFamily: "'Poppins', sans-serif", fontSize: 12.5, color: C.charcoalSoft, marginTop: 2 }}>{city}</div>
              {notes.trim() && !showDetails && (
                <div style={{ fontFamily: "'Poppins', sans-serif", fontSize: 12.5, color: C.charcoal, marginTop: 6, lineHeight: 1.45 }}>{notes}</div>
              )}
            </div>
          </div>
          <button
            type="button"
            onClick={() => setShowDetails((v) => !v)}
            style={{ marginTop: 10, background: "none", border: "none", padding: 0, color: C.teal, fontFamily: "'Poppins', sans-serif", fontWeight: 600, fontSize: 12.5, cursor: "pointer" }}
          >
            {showDetails ? "Hide details" : "Change details"}
          </button>
          {showDetails && (
            <div style={{ marginTop: 8 }}>
              <div style={labelStyle}>TITLE</div>
              <input value={title} onChange={(e) => setTitle(e.target.value)} style={fieldStyle} />
              <div style={labelStyle}>TOWN OR AREA</div>
              <input value={city} onChange={(e) => setCity(e.target.value)} style={fieldStyle} />
              <div style={labelStyle}>NOTES FOR YOUR AGENT</div>
              <textarea value={notes} onChange={(e) => setNotes(e.target.value)} rows={3} style={{ ...fieldStyle, resize: "none" }} />
              <button type="button" onClick={() => setStep("service")} style={{ marginTop: 8, background: "none", border: "none", padding: 0, color: C.teal, fontFamily: "'Poppins', sans-serif", fontWeight: 600, fontSize: 12.5, cursor: "pointer" }}>
                Choose different help
              </button>
            </div>
          )}
        </Panel>

        <PriceBreakdown breakdown={breakdown} />

        <div style={{ fontFamily: "'Lora', serif", fontSize: 16, fontWeight: 700, color: C.charcoal, margin: "4px 0 8px" }}>How would you like to pay?</div>
        <div style={{ display: "flex", gap: 8, marginBottom: 14 }}>
          {[
            { id: "card", label: "Card" },
            { id: "bank", label: "Bank transfer" },
          ].map((method) => (
            <button
              key={method.id}
              type="button"
              onClick={() => setPayMethod(method.id)}
              style={{
                flex: 1,
                padding: "10px 8px",
                borderRadius: 10,
                border: `1px solid ${payMethod === method.id ? C.teal : C.line}`,
                background: payMethod === method.id ? C.tealDark : "#fff",
                color: payMethod === method.id ? "#fff" : C.charcoal,
                fontFamily: "'Poppins', sans-serif",
                fontSize: 13,
                fontWeight: 600,
                cursor: "pointer",
              }}
            >
              {method.label}
            </button>
          ))}
        </div>

        {error && <div style={{ fontFamily: "'Poppins', sans-serif", fontSize: 12.5, color: C.alert, marginBottom: 10 }}>{error}</div>}

        <Btn full disabled={!canPay} onClick={pay}>
          {busy
            ? "Opening payment..."
            : breakdown?.totalNow > 0
              ? (payMethod === "card"
                ? `Pay ${money(breakdown.totalNow)} by card`
                : `Pay ${money(breakdown.totalNow)} by bank transfer`)
              : "Pay"}
          <ArrowRight size={15} />
        </Btn>
        <div style={{ fontFamily: "'Poppins', sans-serif", fontSize: 11, color: C.charcoalSoft, textAlign: "center", marginTop: 8, lineHeight: 1.45 }}>
          Secure payment. Refunded in full if no agent is available.
        </div>
      </div>
    </div>
  );
}
