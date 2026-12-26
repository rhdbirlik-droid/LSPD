import { getSupabaseConfig, jsonResponse, optionsResponse, readJsonBody, serviceHeaders } from "../_shared/http.ts";

const roles = new Set([
  "officer", "senior_officer", "sergeant", "lieutenant",
  "captain", "command_staff", "administrator"
]);
const rankRoles: Record<string, string[]> = {
  "Probationary Officer": ["officer"],
  "Police Officer I": ["officer"],
  "Police Officer II": ["officer"],
  "Police Officer III": ["senior_officer"],
  "Sergeant I": ["sergeant"],
  "Sergeant II": ["sergeant"],
  "Lieutenant": ["lieutenant"],
  "Lieutenant II": ["command_staff"],
  "Captain": ["captain"],
  "Chief of Police": ["command_staff", "administrator"]
};
const roleLevels: Record<string, number> = {
  officer: 0,
  senior_officer: 1,
  sergeant: 2,
  lieutenant: 3,
  captain: 4,
  command_staff: 5,
  administrator: 6
};
const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

type Actor = { id: string; email: string };

function textField(value: unknown, minimum: number, maximum: number): string | null {
  if (typeof value !== "string") return null;
  const text = value.normalize("NFC").trim();
  return text.length >= minimum && text.length <= maximum ? text : null;
}

function hasOnlyKeys(value: Record<string, unknown>, allowed: string[]): boolean {
  return Object.keys(value).every((key) => allowed.includes(key));
}

async function readJson(response: Response): Promise<unknown> {
  try {
    return await response.json();
  } catch {
    return null;
  }
}

async function verifyActor(token: string, url: string, serviceKey: string): Promise<Actor | null> {
  const response = await fetch(`${url}/auth/v1/user`, {
    headers: { apikey: serviceKey, Authorization: `Bearer ${token}` }
  });
  if (!response.ok) return null;
  const user = await readJson(response) as Record<string, unknown> | null;
  if (!user || typeof user.id !== "string" || typeof user.email !== "string") return null;
  return { id: user.id, email: user.email };
}

async function isAdministrator(
  actorId: string,
  url: string,
  serviceKey: string
): Promise<{ allowed: boolean; superAdmin: boolean }> {
  const query = new URLSearchParams({
    select: "role",
    user_id: `eq.${actorId}`,
    limit: "1"
  });
  const response = await fetch(`${url}/rest/v1/admin_authorizations?${query}`, {
    headers: serviceHeaders(serviceKey)
  });
  if (!response.ok) throw new Error("Administrator authorization lookup failed.");
  const rows = await readJson(response);
  if (!Array.isArray(rows) || !rows[0] || typeof rows[0].role !== "string") {
    return { allowed: false, superAdmin: false };
  }
  return {
    allowed: rows[0].role === "admin" || rows[0].role === "super_admin",
    superAdmin: rows[0].role === "super_admin"
  };
}

async function rateLimited(
  action: "create" | "reset",
  url: string,
  serviceKey: string,
  token: string
): Promise<boolean> {
  const response = await fetch(`${url}/rest/v1/rpc/consume_personnel_management_rate_limit`, {
    method: "POST",
    headers: {
      ...serviceHeaders(serviceKey, true),
      Authorization: `Bearer ${token}`
    },
    body: JSON.stringify({ p_action: action })
  });
  if (!response.ok) throw new Error("Personnel rate-limit check failed.");
  return await response.json() === true;
}

async function canManage(
  targetId: string,
  url: string,
  serviceKey: string,
  token: string
): Promise<boolean> {
  const response = await fetch(`${url}/rest/v1/rpc/personnel_can_manage`, {
    method: "POST",
    headers: {
      ...serviceHeaders(serviceKey, true),
      Authorization: `Bearer ${token}`
    },
    body: JSON.stringify({ p_target_id: targetId })
  });
  if (!response.ok) throw new Error("Personnel authorization check failed.");
  return await response.json() === true;
}

async function rest(
  path: string,
  url: string,
  serviceKey: string,
  method: string,
  body?: unknown,
  token?: string,
  prefer?: string
): Promise<Response> {
  return await fetch(`${url}/rest/v1/${path}`, {
    method,
    headers: {
      ...serviceHeaders(serviceKey, body !== undefined),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(prefer ? { Prefer: prefer } : {})
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) })
  });
}

