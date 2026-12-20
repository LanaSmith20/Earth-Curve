export async function GET() {
  try {
    const url = process.env.SUPABASE_URL;

    const key =
      process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY;

    if (!url || !key) {
      throw new Error("Missing Supabase configuration");
    }

    const headers = {
      apikey: key,
    };

    if (!key.startsWith("sb_secret_")) {
      headers.Authorization = `Bearer ${key}`;
    }

    const response = await fetch(
      `${url.replace(/\/$/, "")}/rest/v1/store_settings?select=shipping_cost,free_shipping_threshold,currency&id=eq.default`,
      { headers, cache: "no-store" },
    );

    if (!response.ok) {
      throw new Error("Unable to load settings");
    }

    const data = await response.json();

    if (!data.length) {
      throw new Error("Store settings not found");
    }

    return Response.json(
      {
        success: true,
        settings: data[0],
      },
      {
        headers: {
          "Cache-Control": "no-store",
        },
      },
    );
  } catch (error) {
    console.error(error);

    return Response.json(
      {
        success: false,
        error: "Unable to load store settings",
      },
      { status: 500 },
    );
  }
}
