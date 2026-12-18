import { NextResponse } from "next/server";
import { mutateLocalOrSupabase } from "@/lib/db";
import { sanitizeText, sanitizeUrl } from "@/lib/sanitize";

export async function GET(
  _req: Request,
  context: { params: Promise<{ slug: string }> }
) {
  const { slug } = await context.params;
  const cleanSlug = sanitizeText(slug, 60).toLowerCase();

  const target = await mutateLocalOrSupabase(
    async (sb) => {
      const { data } = await sb
        .from("quick_links")
        .select("*")
        .eq("slug", cleanSlug)
        .maybeSingle();
      if (!data) return null;
      await sb
        .from("quick_links")
        .update({ clicks: (data.clicks ?? 0) + 1 })
        .eq("id", data.id);
      return sanitizeUrl(data.target_url);
    },
    (db) => {
      const found = db.quick_links.find((l) => l.slug === cleanSlug);
      if (!found) return null;
      found.clicks += 1;
      return sanitizeUrl(found.target_url);
    }
  );

  if (!target) {
    return NextResponse.redirect("https://tkwebsolutions.in");
  }
  return NextResponse.redirect(target);
}
