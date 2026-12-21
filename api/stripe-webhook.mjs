import { createHmac, timingSafeEqual } from "node:crypto";

const ORDER_STAGE = "earth_curve_sandbox_orders";
const STOCK_STAGE = "earth_curve_sandbox_stock";
const MAX_PAYLOAD_BYTES = 1024 * 1024;
const SIGNATURE_TOLERANCE_SECONDS = 300;

function json(data, status = 200) {
  return Response.json(data, {
    status,
    headers: { "Cache-Control": "no-store" },
  });
}

// Verify Stripe's HMAC against the unmodified HTTP request body.
// Accept multiple v1 signatures (for instance when a secret is rotated).
function validStripeSignature(rawBody, header, secret) {
  if (!header || header.length > 8192) return false;

  const fields = header.split(",").map((part) => part.trim());
  const timestamps = fields.filter((part) => part.startsWith("t="));
  const signatures = fields.filter((part) => part.startsWith("v1="));

  if (timestamps.length !== 1 || signatures.length === 0) return false;

  const timestamp = timestamps[0].slice(2);
  if (!/^\d{1,12}$/.test(timestamp)) return false;

  if (
    Math.abs(Date.now() / 1000 - Number(timestamp)) >
    SIGNATURE_TOLERANCE_SECONDS
  )
    return false;

  const expected = createHmac("sha256", secret)
    .update(timestamp + ".")
    .update(rawBody)
    .digest();

  return signatures.some((part) => {
    const value = part.slice(3);
    if (!/^[a-fA-F0-9]{64}$/.test(value)) return false;
    const supplied = Buffer.from(value, "hex");
    return timingSafeEqual(expected, supplied);
  });
}

function nonNegativeAmount(value) {
  return Number.isSafeInteger(value) && value >= 0 && value <= 2147483647;
}

function optionalText(value) {
  return typeof value === "string" ? value : null;
}

