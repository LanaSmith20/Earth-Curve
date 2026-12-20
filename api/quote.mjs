export async function POST(request) {
  try {
    const url = process.env.SUPABASE_URL;

    const key =
      process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY;

    if (!url || !key) {
      throw new Error("Missing Supabase configuration");
    }

    let body;

    try {
      body = await request.json();
    } catch {
      return Response.json(
        { success: false, error: "Invalid request" },
        { status: 400 },
      );
    }

    if (
      !Array.isArray(body?.items) ||
      body.items.length < 1 ||
      body.items.length > 30 ||
      !body.items.every(
        (item) =>
          item &&
          typeof item.product_id === "string" &&
          /^[a-z0-9-]{1,80}$/.test(item.product_id) &&
          typeof item.colour_id === "string" &&
          /^[a-z0-9-]{1,80}$/.test(item.colour_id) &&
          Number.isInteger(item.quantity) &&
          item.quantity >= 1 &&
          item.quantity <= 99 &&
          (item.pet_name == null ||
            (typeof item.pet_name === "string" && item.pet_name.length <= 15)),
      )
    ) {
      return Response.json(
        { success: false, error: "Invalid cart" },
        { status: 400 },
      );
    }

    const items = body.items.map((item) => ({
      product_id: item.product_id,
      colour_id: item.colour_id,
      quantity: item.quantity,
      pet_name: item.pet_name ?? null,
    }));

    const headers = {
      apikey: key,
      "Content-Type": "application/json",
    };

    if (!key.startsWith("sb_secret_")) {
      headers.Authorization = `Bearer ${key}`;
    }

    const response = await fetch(
      `${url.replace(/\/$/, "")}/rest/v1/rpc/quote_cart`,
      {
        method: "POST",
        headers,
        cache: "no-store",
        body: JSON.stringify({
          p_items: items,
        }),
      },
    );

    if (!response.ok) {
      const error = await response.json().catch(() => null);

      if (error?.code === "P0001") {
        return Response.json(
          {
            success: false,
            error: "Please check product availability and quantities.",
          },
          { status: 400 },
        );
      }

      throw new Error("Unable to quote cart");
    }

    const result = await response.json();

    return Response.json(result, {
      headers: {
        "Cache-Control": "no-store",
      },
    });
  } catch (error) {
    console.error(error);

    return Response.json(
      {
        success: false,
        error: "Unable to calculate checkout",
      },
      { status: 500 },
    );
  }
}
