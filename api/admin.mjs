// Earth & Curve - private SANDBOX administration with stock and order management.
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
    if (new URL(request.url).searchParams.get("view") === "catalog") {
      const response = await supabase(
        cfg,
        "/rest/v1/rpc/earth_curve_admin_catalog_drafts",
        {},
        token,
      );
      if ([401, 403].includes(response.status)) {
        return fail(
          "Your session has expired or access was denied.",
          401,
          true,
        );
      }
      if (!response.ok) throw new Error("Draft catalogue unavailable");
      const data = await response.json();
      if (
        data?.success !== true ||
        data.draft_mode !== true ||
        !Array.isArray(data.drafts) ||
        !Array.isArray(data.colours)
      ) {
        throw new Error("Invalid draft catalogue response");
      }
      return json(data);
    }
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

// Only the isolated sandbox inventory may be edited. The database checks the
// signed user identity and locks the inventory row while saving the change.
async function updateStock(request, body) {
  const token = sessionToken(request);
  if (!token) return fail("Please sign in.", 401);

  if (
    typeof body.sku !== "string" ||
    body.sku.length < 1 ||
    body.sku.length > 120 ||
    !Number.isInteger(body.expected_stock) ||
    body.expected_stock < 0 ||
    body.expected_stock > 2147483647 ||
    !Number.isInteger(body.expected_reserved) ||
    body.expected_reserved < 0 ||
    body.expected_reserved > 2147483647 ||
    !Number.isInteger(body.new_stock) ||
    body.new_stock < 0 ||
    body.new_stock > 10000
  ) {
    return fail("Enter a whole stock quantity from 0 to 10,000.", 400);
  }

  try {
    const response = await supabase(
      config(),
      "/rest/v1/rpc/earth_curve_admin_set_test_stock",
      {
        p_sku: body.sku,
        p_expected_stock: body.expected_stock,
        p_expected_reserved: body.expected_reserved,
        p_new_stock: body.new_stock,
      },
      token,
    );

    if ([401, 403].includes(response.status)) {
      return fail("Your session has expired or access was denied.", 401, true);
    }
    if (!response.ok) throw new Error("Stock update unavailable");
    const data = await response.json();
    if (data?.test_mode !== true) throw new Error("Unexpected stock response");

    if (data.success === false) {
      const problems = {
        invalid_stock: [400, "Enter a whole stock quantity from 0 to 10,000."],
        variant_not_found: [404, "This variant is no longer available."],
        stock_changed: [
          409,
          "Stock changed since you opened the editor. Review the latest quantities.",
        ],
        below_reserved: [
          409,
          "Physical stock cannot be lower than reserved stock.",
        ],
      };
      const problem = Object.hasOwn(problems, data.code)
        ? problems[data.code]
        : null;
      if (!problem) throw new Error("Unexpected stock response");
      return json(
        { success: false, test_mode: true, code: data.code, error: problem[1] },
        problem[0],
      );
    }

    if (
      data.success !== true ||
      data.sku !== body.sku ||
      data.stock_on_hand !== body.new_stock ||
      data.reserved_stock !== body.expected_reserved ||
      data.available_stock !== body.new_stock - body.expected_reserved ||
      data.available_stock < 0 ||
      data.changed !== (body.new_stock !== body.expected_stock)
    ) {
      throw new Error("Unexpected stock adjustment");
    }
    return json({
      success: true,
      test_mode: true,
      sku: data.sku,
      changed: data.changed,
      stock_on_hand: data.stock_on_hand,
      reserved_stock: data.reserved_stock,
      available_stock: data.available_stock,
    });
  } catch {
    // A timeout could happen after the database committed the update.
    // The UI reloads the inventory rather than attempting a blind retry.
    return fail(
      "Could not confirm the stock update. Refresh before retrying.",
      503,
    );
  }
}

