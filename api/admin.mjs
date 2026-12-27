// Earth & Curve - private, read-only SANDBOX administration.
// Save this file as api/admin.mjs. No dependencies or secrets in this file.
const SITE_ORIGIN = "https://earth-curve-sigma.vercel.app";
const COOKIE_NAME = "__Host-earthcurve-admin";
const COOKIE_FLAGS = "Path=/; HttpOnly; Secure; SameSite=Strict";
const MAX_SESSION_SECONDS = 1800;

function json(data, status = 200, cookie) {
  const headers = {
    "Cache-Control": "no-store, private",
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "no-referrer",
    "X-Robots-Tag": "noindex, nofollow",
  };
  if (cookie) headers["Set-Cookie"] = cookie;
  return Response.json(data, { status, headers });
}

function fail(message, status, clear = false) {
  return json(
    { success: false, error: message },
    status,
    clear ? COOKIE_NAME + "=; " + COOKIE_FLAGS + "; Max-Age=0" : undefined,
  );
}

function config() {
  const url = new URL(process.env.SUPABASE_URL || "");
  const key = process.env.SUPABASE_PUBLISHABLE_KEY || "";
  // Only the publishable key is allowed. Access is enforced using the user's JWT.
  if (
    url.protocol !== "https:" ||
    url.username ||
    url.password ||
    url.pathname !== "/" ||
    url.search ||
    url.hash ||
    !/^sb_publishable_[A-Za-z0-9_-]+$/.test(key)
  ) {
    throw new Error("Admin configuration unavailable");
  }
  return { base: url.origin, key };
}

function validToken(token) {
  return (
    typeof token === "string" &&
    token.length <= 3500 &&
    /^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(token)
  );
}

function sessionToken(request) {
  const cookies = request.headers.get("cookie") || "";
  const matches = cookies
    .split(";")
    .map((c) => c.trim())
    .filter((c) => c.startsWith(COOKIE_NAME + "="));
  if (matches.length !== 1) return null;
  const token = matches[0].slice(COOKIE_NAME.length + 1);
  return validToken(token) ? token : null;
}

async function supabase(cfg, path, body, token) {
  const headers = {
    apikey: cfg.key,
    "Content-Type": "application/json",
    Accept: "application/json",
  };
  if (token) headers.Authorization = "Bearer " + token;
  return fetch(cfg.base + path, {
    method: "POST",
    headers,
    body: JSON.stringify(body),
    cache: "no-store",
    redirect: "error",
    signal: AbortSignal.timeout(12000),
  });
}

async function remoteLogout(cfg, token) {
  // The browser never receives or stores the refresh token.
  // Attempt to revoke the associated Supabase refresh session too.
  if (!validToken(token)) return;
  try {
    await supabase(cfg, "/auth/v1/logout?scope=local", {}, token);
  } catch {
    // The cookie is cleared even if the remote logout service is unavailable.
  }
}

export async function GET(request) {
  if (request.headers.get("sec-fetch-site") === "cross-site") {
    return fail("Access denied.", 403);
  }
  const token = sessionToken(request);
  if (!token) return fail("Please sign in.", 401);
  try {
    const cfg = config();
    // Supabase validates the signed JWT and the RPC rechecks the admin allowlist.
    const response = await supabase(
      cfg,
      "/rest/v1/rpc/earth_curve_admin_sandbox_dashboard",
      {},
      token,
    );
    if (response.status === 401 || response.status === 403) {
      return fail("Your session has expired or access was denied.", 401, true);
    }
    if (!response.ok) throw new Error("Dashboard unavailable");
    const data = await response.json();
    if (
      data?.success !== true ||
      data?.test_mode !== true ||
      !data.summary ||
      !Array.isArray(data.orders) ||
      !Array.isArray(data.inventory)
    ) {
      throw new Error("Invalid dashboard response");
    }
    // The SQL function explicitly selects non-personal Sandbox fields only.
    return json(data);
  } catch {
    return fail("The test dashboard is temporarily unavailable.", 503);
  }
}

export async function POST(request) {
  // Prevent a third-party website from signing the user in or out.
  if (
    request.headers.get("origin") !== SITE_ORIGIN ||
    ["cross-site", "same-site"].includes(request.headers.get("sec-fetch-site"))
  ) {
    return fail("Access denied.", 403);
  }
  if (
    !/^application\/json(?:\s*;|$)/i.test(
      request.headers.get("content-type") || "",
    )
  ) {
    return fail("Invalid request.", 400);
  }
  let body;
  try {
    if (Number(request.headers.get("content-length")) > 8192) {
      return fail("Request too large.", 413);
    }
    const raw = await request.text();
    if (raw.length > 8192) return fail("Request too large.", 413);
    body = JSON.parse(raw);
  } catch {
    return fail("Invalid request.", 400);
  }

  if (body?.action === "logout") {
    try {
      await remoteLogout(config(), sessionToken(request));
    } catch {
      // Always remove the local session even if configuration is unavailable.
    }
    return json(
      { success: true },
      200,
      COOKIE_NAME + "=; " + COOKIE_FLAGS + "; Max-Age=0",
    );
  }

  if (
    body?.action !== "login" ||
    typeof body.email !== "string" ||
    body.email.trim().length > 254 ||
    !/^[^\s@]+@[^\s@]+$/.test(body.email.trim()) ||
    typeof body.password !== "string" ||
    body.password.length < 1 ||
    body.password.length > 1024
  ) {
    return fail("Enter your email and password.", 400);
  }

  let cfg;
  let token;
  try {
    cfg = config();
    const response = await supabase(cfg, "/auth/v1/token?grant_type=password", {
      email: body.email.trim(),
      password: body.password,
    });

    if (response.status === 429) {
      return fail("Too many attempts. Please try again later.", 429);
    }
    if ([400, 401, 403, 422].includes(response.status)) {
      return fail("Unable to sign in with those details.", 401, true);
    }
    if (!response.ok) throw new Error("Authentication unavailable");

    const auth = await response.json();
    token = auth.access_token;
    const lifetime = Math.min(
      MAX_SESSION_SECONDS,
      Math.floor(Number(auth.expires_in) || 0),
    );
    if (!validToken(token) || lifetime < 1) {
      throw new Error("Invalid authentication response");
    }

    const allowed = await supabase(
      cfg,
      "/rest/v1/rpc/earth_curve_admin_allowed",
      {},
      token,
    );
    if (
      allowed.status === 401 ||
      allowed.status === 403 ||
      (allowed.ok && (await allowed.json()) !== true)
    ) {
      await remoteLogout(cfg, token);
      return fail("Unable to sign in with those details.", 401, true);
    }
    if (!allowed.ok) throw new Error("Permission verification unavailable");

    return json(
      { success: true, test_mode: true },
      200,
      COOKIE_NAME + "=" + token + "; " + COOKIE_FLAGS + "; Max-Age=" + lifetime,
    );
  } catch {
    // Never log a password, access token, key, account email or customer data.
    if (cfg && token) await remoteLogout(cfg, token);
    return fail("Sign-in is temporarily unavailable.", 503, true);
  }
}