async function audit(
  actorId: string,
  subjectId: string,
  action: string,
  oldData: unknown,
  newData: unknown,
  url: string,
  serviceKey: string
): Promise<void> {
  const response = await rest("personnel_audit_logs", url, serviceKey, "POST", {
    actor_id: actorId,
    subject_id: subjectId,
    action,
    old_data: oldData,
    new_data: newData
  }, undefined, "return=minimal");
  if (!response.ok) throw new Error("Personnel audit record could not be written.");
}

async function writeProfile(
  userId: string,
  profile: Record<string, unknown>,
  url: string,
  serviceKey: string
): Promise<Response> {
  const query = new URLSearchParams({ user_id: `eq.${userId}` });
  return await rest(`personnel_profiles?${query}`, url, serviceKey, "PATCH", profile, undefined, "return=representation");
}

async function updateAuthUser(
  userId: string,
  body: Record<string, unknown>,
  url: string,
  serviceKey: string
): Promise<Response> {
  return await fetch(`${url}/auth/v1/admin/users/${encodeURIComponent(userId)}`, {
    method: "PUT",
    headers: { ...serviceHeaders(serviceKey, true) },
    body: JSON.stringify(body)
  });
}

async function getProfile(
  userId: string,
  url: string,
  serviceKey: string
): Promise<Record<string, unknown> | null> {
  const query = new URLSearchParams({ select: "*", user_id: `eq.${userId}`, limit: "1" });
  const response = await rest(`personnel_profiles?${query}`, url, serviceKey, "GET");
  if (!response.ok) throw new Error("Personnel profile lookup failed.");
  const rows = await readJson(response);
  return Array.isArray(rows) && rows[0] ? rows[0] as Record<string, unknown> : null;
}

async function getAdminAuthorizationRole(
  userId: string,
  url: string,
  serviceKey: string
): Promise<string | null> {
  const query = new URLSearchParams({ select: "role", user_id: `eq.${userId}`, limit: "1" });
  const response = await rest(`admin_authorizations?${query}`, url, serviceKey, "GET");
  if (!response.ok) throw new Error("Personnel role authorization lookup failed.");
  const rows = await readJson(response);
  return Array.isArray(rows) && rows[0] && typeof rows[0].role === "string"
    ? rows[0].role
    : null;
}

async function restoreProfileChanges(
  userId: string,
  changes: Record<string, unknown>,
  oldProfile: Record<string, unknown>,
  url: string,
  serviceKey: string
): Promise<void> {
  const rollback = Object.fromEntries(
    Object.keys(changes).map((key) => [key, oldProfile[key]])
  );
  const response = await writeProfile(userId, rollback, url, serviceKey);
  if (!response.ok) throw new Error("Personnel profile rollback failed.");
  if (typeof changes.email === "string" && typeof oldProfile.email === "string") {
    const emailRollback = await updateAuthUser(userId, {
      email: oldProfile.email,
      email_confirm: true
    }, url, serviceKey);
    if (!emailRollback.ok) throw new Error("Personnel Auth email rollback failed.");
  }
}

async function restoreAdminAuthorization(
  userId: string,
  previousRole: string | null,
  url: string,
  serviceKey: string
): Promise<void> {
  const query = new URLSearchParams({ user_id: `eq.${userId}` });
  const response = previousRole
    ? await rest("admin_authorizations?on_conflict=user_id", url, serviceKey, "POST", {
      user_id: userId,
      role: previousRole
    }, undefined, "resolution=merge-duplicates,return=minimal")
    : await rest(`admin_authorizations?${query}`, url, serviceKey, "DELETE");
  if (!response.ok) throw new Error("Personnel role authorization rollback failed.");
}

