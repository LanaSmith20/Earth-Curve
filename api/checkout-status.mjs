import { timingSafeEqual } from "node:crypto";

// Read-only, owner-only endpoint for Earth & Curve's Stripe Sandbox.
// Never returns personal details or accesses live orders.
function json(data, status = 200) {
  return Response.json(data, {
    status,
    headers: {
      "Cache-Control": "no-store, private",
      "X-Content-Type-Options": "nosniff",
    },
  });
}

function matchesToken(request, expected) {
  const supplied = request.headers.get("x-checkout-test-token") || "";
  if (
    !/^[a-f0-9]{64}$/i.test(supplied) ||
    !/^[a-f0-9]{64}$/i.test(expected || "")
  )
    return false;
  return timingSafeEqual(Buffer.from(supplied), Buffer.from(expected));
}

function validSessionId(value) {
  return (
    typeof value === "string" && /^cs_test_[A-Za-z0-9]{1,240}$/.test(value)
  );
}

async function selectRows(base, headers, table, select, filters) {
  const url = new URL(base + "/rest/v1/" + table);
  url.searchParams.set("select", select);
  url.searchParams.set("limit", "2");
  for (const [column, value] of Object.entries(filters)) {
    url.searchParams.set(column, "eq." + String(value));
  }
  const response = await fetch(url, {
    method: "GET",
    headers,
    cache: "no-store",
    redirect: "error",
    signal: AbortSignal.timeout(10000),
  });
  if (!response.ok) throw new Error("Sandbox read unavailable");
  const rows = await response.json();
  if (!Array.isArray(rows) || rows.length > 1) {
    throw new Error("Unexpected sandbox records");
  }
  return rows;
}

export async function POST(request) {
  const token = process.env.CHECKOUT_TEST_TOKEN;
  const stripeKey = process.env.STRIPE_TEST_SECRET_KEY;
  const supabaseUrl = process.env.SUPABASE_URL;
  const supabaseKey =
    process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (
    !token ||
    !/^[a-f0-9]{64}$/i.test(token) ||
    !stripeKey?.startsWith("sk_test_") ||
    !supabaseUrl ||
    !supabaseKey
  ) {
    return json({ success: false, error: "Test status unavailable" }, 503);
  }
  if (!matchesToken(request, token)) {
    return json({ success: false, error: "Test access denied" }, 403);
  }
  let data;
  try {
    if (
      !/^application\/json(?:\s*;|$)/i.test(
        request.headers.get("content-type") || "",
      )
    ) {
      return json({ success: false, error: "Invalid request" }, 400);
    }
    const raw = await request.text();
    if (raw.length > 2000)
      return json({ success: false, error: "Request too large" }, 413);
    data = JSON.parse(raw);
  } catch {
    return json({ success: false, error: "Invalid request" }, 400);
  }
  if (!validSessionId(data?.session_id)) {
    return json({ success: false, error: "Invalid test session" }, 400);
  }
  try {
    const base = supabaseUrl.replace(/\/$/, "");
    if (new URL(base).protocol !== "https:")
      throw new Error("Invalid database configuration");
    const headers = { apikey: supabaseKey };
    if (!supabaseKey.startsWith("sb_secret_")) {
      headers.Authorization = "Bearer " + supabaseKey;
    }

    // The signed webhook is responsible for validating Stripe and writing
    // the order. A redirect, browser parameter or cart is NOT proof of payment.
    const sessions = await selectRows(
      base,
      headers,
      "checkout_test_sessions",
      "order_id",
      { stripe_session_id: data.session_id },
    );
    if (sessions.length === 0) {
      return json({ success: false, error: "Test session not found" }, 404);
    }
    const orderId = sessions[0].order_id;
    if (orderId === null) {
      return json({ success: true, test_mode: true, status: "pending" }, 202);
    }
    if (
      typeof orderId !== "string" ||
      !/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(
        orderId,
      )
    ) {
      throw new Error("Unexpected sandbox order reference");
    }
    const orders = await selectRows(
      base,
      headers,
      "checkout_test_orders",
      "order_number,payment_status,total,currency",
      { id: orderId, stripe_session_id: data.session_id },
    );
    const order = orders[0];
    if (!order) throw new Error("Sandbox order not found");
    if (order.payment_status !== "paid") {
      return json({ success: true, test_mode: true, status: "pending" }, 202);
    }
    if (
      !Number.isSafeInteger(order.order_number) ||
      order.order_number < 1 ||
      !Number.isSafeInteger(order.total) ||
      order.total <= 0 ||
      order.currency !== "GBP"
    ) {
      throw new Error("Unexpected sandbox order data");
    }
    return json({
      success: true,
      test_mode: true,
      status: "confirmed",
      order_number: order.order_number,
      total: order.total,
      currency: order.currency,
    });
  } catch {
    // Do not log the session ID, token, customer data or database response.
    console.error("Sandbox order status read failed");
    return json({ success: false, error: "Test status unavailable" }, 503);
  }
}
