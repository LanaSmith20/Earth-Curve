export async function GET(request) {
  try {
    const supabaseUrl = process.env.SUPABASE_URL;

    const supabaseKey =
      process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY;

    if (!supabaseUrl || !supabaseKey) {
      return Response.json(
        {
          success: false,
          error: "Supabase configuration missing",
        },
        { status: 500 },
      );
    }

    const headers = {
      apikey: supabaseKey,
      "Content-Type": "application/json",
    };

    if (!supabaseKey.startsWith("sb_secret_")) {
      headers.Authorization = `Bearer ${supabaseKey}`;
    }

    const response = await fetch(
      `${supabaseUrl.replace(/\/$/, "")}/rest/v1/products?select=id,name,category,price,colour,image,description&active=eq.true&order=name.asc`,
      { headers },
    );

    if (!response.ok) {
      console.error(await response.text());
      throw new Error("Failed to load products");
    }

    const products = await response.json();

    return Response.json({
      success: true,
      total: products.length,
      products: products,
    });
  } catch (error) {
    console.error(error);

    return Response.json(
      {
        success: false,
        error: "Unable to load products",
      },
      { status: 500 },
    );
  }
}