async function handleCreate(
  body: Record<string, unknown>,
  actor: Actor,
  superAdmin: boolean,
  url: string,
  serviceKey: string
): Promise<Response> {
  const portalUrl = Deno.env.get("PERSONNEL_PORTAL_URL");
  if (!portalUrl || !URL.canParse(portalUrl) || new URL(portalUrl).protocol !== "https:") {
    console.error("PERSONNEL_PORTAL_URL must be configured with the HTTPS site base URL.");
    return jsonResponse({ error: "service_unavailable" }, 503);
  }
  const characterName = textField(body.characterName, 2, 100);
  const discordUsername = textField(body.discordUsername, 2, 100);
  const discordUserId = textField(body.discordUserId, 17, 20);
  const badgeNumber = textField(body.badgeNumber, 1, 20);
  const rank = textField(body.rank, 2, 80);
  const email = textField(body.email, 5, 254)?.toLowerCase() ?? null;
  const role = body.role;
  const divisionId = body.divisionId === "" ? null : body.divisionId;
  if (!characterName || !discordUsername || !discordUserId || !badgeNumber || !rank || !email
    || !emailPattern.test(email) || !/^\d{17,20}$/.test(discordUserId)
    || !/^[A-Za-z0-9-]{1,20}$/.test(badgeNumber)
    || typeof role !== "string" || !roles.has(role)
    || !rankRoles[rank]?.includes(role)
    || (divisionId !== null && (typeof divisionId !== "string"
      || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(divisionId)))) {
    return jsonResponse({ error: "invalid_request" }, 400);
  }
  if (role === "administrator" && !superAdmin) return jsonResponse({ error: "forbidden" }, 403);

  if (divisionId) {
    const divisionQuery = new URLSearchParams({ select: "id", id: `eq.${divisionId}`, active: "eq.true", limit: "1" });
    const divisionResponse = await rest(`personnel_divisions?${divisionQuery}`, url, serviceKey, "GET");
    const divisions = await readJson(divisionResponse);
    if (!divisionResponse.ok || !Array.isArray(divisions) || !divisions[0]) {
      return jsonResponse({ error: "invalid_request" }, 400);
    }
  }

  const redirectUrl = `${portalUrl.replace(/\/+$/, "")}/personnel/login/`;
  let inviteResponse: Response;
  try {
    inviteResponse = await fetch(`${url}/auth/v1/invite?redirect_to=${encodeURIComponent(redirectUrl)}`, {
      method: "POST",
      headers: { ...serviceHeaders(serviceKey, true) },
      body: JSON.stringify({
        email,
        data: { password_setup_required: true }
      })
    });
  } catch {
    return jsonResponse({ error: "service_unavailable" }, 503);
  }
  if (!inviteResponse.ok) {
    console.error(`Personnel invitation returned HTTP ${inviteResponse.status}.`);
    return jsonResponse({ error: inviteResponse.status === 422 ? "account_conflict" : "invitation_failed" },
      inviteResponse.status === 422 ? 409 : 503);
  }

  const invited = await readJson(inviteResponse) as Record<string, unknown> | null;
  const user = (invited?.user ?? invited) as Record<string, unknown> | null;
  if (!user || typeof user.id !== "string") {
    console.error("Personnel invitation did not return a user ID.");
    return jsonResponse({ error: "service_unavailable" }, 503);
  }

  const profileResponse = await rest("personnel_profiles", url, serviceKey, "POST", {
    user_id: user.id,
    character_name: characterName,
    discord_username: discordUsername,
    discord_user_id: discordUserId,
    badge_number: badgeNumber,
    rank,
    role,
    division_id: divisionId,
    email
  }, undefined, "return=minimal");
  if (!profileResponse.ok) {
    await fetch(`${url}/auth/v1/admin/users/${encodeURIComponent(user.id)}`, {
      method: "DELETE",
      headers: serviceHeaders(serviceKey)
    });
    const message = await profileResponse.text();
    if (profileResponse.status === 409 || message.includes("unique constraint")) {
      return jsonResponse({ error: "account_conflict" }, 409);
    }
    console.error(`Personnel profile creation returned HTTP ${profileResponse.status}.`);
    return jsonResponse({ error: "service_unavailable" }, 503);
  }

  if (role === "administrator") {
    const authorization = await rest("admin_authorizations", url, serviceKey, "POST", {
      user_id: user.id,
      role: "admin"
    }, undefined, "return=minimal");
    if (!authorization.ok) {
      await rest(`personnel_profiles?user_id=eq.${user.id}`, url, serviceKey, "DELETE");
      await fetch(`${url}/auth/v1/admin/users/${encodeURIComponent(user.id)}`, {
        method: "DELETE",
        headers: serviceHeaders(serviceKey)
      });
      console.error(`Administrator authorization returned HTTP ${authorization.status}.`);
      return jsonResponse({ error: "service_unavailable" }, 503);
    }
  }

  try {
    await audit(actor.id, user.id, "account_created", null, {
      character_name: characterName,
      badge_number: badgeNumber,
      rank,
      role,
      division_id: divisionId
    }, url, serviceKey);
  } catch (error) {
    console.error("Personnel account was created but its audit record failed.", error);
    const rollback = await fetch(`${url}/auth/v1/admin/users/${encodeURIComponent(user.id)}`, {
      method: "DELETE",
      headers: serviceHeaders(serviceKey)
    });
    if (!rollback.ok) console.error("Unlogged personnel account rollback failed.");
    return jsonResponse({ error: "audit_failed" }, 503);
  }
  return jsonResponse({ created: true }, 201);
}

