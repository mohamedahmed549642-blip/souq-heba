// Minimal Firestore REST client for the server (no firebase-js-sdk).
//
// Why: on Vercel (fra1) the SDK's gRPC transport intermittently fails its
// TLS handshake to Firestore (europe-west3), which marks the client
// "offline" and silently breaks every read/write — admin saves fail with
// "product not found" and the storefront serves stale/default data.
// `preferRest` is NOT supported by firebase 13.5.0 (the setting is silently
// ignored), and the long-polling settings cannot be used in Node. Plain
// HTTPS calls have no channel state and are fully reliable in serverless.

const PROJECT_ID = process.env.VITE_FIREBASE_PROJECT_ID || "souq-heba-eu";
const API_KEY =
  process.env.VITE_FIREBASE_API_KEY || "AIzaSyD4jCZT5zemkMWCNMPpvbMwCv8_T8-Adeo";
const BASE = `https://firestore.googleapis.com/v1/projects/${PROJECT_ID}/databases/(default)/documents`;

// ---- JS <-> Firestore REST value conversion ----

function toValue(value) {
  if (value === null) return { nullValue: null };
  switch (typeof value) {
    case "boolean":
      return { booleanValue: value };
    case "number":
      // int64 values travel as strings in the REST JSON mapping
      return Number.isInteger(value)
        ? { integerValue: String(value) }
        : { doubleValue: value };
    case "string":
      return { stringValue: value };
    case "object":
      if (Array.isArray(value)) {
        return value.length
          ? { arrayValue: { values: value.map(toValue) } }
          : { arrayValue: {} };
      }
      return { mapValue: { fields: toFields(value) } };
    default:
      return { stringValue: String(value) };
  }
}

function toFields(obj) {
  const fields = {};
  for (const [key, value] of Object.entries(obj || {})) {
    if (value === undefined) continue; // Firestore has no undefined
    fields[key] = toValue(value);
  }
  return fields;
}

function fromValue(value) {
  if (!value || typeof value !== "object") return null;
  if ("nullValue" in value) return null;
  if ("booleanValue" in value) return value.booleanValue;
  if ("integerValue" in value) return Number(value.integerValue);
  if ("doubleValue" in value) return Number(value.doubleValue);
  if ("stringValue" in value) return value.stringValue;
  if ("timestampValue" in value) return value.timestampValue;
  if ("arrayValue" in value) return (value.arrayValue.values || []).map(fromValue);
  if ("mapValue" in value) return fromFields(value.mapValue.fields);
  return null;
}

function fromFields(fields) {
  const out = {};
  for (const [key, value] of Object.entries(fields || {})) {
    out[key] = fromValue(value);
  }
  return out;
}

// ---- HTTP with one retry on transient failures ----

async function request(method, path, body, attempt = 0) {
  const url = `${BASE}/${path}${path.includes("?") ? "&" : "?"}key=${API_KEY}`;
  let res;
  try {
    res = await fetch(url, {
      method,
      headers: body ? { "Content-Type": "application/json" } : {},
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(10000)
    });
  } catch (err) {
    if (attempt === 0) {
      await new Promise((r) => setTimeout(r, 400));
      return request(method, path, body, 1);
    }
    throw new Error(`Firestore REST network error: ${err.message}`);
  }
  if (res.status >= 500 && attempt === 0) {
    await new Promise((r) => setTimeout(r, 400));
    return request(method, path, body, 1);
  }
  if (!res.ok) {
    let message = res.statusText;
    try {
      const data = await res.json();
      message = (data.error && data.error.message) || message;
    } catch {}
    throw new Error(`Firestore REST ${res.status}: ${message}`);
  }
  if (res.status === 204) return null;
  return res.json();
}

// ---- Public API ----

// Returns the document's fields as a plain object, or null if it doesn't exist.
export async function getDoc(collection, id) {
  try {
    const doc = await request("GET", `${collection}/${id}`);
    return fromFields(doc.fields);
  } catch (err) {
    if (String(err.message).includes(" 404:")) return null;
    throw err;
  }
}

// Returns an array of { id, ...fields } for every document in the collection.
// `orderBy` uses the REST syntax, e.g. "createdAt desc".
export async function listDocs(collection, orderBy) {
  const docs = [];
  let pageToken = "";
  for (;;) {
    let path = collection;
    const params = [];
    if (orderBy) params.push(`orderBy=${encodeURIComponent(orderBy)}`);
    if (pageToken) params.push(`pageToken=${encodeURIComponent(pageToken)}`);
    if (params.length) path += `?${params.join("&")}`;
    const page = await request("GET", path);
    for (const doc of page.documents || []) {
      docs.push({ id: doc.name.split("/").pop(), ...fromFields(doc.fields) });
    }
    pageToken = page.nextPageToken || "";
    if (!pageToken) break;
  }
  return docs;
}

// Full-replace upsert of a document (same semantics as the SDK's setDoc
// without merge). The `id` field of the data object is not stored.
export async function setDoc(collection, id, data) {
  const { id: _docId, ...fields } = data || {};
  await request("PATCH", `${collection}/${id}`, {
    name: `${BASE}/${collection}/${id}`,
    fields: toFields(fields)
  });
  return true;
}

export async function deleteDoc(collection, id) {
  await request("DELETE", `${collection}/${id}`);
  return true;
}