import { getSupabaseConfig, jsonResponse, optionsResponse, readJsonBody, serviceHeaders } from "../_shared/http.ts";
import { enforceRateLimit } from "../_shared/rate-limit.ts";

type ApplicationInput = {
  characterName: string;
  discordUsername: string;
  discordUserId: string;
  characterAge: number;
  timezone: string;
  previousCharacterNames: string;
  roleplayExperience: string;
  lawEnforcementExperience: string;
  previousDepartments: string;
  reasonForLeaving: string;
  availability: string;
  preferredActivityHours: string;
  motivation: string;
  personalStatement: string;
  professionalism: string;
  departmentContribution: string;
  longTermGoals: string;
  situationalAnswers: {
    civilianInteraction: string;
    policyViolation: string;
    supervisorCommunication: string;
    radioCommunication: string;
    professionalismUnderPressure: string;
  };
  accuracyConfirmed: boolean;
  termsAccepted: boolean;
};

class ValidationError extends Error {}

function readString(
  source: Record<string, unknown>,
  key: string,
  maximumLength: number,
  required = true
): string {
  const input = source[key];
  if (input === undefined && !required) return "";
  if (typeof input !== "string") throw new ValidationError("Invalid application fields.");

  const value = input.normalize("NFC").trim();
  if ((required && value.length < 2) || value.length > maximumLength) {
    throw new ValidationError("Invalid application fields.");
  }
  return value;
}

function validateApplication(value: unknown): ApplicationInput {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new ValidationError("Invalid application fields.");
  }
  const source = value as Record<string, unknown>;
  const discordUserId = readString(source, "discordUserId", 20);
  if (!/^\d{17,20}$/.test(discordUserId)) {
    throw new ValidationError("Invalid application fields.");
  }

  const characterAge = source.characterAge;
  if (typeof characterAge !== "number" || !Number.isInteger(characterAge) || characterAge < 1 || characterAge > 99) {
    throw new ValidationError("Invalid application fields.");
  }

  const situationalValue = source.situationalAnswers;
  if (!situationalValue || typeof situationalValue !== "object" || Array.isArray(situationalValue)) {
    throw new ValidationError("Invalid application fields.");
  }
  const situations = situationalValue as Record<string, unknown>;

  if (source.accuracyConfirmed !== true || source.termsAccepted !== true) {
    throw new ValidationError("The application terms must be confirmed.");
  }

  return {
    characterName: readString(source, "characterName", 100),
    discordUsername: readString(source, "discordUsername", 100),
    discordUserId,
    characterAge: Number(characterAge),
    timezone: readString(source, "timezone", 100),
    previousCharacterNames: readString(source, "previousCharacterNames", 1000, false),
    roleplayExperience: readString(source, "roleplayExperience", 3000),
    lawEnforcementExperience: readString(source, "lawEnforcementExperience", 3000, false),
    previousDepartments: readString(source, "previousDepartments", 2000, false),
    reasonForLeaving: readString(source, "reasonForLeaving", 2000, false),
    availability: readString(source, "availability", 1500),
    preferredActivityHours: readString(source, "preferredActivityHours", 1000),
    motivation: readString(source, "motivation", 3000),
    personalStatement: readString(source, "personalStatement", 3000),
    professionalism: readString(source, "professionalism", 2500),
    departmentContribution: readString(source, "departmentContribution", 2500),
    longTermGoals: readString(source, "longTermGoals", 2500),
    situationalAnswers: {
      civilianInteraction: readString(situations, "civilianInteraction", 2500),
      policyViolation: readString(situations, "policyViolation", 2500),
      supervisorCommunication: readString(situations, "supervisorCommunication", 2500),
      radioCommunication: readString(situations, "radioCommunication", 2500),
      professionalismUnderPressure: readString(situations, "professionalismUnderPressure", 2500)
    },
    accuracyConfirmed: true,
    termsAccepted: true
  };
}

function generateTrackingCode(): string {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const random = new Uint8Array(6);
  crypto.getRandomValues(random);
  const suffix = [...random].map((byte) => alphabet[byte & 31]).join("");
  return `LSPD-${new Date().getUTCFullYear()}-${suffix}`;
}

