import { timingSafeEqual } from "node:crypto";

const SITE_URL = "https://earth-curve-sigma.vercel.app";

function json(data, status = 200) {
    return Response.json(data, {
        status,
        headers: { "Cache-Control": "no-store" }
    });
}

function validTestToken(request, expected) {
    const supplied = request.headers.get("x-checkout-test-token") || "";
    if (supplied.length !== expected.length) return false;
    const a = Buffer.from(supplied);
    const b = Buffer.from(expected);
    return a.length === b.length && timingSafeEqual(a, b);
}

function validItem(item) {
    return item &&
        typeof item.product_id === "string" &&
        /^[a-z0-9-]{1,80}$/.test(item.product_id) &&
        typeof item.colour_id === "string" &&
        /^[a-z0-9-]{1,80}$/.test(item.colour_id) &&
        Number.isInteger(item.quantity) &&
        item.quantity >= 1 &&
        item.quantity <= 99 &&
        (item.pet_name == null ||
            (typeof item.pet_name === "string" && item.pet_name.length <= 15));
}

export async function POST(request) {
    try {
        const stripeKey = process.env.STRIPE_TEST_SECRET_KEY;
        const testToken = process.env.CHECKOUT_TEST_TOKEN;
        const supabaseUrl = process.env.SUPABASE_URL;
        const supabaseKey =
            process.env.SUPABASE_SECRET_KEY ||
            process.env.SUPABASE_SERVICE_ROLE_KEY;

        // This endpoint must never accept a live Stripe key.
        if (!stripeKey?.startsWith("sk_test_") ||
            !testToken || !/^[a-f0-9]{64}$/i.test(testToken) ||
            !supabaseUrl || !supabaseKey) {
            console.error("CHECKOUT_CONFIG_DIAGNOSTIC " + JSON.stringify({
                stripe_test_key_present: Boolean(stripeKey),
                stripe_test_key_format_ok: Boolean(stripeKey?.startsWith("sk_test_")),
                checkout_test_token_present: Boolean(testToken),
                checkout_test_token_format_ok: Boolean(testToken && /^[a-f0-9]{64}$/i.test(testToken)),
                supabase_url_present: Boolean(supabaseUrl),
                supabase_key_present: Boolean(supabaseKey)
            }));

            return json({
                success: false,
                error: "Test checkout configuration unavailable"
            }, 503);
        }

        // Restrict session creation to the store owner's sandbox tests.
        if (!validTestToken(request, testToken)) {
            return json({ success: false, error: "Test access denied" }, 403);
        }

        let body;
        try {
            const text = await request.text();
            if (text.length > 16000) {
                return json({ success: false, error: "Request too large" }, 413);
            }
            body = JSON.parse(text);
        } catch {
            return json({ success: false, error: "Invalid request" }, 400);
        }

        if (!Array.isArray(body?.items) ||
            body.items.length < 1 || body.items.length > 30 ||
            !body.items.every(validItem)) {
            return json({ success: false, error: "Invalid cart" }, 400);
        }

        // Do not accept prices or delivery costs from the browser.
        const items = body.items.map(item => ({
            product_id: item.product_id,
            colour_id: item.colour_id,
            quantity: item.quantity,
            pet_name: item.pet_name ?? null
        }));

        const supabaseHeaders = {
            apikey: supabaseKey,
            "Content-Type": "application/json"
        };

        if (!supabaseKey.startsWith("sb_secret_")) {
            supabaseHeaders.Authorization = `Bearer ${supabaseKey}`;
        }

        const quoteResponse = await fetch(
            `${supabaseUrl.replace(/\/$/, "")}/rest/v1/rpc/quote_test_cart`,
            {
                method: "POST",
                headers: supabaseHeaders,
                cache: "no-store",
                body: JSON.stringify({ p_items: items })
            }
        );

        if (!quoteResponse.ok) {
            const error = await quoteResponse.json().catch(() => null);
            if (error?.code === "P0001") {
                return json({
                    success: false,
                    error: "Please check product availability and quantities"
                }, 400);
            }
            throw new Error("Quote API failed");
        }

        const quote = await quoteResponse.json();

        if (quote.success !== true || quote.currency !== "GBP" ||
            !Array.isArray(quote.items) ||
            quote.items.length !== items.length ||
            !["subtotal", "shipping_cost", "total"].every(
                field => Number.isSafeInteger(quote[field]) && quote[field] >= 0
            ) ||
            quote.total !== quote.subtotal + quote.shipping_cost ||
            quote.total <= 0 ||
            !quote.items.every(line =>
                typeof line.product_id === "string" &&
                Number.isSafeInteger(line.variant_id) && line.variant_id > 0 &&
                typeof line.sku === "string" && line.sku.length > 0 &&
                typeof line.product_name === "string" && line.product_name.length > 0 &&
                typeof line.colour_name === "string" && line.colour_name.length > 0 &&
                (line.pet_name == null ||
                    (typeof line.pet_name === "string" && line.pet_name.length <= 15)) &&
                (line.production_days == null ||
                    (Number.isInteger(line.production_days) && line.production_days >= 0)) &&
                Number.isSafeInteger(line.unit_price) && line.unit_price >= 0 &&
                Number.isInteger(line.quantity) && line.quantity >= 1 &&
                line.quantity <= 99
            ) ||
            quote.items.reduce(
                (sum, line) => sum + line.unit_price * line.quantity, 0
            ) !== quote.subtotal) {
            throw new Error("Invalid server quote");
        }

        // Create a Stripe-hosted session using the validated price.
        const params = new URLSearchParams();
        params.set("mode", "payment");
        params.set("allowed_payment_method_types[0]", "card");
        params.set("locale", "en-GB");
        params.set("adaptive_pricing[enabled]", "false");
        params.set("success_url", SITE_URL + "/?checkout=test-complete");
        params.set("cancel_url", SITE_URL + "/?checkout=test-cancelled#shop");
        params.set("shipping_address_collection[allowed_countries][0]", "GB");
        params.set("phone_number_collection[enabled]", "true");
        params.set("metadata[integration_stage]", "earth_curve_sandbox_stock");
        // Stripe supports a 30-minute to 24-hour lifetime. Use 45 minutes
        // for sandbox reservations, allowing time to finish the test.
        params.set("expires_at", String(Math.floor(Date.now() / 1000) + 45 * 60));

        quote.items.forEach((line, index) => {
            const prefix = `line_items[${index}]`;
            params.set(`${prefix}[price_data][currency]`, "gbp");
            params.set(`${prefix}[price_data][unit_amount]`, String(line.unit_price));
            params.set(`${prefix}[price_data][product_data][name]`,
                `${line.product_name} - ${line.colour_name}`);
            params.set(`${prefix}[quantity]`, String(line.quantity));
        });

        params.set("shipping_options[0][shipping_rate_data][type]", "fixed_amount");
        params.set("shipping_options[0][shipping_rate_data][fixed_amount][currency]", "gbp");
        params.set("shipping_options[0][shipping_rate_data][fixed_amount][amount]",
            String(quote.shipping_cost));
        params.set("shipping_options[0][shipping_rate_data][display_name]",
            quote.shipping_cost === 0 ? "Free UK delivery" : "Standard UK delivery");

        const stripeResponse = await fetch(
            "https://api.stripe.com/v1/checkout/sessions",
            {
                method: "POST",
                headers: {
                    Authorization: `Bearer ${stripeKey}`,
                    "Content-Type": "application/x-www-form-urlencoded"
                },
                body: params.toString()
            }
        );

        const session = await stripeResponse.json();

        if (!stripeResponse.ok) {
            console.error("Stripe test checkout failed", {
                status: stripeResponse.status,
                code: session.error?.code,
                param: session.error?.param
            });
            throw new Error("Stripe session creation failed");
        }

        if (session.livemode !== false ||
            typeof session.id !== "string" ||
            !session.id.startsWith("cs_test_") ||
            session.currency !== "gbp" ||
            session.amount_subtotal !== quote.subtotal ||
            (session.amount_total !== quote.total &&
             session.amount_total !== quote.subtotal) ||
            session.status !== "open" ||
            !Number.isSafeInteger(session.expires_at) ||
            session.expires_at * 1000 <= Date.now() ||
            typeof session.url !== "string") {
            throw new Error("Unexpected Stripe session");
        }

        const checkoutUrl = new URL(session.url);
        if (checkoutUrl.protocol !== "https:" ||
            checkoutUrl.hostname !== "checkout.stripe.com") {
            throw new Error("Unexpected Stripe checkout URL");
        }

        // Reserve ready-made sandbox units and save the verified quote
        // atomically before making the Stripe payment URL available.
        try {
            const reservationResponse = await fetch(
                `${supabaseUrl.replace(/\/$/, "")}/rest/v1/rpc/reserve_test_checkout`,
                {
                    method: "POST",
                    headers: supabaseHeaders,
                    cache: "no-store",
                    body: JSON.stringify({
                        p_session_id: session.id,
                        p_items: items,
                        p_expected_quote: quote,
                        p_expires_at: new Date(session.expires_at * 1000).toISOString()
                    })
                }
            );

            const reservation = await reservationResponse.json().catch(() => null);

            if (!reservationResponse.ok ||
                reservation?.success !== true ||
                reservation?.test_mode !== true) {
                console.error("Sandbox reservation failed", {
                    status: reservationResponse.status,
                    code: reservation?.code
                });
                throw new Error("Sandbox reservation unavailable");
            }
        } catch {
            // Never expose an unreserved checkout URL. An HTTP failure
            // might mean the reservation actually committed, so expire the
            // Stripe session and allow the expiry webhook to release it.
            try {
                const expiryResponse = await fetch(
                    "https://api.stripe.com/v1/checkout/sessions/" +
                        encodeURIComponent(session.id) + "/expire",
                    {
                        method: "POST",
                        headers: { Authorization: `Bearer ${stripeKey}` },
                        signal: AbortSignal.timeout(5000)
                    }
                );
                if (!expiryResponse.ok) {
                    console.error("Sandbox session cleanup pending", {
                        status: expiryResponse.status
                    });
                }
            } catch {
                console.error("Sandbox session cleanup pending");
            }
            // Stripe also expires the session automatically at expires_at.
            return json({
                success: false,
                error: "Checkout availability changed. Please review your cart and try again."
            }, 409);
        }

        return json({
            success: true,
            test_mode: true,
            total: quote.total,
            currency: quote.currency,
            expires_at: new Date(session.expires_at * 1000).toISOString(),
            checkout_url: session.url
        });

    } catch (error) {
        console.error("Test checkout:", error.message);
        return json({
            success: false,
            error: "Unable to create test checkout"
        }, 500);
    }
}