Deno.serve(async (request) => {
  if (request.method === "OPTIONS") return optionsResponse();
  if (request.method !== "POST") return jsonResponse({ error: "method_not_allowed" }, 405);

  const authorization = request.headers.get("authorization") ?? "";
  const token = authorization.match(/^Bearer\s+(.+)$/i)?.[1];
  if (!token) return jsonResponse({ error: "unauthorized" }, 401);

  try {
    const { url, serviceRoleKey } = getSupabaseConfig();
    const actor = await verifyActor(token, url, serviceRoleKey);
    if (!actor) return jsonResponse({ error: "unauthorized" }, 401);
    const actorProfile = await getProfile(actor.id, url, serviceRoleKey);
    if (actorProfile && actorProfile.active !== true) return jsonResponse({ error: "forbidden" }, 403);
    const authorizationLevel = await isAdministrator(actor.id, url, serviceRoleKey);

    const body = await readJsonBody(request, 12_000);
    if (!body || typeof body.action !== "string") return jsonResponse({ error: "invalid_request" }, 400);
    if (body.action === "create") {
      if (!authorizationLevel.allowed) return jsonResponse({ error: "forbidden" }, 403);
      if (!hasOnlyKeys(body, [
        "action", "characterName", "discordUsername", "discordUserId",
        "badgeNumber", "rank", "divisionId", "email", "role"
      ])) return jsonResponse({ error: "invalid_request" }, 400);
      if (!await rateLimited("create", url, serviceRoleKey, token)) {
        return jsonResponse({ error: "rate_limited" }, 429);
      }
      return await handleCreate(body, actor, authorizationLevel.superAdmin, url, serviceRoleKey);
    }

    if (typeof body.personnelId !== "string"
      || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(body.personnelId)) {
      return jsonResponse({ error: "invalid_request" }, 400);
    }
    const targetId = body.personnelId;
    const allowedFields = body.action === "update"
      ? ["action", "personnelId", "rank", "divisionId", "characterName", "discordUsername", "discordUserId", "badgeNumber", "email", "role"]
      : body.action === "set_active"
        ? ["action", "personnelId", "active"]
        : body.action === "reset"
          ? ["action", "personnelId"]
          : [];
    if (!hasOnlyKeys(body, allowedFields)) return jsonResponse({ error: "invalid_request" }, 400);
    const oldProfile = await getProfile(targetId, url, serviceRoleKey);
    if (!oldProfile) return jsonResponse({ error: "not_found" }, 404);

    if (body.action === "reset") {
      if (!authorizationLevel.allowed) return jsonResponse({ error: "forbidden" }, 403);
      if (oldProfile.role === "administrator" && !authorizationLevel.superAdmin) {
        return jsonResponse({ error: "forbidden" }, 403);
      }
      if (!await rateLimited("reset", url, serviceRoleKey, token)) {
        return jsonResponse({ error: "rate_limited" }, 429);
      }

      for (const [column, value, operator] of [
        ["email", email, "eq"],
        ["discord_user_id", discordUserId, "eq"],
        ["badge_number", badgeNumber, "ilike"]
      ]) {
        const duplicateQuery = new URLSearchParams({
          select: "user_id",
          [column]: `${operator}.${value}`,
          limit: "1"
        });
        const duplicateResponse = await rest(
          `personnel_profiles?${duplicateQuery}`,
          url,
          serviceKey,
          "GET"
        );
        const duplicates = await readJson(duplicateResponse);
        if (!duplicateResponse.ok) throw new Error("Personnel duplicate check failed.");
        if (Array.isArray(duplicates) && duplicates.length > 0) {
          return jsonResponse({ error: "account_conflict" }, 409);
        }
      }

      const portalUrl = Deno.env.get("PERSONNEL_PORTAL_URL");
      if (!portalUrl || !URL.canParse(portalUrl) || new URL(portalUrl).protocol !== "https:") {
        console.error("PERSONNEL_PORTAL_URL must be configured with the HTTPS site base URL.");
        return jsonResponse({ error: "service_unavailable" }, 503);
      }
      const recoverUrl = `${url}/auth/v1/recover?redirect_to=${encodeURIComponent(
        `${portalUrl.replace(/\/+$/, "")}/personnel/login/`
      )}`;
      const response = await fetch(recoverUrl, {
        method: "POST",
        headers: { ...serviceHeaders(serviceRoleKey, true) },
        body: JSON.stringify({ email: oldProfile.email })
      });
      if (!response.ok) {
        console.error(`Personnel recovery request returned HTTP ${response.status}.`);
        return jsonResponse({ error: "service_unavailable" }, 503);
      }
      await audit(actor.id, targetId, "password_recovery_requested", null, null, url, serviceRoleKey);
      return jsonResponse({ sent: true });
    }

    if (body.action === "set_active") {
      if (!authorizationLevel.allowed) return jsonResponse({ error: "forbidden" }, 403);
      if (oldProfile.role === "administrator" && !authorizationLevel.superAdmin) {
        return jsonResponse({ error: "forbidden" }, 403);
      }
      const isSelf = targetId === actor.id;
      if (!authorizationLevel.superAdmin && isSelf) return jsonResponse({ error: "forbidden" }, 403);
      if (typeof body.active !== "boolean") return jsonResponse({ error: "invalid_request" }, 400);
      const update = await writeProfile(targetId, { active: body.active }, url, serviceRoleKey);
      if (!update.ok) {
        console.error(`Personnel activation update returned HTTP ${update.status}.`);
        return jsonResponse({ error: "service_unavailable" }, 503);
      }
      const authUpdate = await updateAuthUser(targetId, {
        ban_duration: body.active ? "none" : "876000h"
      }, url, serviceRoleKey);
      if (!authUpdate.ok) {
        await writeProfile(targetId, { active: oldProfile.active }, url, serviceRoleKey);
        console.error(`Personnel Auth status update returned HTTP ${authUpdate.status}.`);
        return jsonResponse({ error: "service_unavailable" }, 503);
      }
      try {
        await audit(actor.id, targetId, body.active ? "account_activated" : "account_deactivated",
          { active: oldProfile.active }, { active: body.active }, url, serviceRoleKey);
      } catch (error) {
        console.error("Personnel activation audit failed; restoring the previous account state.", error);
        const profileRollback = await writeProfile(targetId, { active: oldProfile.active }, url, serviceRoleKey);
        const authRollback = await updateAuthUser(targetId, {
          ban_duration: oldProfile.active === true ? "none" : "876000h"
        }, url, serviceRoleKey);
        if (!profileRollback.ok || !authRollback.ok) {
          console.error("Personnel account-state rollback was incomplete.");
        }
        return jsonResponse({ error: "audit_failed" }, 503);
      }
      return jsonResponse({ updated: true });
    }

    if (body.action === "update") {
      if (oldProfile.role === "administrator" && !authorizationLevel.superAdmin) {
        return jsonResponse({ error: "forbidden" }, 403);
      }
      const hasManagementScope = authorizationLevel.allowed
        || await canManage(targetId, url, serviceRoleKey, token);
      if (!hasManagementScope) {
        return jsonResponse({ error: "forbidden" }, 403);
      }
      const changes: Record<string, unknown> = {};
      if (hasManagementScope) {
        if (body.rank !== undefined) {
          const rank = textField(body.rank, 2, 80);
          if (!rank) return jsonResponse({ error: "invalid_request" }, 400);
          changes.rank = rank;
        }
        if (body.divisionId !== undefined) {
          if (body.divisionId !== null && body.divisionId !== ""
            && (typeof body.divisionId !== "string"
              || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(body.divisionId))) {
            return jsonResponse({ error: "invalid_request" }, 400);
          }
          changes.division_id = body.divisionId || null;
        }
      }
      if (authorizationLevel.allowed) {
        for (const [field, column, min, max] of [
          ["characterName", "character_name", 2, 100],
          ["discordUsername", "discord_username", 2, 100],
          ["discordUserId", "discord_user_id", 17, 20],
          ["badgeNumber", "badge_number", 1, 20],
          ["email", "email", 5, 254]
        ] as const) {
          if (body[field] === undefined) continue;
          const value = textField(body[field], min, max);
          if (!value || (field === "email" && !emailPattern.test(value))
            || (field === "discordUserId" && !/^\d{17,20}$/.test(value))
            || (field === "badgeNumber" && !/^[A-Za-z0-9-]{1,20}$/.test(value))) {
            return jsonResponse({ error: "invalid_request" }, 400);
          }
          changes[column] = field === "email" ? value.toLowerCase() : value;
        }
        if (body.role !== undefined) {
          if (typeof body.role !== "string" || !roles.has(body.role)
            || ((body.role === "administrator" || oldProfile.role === "administrator")
              && !authorizationLevel.superAdmin)) {
            return jsonResponse({ error: "invalid_request" }, 400);
          }
          changes.role = body.role;
        }
      } else if (body.characterName !== undefined || body.discordUsername !== undefined
        || body.discordUserId !== undefined || body.badgeNumber !== undefined
        || body.email !== undefined || body.role !== undefined) {
        return jsonResponse({ error: "forbidden" }, 403);
      }
      if (Object.keys(changes).length === 0) return jsonResponse({ error: "invalid_request" }, 400);
      if (typeof changes.rank === "string") {
        const rolesForRank = rankRoles[changes.rank];
        const nextRole = typeof changes.role === "string" ? changes.role : oldProfile.role;
        if (!rolesForRank?.includes(String(nextRole))) {
          if (!authorizationLevel.allowed && rolesForRank?.length === 1) {
            changes.role = rolesForRank[0];
          } else {
            return jsonResponse({ error: "invalid_request" }, 400);
          }
        }
        const effectiveRole = String(changes.role ?? oldProfile.role);
        if (!authorizationLevel.allowed
          && roleLevels[effectiveRole] >= roleLevels[String(actorProfile?.role)]) {
          return jsonResponse({ error: "forbidden" }, 403);
        }
      } else if (typeof changes.role === "string"
        && !rankRoles[String(oldProfile.rank)]?.includes(changes.role)) {
        return jsonResponse({ error: "invalid_request" }, 400);
      }
      if (changes.role === "administrator" && !authorizationLevel.superAdmin) {
        return jsonResponse({ error: "forbidden" }, 403);
      }
      if (targetId === actor.id && typeof changes.role === "string"
        && changes.role !== oldProfile.role && changes.role !== "administrator") {
        return jsonResponse({ error: "forbidden" }, 403);
      }
      if (typeof changes.division_id === "string") {
        const divisionQuery = new URLSearchParams({
          select: "id",
          id: `eq.${changes.division_id}`,
          active: "eq.true",
          limit: "1"
        });
        const division = await rest(`personnel_divisions?${divisionQuery}`, url, serviceRoleKey, "GET");
        const rows = await readJson(division);
        if (!division.ok || !Array.isArray(rows) || !rows[0]) {
          return jsonResponse({ error: "invalid_request" }, 400);
        }
      }
      const changesAdminAuthorization = typeof changes.role === "string"
        && changes.role !== oldProfile.role
        && (changes.role === "administrator" || oldProfile.role === "administrator");
      const previousAdminRole = changesAdminAuthorization
        ? await getAdminAuthorizationRole(targetId, url, serviceRoleKey)
        : null;
      if (typeof changes.email === "string") {
        const emailUpdate = await updateAuthUser(targetId, {
          email: changes.email,
          email_confirm: true
        }, url, serviceRoleKey);
        if (!emailUpdate.ok) {
          if (emailUpdate.status === 422 || emailUpdate.status === 409) {
            return jsonResponse({ error: "account_conflict" }, 409);
          }
          console.error(`Personnel Auth email update returned HTTP ${emailUpdate.status}.`);
          return jsonResponse({ error: "service_unavailable" }, 503);
        }
      }
      const updated = await writeProfile(targetId, changes, url, serviceRoleKey);
      if (!updated.ok) {
        const errorText = await updated.text();
        if (typeof changes.email === "string" && typeof oldProfile.email === "string") {
          const rollback = await updateAuthUser(targetId, {
            email: oldProfile.email,
            email_confirm: true
          }, url, serviceRoleKey);
          if (!rollback.ok) console.error("Personnel Auth email rollback failed.");
        }
        if (updated.status === 409 || errorText.includes("unique constraint")) {
          return jsonResponse({ error: "account_conflict" }, 409);
        }
        console.error(`Personnel profile update returned HTTP ${updated.status}.`);
        return jsonResponse({ error: "service_unavailable" }, 503);
      }
      let promotionId: string | null = null;
      let authorizationChanged = false;
      if (typeof changes.rank === "string" && changes.rank !== oldProfile.rank) {
        const promotion = await rest("personnel_promotions", url, serviceRoleKey, "POST", {
          personnel_id: targetId,
          previous_rank: oldProfile.rank,
          new_rank: changes.rank,
          created_by: actor.id
        }, undefined, "return=representation");
        if (!promotion.ok) {
          console.error(`Personnel promotion history returned HTTP ${promotion.status}.`);
          try {
            await restoreProfileChanges(targetId, changes, oldProfile, url, serviceRoleKey);
          } catch (rollbackError) {
            console.error("Personnel profile rollback failed after promotion-history failure.", rollbackError);
          }
          return jsonResponse({ error: "audit_failed" }, 503);
        }
        const promotionRows = await readJson(promotion);
        if (!Array.isArray(promotionRows) || !promotionRows[0] || typeof promotionRows[0].id !== "string") {
          console.error("Personnel promotion history returned no record ID.");
          try {
            await restoreProfileChanges(targetId, changes, oldProfile, url, serviceRoleKey);
          } catch (rollbackError) {
            console.error("Personnel profile rollback failed after promotion-history failure.", rollbackError);
          }
          return jsonResponse({ error: "audit_failed" }, 503);
        }
        promotionId = promotionRows[0].id;
      }
      if (typeof changes.role === "string" && changes.role !== oldProfile.role
        && changesAdminAuthorization) {
        const adminQuery = new URLSearchParams({ user_id: `eq.${targetId}` });
        const roleResponse = changes.role === "administrator"
          ? await rest("admin_authorizations?on_conflict=user_id", url, serviceRoleKey, "POST", {
            user_id: targetId,
            role: "admin"
          }, undefined, "resolution=merge-duplicates,return=minimal")
          : await rest(`admin_authorizations?${adminQuery}`, url, serviceRoleKey, "DELETE");
        if (!roleResponse.ok) {
          console.error(`Personnel role authorization returned HTTP ${roleResponse.status}.`);
          try {
            await restoreProfileChanges(targetId, changes, oldProfile, url, serviceRoleKey);
            await restoreAdminAuthorization(targetId, previousAdminRole, url, serviceRoleKey);
            if (promotionId) {
              const promotionRollback = await rest(
                `personnel_promotions?id=eq.${encodeURIComponent(promotionId)}`,
                url,
                serviceRoleKey,
                "DELETE"
              );
              if (!promotionRollback.ok) console.error("Personnel promotion rollback failed.");
            }
          } catch (rollbackError) {
            console.error("Personnel profile rollback failed after authorization failure.", rollbackError);
          }
          return jsonResponse({ error: "service_unavailable" }, 503);
        }
        authorizationChanged = true;
      }
      try {
        await audit(actor.id, targetId, "profile_updated",
          {
            character_name: oldProfile.character_name,
            discord_username: oldProfile.discord_username,
            discord_user_id: oldProfile.discord_user_id,
            badge_number: oldProfile.badge_number,
            email: oldProfile.email,
            rank: oldProfile.rank,
            role: oldProfile.role,
            division_id: oldProfile.division_id
          },
          changes, url, serviceRoleKey);
      } catch (error) {
        console.error("Personnel profile audit failed; restoring the previous profile.", error);
        try {
          await restoreProfileChanges(targetId, changes, oldProfile, url, serviceRoleKey);
          if (authorizationChanged) {
            await restoreAdminAuthorization(targetId, previousAdminRole, url, serviceRoleKey);
          }
          if (promotionId) {
            const promotionRollback = await rest(
              `personnel_promotions?id=eq.${encodeURIComponent(promotionId)}`,
              url,
              serviceRoleKey,
              "DELETE"
            );
            if (!promotionRollback.ok) throw new Error("Personnel promotion rollback failed.");
          }
        } catch (rollbackError) {
          console.error("Personnel profile rollback after audit failure was incomplete.", rollbackError);
        }
        return jsonResponse({ error: "audit_failed" }, 503);
      }
      return jsonResponse({ updated: true });
    }

    return jsonResponse({ error: "invalid_request" }, 400);
  } catch (error) {
    console.error("Personnel management request failed.", error instanceof Error ? error.message : "Unknown error.");
    return jsonResponse({ error: "service_unavailable" }, 503);
  }
});