export async function POST(request) {
  const stripeKey = process.env.STRIPE_TEST_SECRET_KEY;
  const webhookSecret = process.env.STRIPE_TEST_WEBHOOK_SECRET;
  const supabaseUrl = process.env.SUPABASE_URL;
  const supabaseKey =
    process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY;

  // Sandbox only. Never process live payments through this endpoint.
  if (
    !stripeKey?.startsWith("sk_test_") ||
    !webhookSecret?.startsWith("whsec_") ||
    !supabaseUrl ||
    !supabaseKey
  ) {
    console.error("Sandbox webhook configuration unavailable");
    return json({ received: false }, 503);
  }

  try {
    if (
      Number(request.headers.get("content-length") || 0) > MAX_PAYLOAD_BYTES
    ) {
      return json({ received: false }, 413);
    }

    const rawBody = Buffer.from(await request.arrayBuffer());

    if (rawBody.length > MAX_PAYLOAD_BYTES) {
      return json({ received: false }, 413);
    }

    if (
      !validStripeSignature(
        rawBody,
        request.headers.get("stripe-signature"),
        webhookSecret,
      )
    ) {
      return json({ received: false, error: "Invalid signature" }, 400);
    }

    let event;
    try {
      event = JSON.parse(rawBody.toString("utf8"));
    } catch {
      return json({ received: false }, 400);
    }

    if (event?.livemode !== false || event.object !== "event") {
      return json({ received: false, error: "Sandbox events only" }, 400);
    }

    if (
      event.type !== "checkout.session.completed" &&
      event.type !== "checkout.session.async_payment_succeeded" &&
      event.type !== "checkout.session.expired"
    ) {
      return json({ received: true, ignored: true });
    }

    const eventSession = event.data?.object;

    // Old sandbox sessions were created before cart snapshots existed.
    // Do not turn those older payments into incomplete orders.
    const stage = eventSession?.metadata?.integration_stage;
    if (stage !== ORDER_STAGE && stage !== STOCK_STAGE) {
      return json({ received: true, ignored: true });
    }

    if (event.type === "checkout.session.expired" && stage !== STOCK_STAGE) {
      return json({ received: true, ignored: true });
    }

    if (
      eventSession.object !== "checkout.session" ||
      eventSession.livemode !== false ||
      typeof eventSession.id !== "string" ||
      !/^cs_test_[A-Za-z0-9_]+$/.test(eventSession.id)
    ) {
      return json({ received: false }, 400);
    }

    const sessionId = eventSession.id;

    // Retrieve the current Checkout Session directly from Stripe.
    // Do not trust a success page or mere redirect as proof of payment.
    const stripeResponse = await fetch(
      "https://api.stripe.com/v1/checkout/sessions/" +
        encodeURIComponent(sessionId) +
        "?expand%5B%5D=payment_intent",
      {
        headers: { Authorization: `Bearer ${stripeKey}` },
        cache: "no-store",
      },
    );

    if (!stripeResponse.ok) {
      console.error("Sandbox Stripe retrieval failed", {
        status: stripeResponse.status,
      });
      return json({ received: false }, 502);
    }

    const session = await stripeResponse.json();

    if (
      session.id !== sessionId ||
      session.object !== "checkout.session" ||
      session.livemode !== false ||
      session.mode !== "payment" ||
      session.metadata?.integration_stage !== stage ||
      session.currency !== "gbp"
    ) {
      throw new Error("Unexpected sandbox session");
    }

    const supabaseHeaders = {
      apikey: supabaseKey,
      "Content-Type": "application/json",
    };

    if (!supabaseKey.startsWith("sb_secret_")) {
      supabaseHeaders.Authorization = `Bearer ${supabaseKey}`;
    }

    // Release only an authentic, directly verified expired and unpaid
    // session. Never release merely on a browser cancellation.
    if (event.type === "checkout.session.expired") {
      if (
        session.status !== "expired" ||
        session.payment_status !== "unpaid" ||
        session.payment_intent?.status === "succeeded"
      ) {
        throw new Error("Unexpected sandbox expiry state");
      }

      const releasedResponse = await fetch(
        `${supabaseUrl.replace(/\/$/, "")}/rest/v1/rpc/release_test_checkout`,
        {
          method: "POST",
          headers: supabaseHeaders,
          cache: "no-store",
          body: JSON.stringify({ p_session_id: sessionId }),
        },
      );

      const released = await releasedResponse.json().catch(() => null);

      if (
        !releasedResponse.ok ||
        released?.success !== true ||
        released?.test_mode !== true ||
        typeof released.released !== "boolean"
      ) {
        console.error("Sandbox stock release failed", {
          status: releasedResponse.status,
          code: released?.code,
        });
        return json({ received: false }, 500);
      }

      return json({
        received: true,
        test_mode: true,
        released: released.released,
      });
    }

    if (session.status !== "complete") {
      throw new Error("Unexpected sandbox session status");
    }

    // Delayed payment methods can complete Checkout before payment.
    // The async_payment_succeeded event can finalize a later payment.
    if (session.payment_status !== "paid") {
      if (event.type === "checkout.session.async_payment_succeeded") {
        throw new Error("Payment not yet confirmed");
      }
      return json({ received: true, awaiting_payment: true });
    }

    const intent = session.payment_intent;
    const subtotal = session.amount_subtotal;
    const total = session.amount_total;
    const shipping =
      session.total_details?.amount_shipping ??
      session.shipping_cost?.amount_total;

    if (
      !nonNegativeAmount(subtotal) ||
      !nonNegativeAmount(shipping) ||
      !nonNegativeAmount(total) ||
      total <= 0 ||
      subtotal + shipping !== total ||
      (session.total_details?.amount_tax ?? 0) !== 0 ||
      (session.total_details?.amount_discount ?? 0) !== 0 ||
      intent?.livemode !== false ||
      intent?.status !== "succeeded" ||
      intent?.currency !== "gbp" ||
      intent?.amount_received !== total ||
      typeof intent?.id !== "string" ||
      !intent.id.startsWith("pi_")
    ) {
      throw new Error("Unexpected sandbox payment amounts");
    }

    // Current Stripe API: collected_information.shipping_details.
    // Keep the older location as a compatibility fallback.
    const shippingDetails =
      session.collected_information?.shipping_details ??
      session.shipping_details;

    const address = shippingDetails?.address;
    const customer = session.customer_details;

    if (
      address?.country !== "GB" ||
      !address.line1 ||
      !address.city ||
      !address.postal_code ||
      !shippingDetails?.name ||
      !customer?.email
    ) {
      throw new Error("Missing sandbox shipping or contact details");
    }

    const contact = {
      email: optionalText(customer.email),
      name: optionalText(shippingDetails.name),
      phone: optionalText(customer.phone ?? shippingDetails.phone),
      line1: optionalText(address.line1),
      line2: optionalText(address.line2),
      city: optionalText(address.city),
      state: optionalText(address.state),
      postal_code: optionalText(address.postal_code),
      country: address.country,
    };

    // The database checks the saved quote, locks it against duplicates,
    // and writes the sandbox order and its items in one transaction.
    const dbResponse = await fetch(
      `${supabaseUrl.replace(/\/$/, "")}/rest/v1/rpc/finalize_test_checkout`,
      {
        method: "POST",
        headers: supabaseHeaders,
        cache: "no-store",
        body: JSON.stringify({
          p_session_id: sessionId,
          p_payment_intent_id: intent.id,
          p_subtotal: subtotal,
          p_shipping_cost: shipping,
          p_total: total,
          p_currency: "GBP",
          p_contact: contact,
        }),
      },
    );

    if (!dbResponse.ok) {
      const error = await dbResponse.json().catch(() => null);
      console.error("Sandbox order recording failed", {
        status: dbResponse.status,
        code: error?.code,
      });
      // Return an error so Stripe can retry the event.
      return json({ received: false }, 500);
    }

    const result = await dbResponse.json();

    if (
      result?.success !== true ||
      result.test_mode !== true ||
      typeof result.already_recorded !== "boolean"
    ) {
      throw new Error("Unexpected sandbox order result");
    }

    console.info("Sandbox checkout order recorded", {
      already_recorded: result.already_recorded,
    });

    return json({
      received: true,
      test_mode: true,
      already_recorded: result.already_recorded,
    });
  } catch {
    // Do not log raw payloads, secrets, addresses, or payment details.
    console.error("Sandbox webhook processing failed");
    return json({ received: false }, 500);
  }
}