async function findSubmission(submissionToken: string): Promise<{ tracking_code: string; status: string } | null> {
  const { url, serviceRoleKey } = getSupabaseConfig();
  const query = new URLSearchParams({
    select: "tracking_code,status",
    submission_token: `eq.${submissionToken}`,
    limit: "1"
  });
  const response = await fetch(`${url}/rest/v1/applications?${query}`, {
    headers: serviceHeaders(serviceRoleKey)
  });
  if (!response.ok) {
    console.error(`Idempotency lookup returned HTTP ${response.status}.`);
    throw new Error("Application lookup failed.");
  }
  const rows: unknown = await response.json();
  if (!Array.isArray(rows) || !rows[0]) return null;
  const row = rows[0] as Record<string, unknown>;
  if (typeof row.tracking_code !== "string" || typeof row.status !== "string") return null;
  return { tracking_code: row.tracking_code, status: row.status };
}

async function insertApplication(
  submissionToken: string,
  application: ApplicationInput
): Promise<{ tracking_code: string; status: string }> {
  const { url, serviceRoleKey } = getSupabaseConfig();
  const record = {
    submission_token: submissionToken,
    tracking_code: "",
    character_name: application.characterName,
    discord_username: application.discordUsername,
    discord_user_id: application.discordUserId,
    character_age: application.characterAge,
    timezone: application.timezone,
    previous_character_names: application.previousCharacterNames,
    roleplay_experience: application.roleplayExperience,
    law_enforcement_experience: application.lawEnforcementExperience,
    previous_departments: application.previousDepartments,
    reason_for_leaving: application.reasonForLeaving,
    availability: application.availability,
    preferred_activity_hours: application.preferredActivityHours,
    motivation: application.motivation,
    personal_statement: application.personalStatement,
    professionalism: application.professionalism,
    department_contribution: application.departmentContribution,
    long_term_goals: application.longTermGoals,
    situational_answers: application.situationalAnswers,
    accuracy_confirmed: application.accuracyConfirmed,
    terms_accepted: application.termsAccepted,
    status: "PENDING"
  };

  for (let attempt = 0; attempt < 5; attempt += 1) {
    record.tracking_code = generateTrackingCode();
    const response = await fetch(`${url}/rest/v1/applications`, {
      method: "POST",
      headers: {
        ...serviceHeaders(serviceRoleKey, true),
        Prefer: "return=representation"
      },
      body: JSON.stringify(record)
    });

    if (response.ok) {
      const rows: unknown = await response.json();
      if (!Array.isArray(rows) || !rows[0]) throw new Error("Application insert returned no row.");
      const row = rows[0] as Record<string, unknown>;
      if (typeof row.tracking_code !== "string" || typeof row.status !== "string") {
        throw new Error("Application insert returned an invalid row.");
      }
      return { tracking_code: row.tracking_code, status: row.status };
    }

    const errorText = await response.text();
    if (response.status === 409 && errorText.includes("submission_token")) {
      const existing = await findSubmission(submissionToken);
      if (existing) return existing;
    } else if (response.status === 409 && errorText.includes("tracking_code")) {
      continue;
    }

    console.error(`Application insert returned HTTP ${response.status}.`);
    throw new Error("Application insert failed.");
  }

  console.error("Tracking-code collision retry limit reached.");
  throw new Error("A unique tracking code could not be generated.");
}

Deno.serve(async (request) => {
  if (request.method === "OPTIONS") return optionsResponse();
  if (request.method !== "POST") return jsonResponse({ error: "method_not_allowed" }, 405);

  try {
    const body = await readJsonBody(request, 160_000);
    if (!body) return jsonResponse({ error: "invalid_request" }, 400);
    if (typeof body.honeypot === "string" && body.honeypot.trim()) {
      return jsonResponse({ error: "invalid_request" }, 400);
    }
    if (typeof body.submissionToken !== "string"
      || !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(body.submissionToken)) {
      return jsonResponse({ error: "invalid_request" }, 400);
    }

    let application: ApplicationInput;
    try {
      application = validateApplication(body.application);
    } catch (error) {
      if (error instanceof ValidationError) return jsonResponse({ error: "invalid_application" }, 400);
      throw error;
    }

    if (!await enforceRateLimit(request, "submit", 86_400, 3)) {
      return jsonResponse({ error: "rate_limited" }, 429);
    }

    const result = await insertApplication(body.submissionToken, application);
    return jsonResponse({
      trackingCode: result.tracking_code,
      status: result.status
    }, 201);
  } catch (error) {
    console.error("Application submission failed.", error instanceof Error ? error.message : "Unknown error.");
    return jsonResponse({ error: "service_unavailable" }, 503);
  }
});