// Advance one existing PAID test order by one permitted stage.
// The RPC checks the admin identity, payment and current status again.
async function updateOrder(request, body) {
  const token = sessionToken(request);
  if (!token) return fail("Please sign in.", 401);

  const transitions = {
    processing: ["in_production", "ready_to_dispatch"],
    in_production: ["ready_to_dispatch"],
    ready_to_dispatch: ["shipped"],
    shipped: ["delivered"],
  };
  if (
    !Number.isSafeInteger(body.order_number) ||
    body.order_number < 1 ||
    typeof body.expected_status !== "string" ||
    typeof body.new_status !== "string" ||
    !Object.hasOwn(transitions, body.expected_status) ||
    !transitions[body.expected_status].includes(body.new_status)
  ) {
    return fail("Invalid order status change.", 400);
  }

  try {
    const response = await supabase(
      config(),
      "/rest/v1/rpc/earth_curve_admin_set_test_order_status",
      {
        p_order_number: body.order_number,
        p_expected_status: body.expected_status,
        p_new_status: body.new_status,
      },
      token,
    );
    if ([401, 403].includes(response.status)) {
      return fail("Your session has expired or access was denied.", 401, true);
    }
    if (!response.ok) throw new Error("Order update unavailable");
    const data = await response.json();
    if (data?.test_mode !== true) throw new Error("Unexpected order response");

    if (data.success === false) {
      const problems = {
        invalid_order_status: [400, "Invalid order status change."],
        order_not_found: [404, "This test order was not found."],
        order_not_paid: [409, "Only paid orders can be progressed."],
        order_changed: [
          409,
          "The order status has changed. Review the latest status.",
        ],
        invalid_transition: [409, "This is not the next permitted stage."],
      };
      const problem = Object.hasOwn(problems, data.code)
        ? problems[data.code]
        : null;
      if (!problem) throw new Error("Unexpected order response");
      return json(
        { success: false, test_mode: true, code: data.code, error: problem[1] },
        problem[0],
      );
    }
    if (
      data.success !== true ||
      data.order_number !== body.order_number ||
      data.previous_status !== body.expected_status ||
      data.status !== body.new_status ||
      !Array.isArray(data.next_statuses)
    ) {
      throw new Error("Unexpected order status response");
    }
    return json({
      success: true,
      test_mode: true,
      order_number: data.order_number,
      previous_status: data.previous_status,
      status: data.status,
    });
  } catch {
    return fail(
      "Could not confirm the order update. Refresh before retrying.",
      503,
    );
  }
}

// Save private catalogue drafts only, never live products or stock.
async function saveDraft(request, body) {
  const token = sessionToken(request);
  if (!token) return fail("Please sign in.", 401);
  if (
    typeof body.id !== "string" ||
    !/^[a-z0-9][a-z0-9_-]{0,79}$/.test(body.id) ||
    !Number.isInteger(body.expected_revision) ||
    body.expected_revision < 0 ||
    body.expected_revision >= 2147483647 ||
    typeof body.name !== "string" ||
    body.name.trim().length < 2 ||
    body.name.length > 120 ||
    typeof body.category !== "string" ||
    body.category.trim().length < 2 ||
    body.category.length > 70 ||
    !Number.isInteger(body.price) ||
    body.price < 1 ||
    body.price > 1000000 ||
    typeof body.default_colour_id !== "string" ||
    body.default_colour_id.length > 80 ||
    !Array.isArray(body.colour_ids) ||
    body.colour_ids.length < 1 ||
    body.colour_ids.length > 30 ||
    body.colour_ids.some(
      (c) => typeof c !== "string" || c.length < 1 || c.length > 80,
    ) ||
    new Set(body.colour_ids).size !== body.colour_ids.length ||
    !body.colour_ids.includes(body.default_colour_id) ||
    typeof body.image !== "string" ||
    body.image.length > 240 ||
    typeof body.description !== "string" ||
    body.description.length > 4000
  ) {
    return fail("Check the product details, price and colour selection.", 400);
  }
  try {
    const response = await supabase(
      config(),
      "/rest/v1/rpc/earth_curve_admin_save_catalog_draft",
      {
        p_id: body.id,
        p_expected_revision: body.expected_revision,
        p_name: body.name,
        p_category: body.category,
        p_price: body.price,
        p_default_colour_id: body.default_colour_id,
        p_colour_ids: body.colour_ids,
        p_image: body.image,
        p_description: body.description,
      },
      token,
    );
    if ([401, 403].includes(response.status)) {
      return fail("Your session has expired or access was denied.", 401, true);
    }
    if (!response.ok) throw new Error("Draft save unavailable");
    const data = await response.json();
    if (data?.draft_mode !== true) throw new Error("Unexpected draft response");
    if (data.success === false) {
      const problems = {
        invalid_draft: [400, "Check the name, ID, collection and price."],
        invalid_colours: [400, "Select valid colours and a default colour."],
        invalid_image: [
          400,
          "Use a local image/ photo path or leave it blank.",
        ],
        draft_exists: [409, "This product ID already exists."],
        draft_changed: [409, "This draft has changed. Reload before editing."],
        draft_not_found: [404, "This draft no longer exists."],
      };
      const problem = Object.hasOwn(problems, data.code)
        ? problems[data.code]
        : null;
      if (!problem) throw new Error("Unexpected draft response");
      return json(
        {
          success: false,
          draft_mode: true,
          code: data.code,
          error: problem[1],
        },
        problem[0],
      );
    }
    if (
      data.success !== true ||
      data.id !== body.id ||
      data.revision !== body.expected_revision + 1
    ) {
      throw new Error("Unexpected draft save");
    }
    return json({
      success: true,
      draft_mode: true,
      id: data.id,
      revision: data.revision,
    });
  } catch {
    return fail(
      "Could not confirm the draft save. Refresh before retrying.",
      503,
    );
  }
}

export async function POST(request) {
  // Reject third-party login, logout, stock and order changes.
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

  if (body?.action === "stock_update") return updateStock(request, body);
  if (body?.action === "order_update") return updateOrder(request, body);
  if (body?.action === "catalog_save") return saveDraft(request, body);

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
