import { getSupabaseConfig, serviceHeaders } from "./http.ts";

function getClientAddress(request: Request): string {
  const trustedAddress = request.headers.get("cf-connecting-ip")
    ?? request.headers.get("x-real-ip");
  if (trustedAddress?.trim()) return trustedAddress.trim();

  const forwardedFor = request.headers.get("x-forwarded-for");
  const forwardedAddress = forwardedFor?.split(",").map((part) => part.trim()).filter(Boolean).at(-1);
  if (forwardedAddress) return forwardedAddress;

  throw new Error("The request did not include a client address.");
}

async function fingerprintAddress(address: string): Promise<string> {
  const pepper = Deno.env.get("RATE_LIMIT_PEPPER");
  if (!pepper || pepper.length < 32) {
    throw new Error("RATE_LIMIT_PEPPER must be configured with at least 32 characters.");
  }

  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(pepper),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const signature = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(address));
  return [...new Uint8Array(signature)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

export async function enforceRateLimit(
  request: Request,
  action: "submit" | "status",
  windowSeconds: number,
  limit: number
): Promise<boolean> {
  const { url, serviceRoleKey } = getSupabaseConfig();
  const subjectHash = await fingerprintAddress(getClientAddress(request));
  const response = await fetch(`${url}/rest/v1/rpc/consume_application_rate_limit`, {
    method: "POST",
    headers: serviceHeaders(serviceRoleKey, true),
    body: JSON.stringify({
      p_action: action,
      p_subject_hash: subjectHash,
      p_window_seconds: windowSeconds,
      p_limit: limit
    })
  });

  if (!response.ok) {
    console.error(`Rate-limit storage returned HTTP ${response.status}.`);
    throw new Error("The rate-limit service is unavailable.");
  }

  const result: unknown = await response.json();
  if (typeof result !== "boolean") {
    throw new Error("The rate-limit service returned an invalid result.");
  }
  return result;
}
