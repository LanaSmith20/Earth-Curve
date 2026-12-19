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
      `${url.replace(/\/$/, "")}/rest/v1/product_variants?select=id,product_id,colour_id,stock,made_to_order,production_days,products!inner(active),colours!inner(active)&active=eq.true&products.active=eq.true&colours.active=eq.true`,
      { headers },
    );

    if (!response.ok) {
      throw new Error("Unable to load variants");
    }

    const data = await response.json();

    const variants = data.map((variant) => {
      const madeToOrder = variant.made_to_order && variant.production_days > 0;

      return {
        id: variant.id,
        product_id: variant.product_id,
        colour_id: variant.colour_id,
        made_to_order: madeToOrder,
        production_days: variant.production_days,
        availability:
          variant.stock > 0
            ? "In Stock"
            : madeToOrder
              ? "Made to Order"
              : "Out of Stock",
      };
    });

    return Response.json({
      success: true,
      total: variants.length,
      variants,
    });
  } catch (error) {
    console.error(error);

    return Response.json(
      {
        success: false,
        error: "Unable to load availability",
      },
      { status: 500 },
    );
  }
}
