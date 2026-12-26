import { getSupabaseConfig, jsonResponse, optionsResponse, readJsonBody, serviceHeaders } from "../_shared/http.ts";
import { enforceRateLimit } from "../_shared/rate-limit.ts";

const trackingCodePattern = /^LSPD-\d{4}-[A-HJ-NP-Z2-9]{6}$/;
const allowedStatuses = new Set(["PENDING", "UNDER_REVIEW", "ACCEPTED", "REJECTED"]);

Deno.serve(async (request) => {
  if (request.method === "OPTIONS") return optionsResponse();
  if (request.method !== "POST") return jsonResponse({ error: "method_not_allowed" }, 405);

  try {
    const body = await readJsonBody(request, 1024);
    if (!body || typeof body.trackingCode !== "string") {
      return jsonResponse({ error: "invalid_request" }, 400);
    }

    const trackingCode = body.trackingCode.trim().toUpperCase();
    if (!trackingCodePattern.test(trackingCode)) {
      return jsonResponse({ error: "invalid_request" }, 400);
    }
    if (!await enforceRateLimit(request, "status", 900, 12)) {
      return jsonResponse({ error: "rate_limited" }, 429);
    }

    const { url, serviceRoleKey } = getSupabaseConfig();
    const query = new URLSearchParams({
      select: "tracking_code,created_at,status,general_message",
      tracking_code: `eq.${trackingCode}`,
      limit: "1"
    });
    const response = await fetch(`${url}/rest/v1/applications?${query}`, {
      headers: serviceHeaders(serviceRoleKey)
    });

    if (!response.ok) {
      console.error(`Status lookup returned HTTP ${response.status}.`);
      return jsonResponse({ error: "service_unavailable" }, 503);
    }

    const rows: unknown = await response.json();
    if (!Array.isArray(rows) || !rows[0]) {
      return jsonResponse({ error: "not_found" }, 404);
    }

    const row = rows[0] as Record<string, unknown>;
    if (typeof row.tracking_code !== "string"
      || typeof row.created_at !== "string"
      || typeof row.status !== "string"
      || !allowedStatuses.has(row.status)
      || typeof row.general_message !== "string") {
      console.error("Status lookup returned an invalid row.");
      return jsonResponse({ error: "service_unavailable" }, 503);
    }

    return jsonResponse({
      application: {
        trackingCode: row.tracking_code,
        submittedAt: row.created_at,
        status: row.status,
        generalMessage: row.general_message
      }
    });
  } catch (error) {
    console.error("Status lookup failed.", error instanceof Error ? error.message : "Unknown error.");
    return jsonResponse({ error: "service_unavailable" }, 503);
  }
});
