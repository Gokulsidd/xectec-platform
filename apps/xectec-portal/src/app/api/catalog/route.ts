import { NextRequest, NextResponse } from "next/server";
import { getPlanCatalog } from "@/lib/catalog-loader";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const currency = request.nextUrl.searchParams.get("currency");
  const { catalog, source } = await getPlanCatalog(currency);
  return NextResponse.json(catalog, {
    headers: {
      "Cache-Control": "no-store, no-cache, must-revalidate",
      "X-Catalog-Source": source,
    },
  });
}
