import { supabase } from "../supabaseClient";

export const peopleStorageKey = (clientId) => `dd-people:${clientId}`;

export function isUuid(value) {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(String(value || ""));
}

export function firstName(name) {
  const part = String(name || "").trim().split(/\s+/)[0];
  return part || "them";
}

const PREVIEW_SEED = {
  "preview-client": [
    {
      id: "local-mai",
      name: "Mai Moyo",
      relationship: "Mother",
      phone: "+263 77 123 4567",
      town: "Bulawayo",
      notes: "Collect the birth certificate from the registry.",
      usualService: "documents",
    },
    {
      id: "local-baba",
      name: "Baba Moyo",
      relationship: "Father",
      phone: "+263 71 555 0199",
      town: "Filabusi",
      notes: "Call before you arrive. The gate is on the school road.",
      usualService: "family",
    },
  ],
};

function mapPerson(row) {
  return {
    id: row.id,
    name: row.name || "",
    relationship: row.relationship || "",
    phone: row.phone || "",
    town: row.town || "",
    notes: row.notes || "",
    usualService: row.usual_service || row.usualService || "",
  };
}

function readLocal(clientId) {
  try {
    const raw = localStorage.getItem(peopleStorageKey(clientId));
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.map(mapPerson) : [];
  } catch (e) {
    return [];
  }
}

function writeLocal(clientId, people) {
  localStorage.setItem(peopleStorageKey(clientId), JSON.stringify(people));
}

function missingRelation(error) {
  if (!error) return false;
  const msg = `${error.code || ""} ${error.message || ""} ${error.details || ""}`.toLowerCase();
  return error.code === "42P01"
    || error.code === "PGRST205"
    || msg.includes("saved_people")
    || msg.includes("schema cache")
    || msg.includes("could not find");
}

function toRow(person) {
  return {
    name: String(person.name || "").trim(),
    relationship: String(person.relationship || "").trim(),
    phone: String(person.phone || "").trim(),
    town: String(person.town || "").trim(),
    notes: String(person.notes || "").trim(),
    usual_service: person.usualService || null,
  };
}

export async function loadPeople(clientId, { preview = false } = {}) {
  if (preview) {
    const local = readLocal(clientId);
    if (local) return { people: local, remote: false };
    const seeded = (PREVIEW_SEED[clientId] || []).map(mapPerson);
    writeLocal(clientId, seeded);
    return { people: seeded, remote: false };
  }
  const { data, error } = await supabase
    .from("saved_people")
    .select("*")
    .eq("client_id", clientId)
    .order("created_at", { ascending: true });
  if (error) {
    return {
      people: readLocal(clientId) || [],
      remote: false,
      warning: missingRelation(error) ? "local" : error.message,
    };
  }
  return { people: (data || []).map(mapPerson), remote: true };
}

export async function savePerson(clientId, person, { preview = false, remote = true } = {}) {
  const payload = toRow(person);
  if (preview || !remote) {
    const current = readLocal(clientId) || [];
    let saved;
    let next;
    if (person.id) {
      saved = mapPerson({ ...payload, id: person.id, usualService: payload.usual_service });
      next = current.some((p) => p.id === person.id)
        ? current.map((p) => (p.id === person.id ? saved : p))
        : [...current, saved];
    } else {
      saved = mapPerson({ ...payload, id: `local-${Date.now()}`, usualService: payload.usual_service });
      next = [...current, saved];
    }
    writeLocal(clientId, next);
    return { person: saved, people: next, error: null };
  }
  if (person.id && isUuid(person.id)) {
    const { data, error } = await supabase
      .from("saved_people")
      .update(payload)
      .eq("id", person.id)
      .eq("client_id", clientId)
      .select()
      .single();
    if (error) return { error };
    return { person: mapPerson(data), error: null };
  }
  const { data, error } = await supabase
    .from("saved_people")
    .insert({ ...payload, client_id: clientId })
    .select()
    .single();
  if (error) return { error };
  return { person: mapPerson(data), error: null };
}

export async function deletePerson(clientId, personId, { preview = false, remote = true } = {}) {
  if (preview || !remote || !isUuid(personId)) {
    const next = (readLocal(clientId) || []).filter((p) => p.id !== personId);
    writeLocal(clientId, next);
    return { people: next, error: null };
  }
  const { error } = await supabase.from("saved_people").delete().eq("id", personId).eq("client_id", clientId);
  if (error) return { error };
  return { error: null };
}
