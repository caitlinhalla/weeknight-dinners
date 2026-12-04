export const json = (statusCode, body) => ({
  statusCode,
  headers: { "content-type": "application/json", "cache-control": "no-store" },
  body: JSON.stringify(body),
});

export function readBody(event, maxBytes = 300_000) {
  const raw = event.isBase64Encoded ? Buffer.from(event.body || "", "base64").toString("utf8") : event.body || "";
  if (Buffer.byteLength(raw, "utf8") > maxBytes) throw Object.assign(new Error("too large"), { status: 413 });
  return raw;
}

export function parseJson(raw) {
  try { return raw ? JSON.parse(raw) : {}; } catch { throw Object.assign(new Error("bad json"), { status: 400 }); }
}

/** The signed-in person, from the JWT checked by API Gateway. */
export function caller(event) {
  const c = event.requestContext?.authorizer?.jwt?.claims || {};
  return { sub: c.sub, email: c.email };
}
