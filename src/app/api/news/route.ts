import { NextResponse } from "next/server";
import { getNewsSnapshot } from "@/lib/news-service";
import { matchesCategory, matchesRegion } from "@/lib/news";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const MAX_PAGE_SIZE = 50;

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const feed = searchParams.get("feed");
  const category = searchParams.get("category");
  const region = searchParams.get("region")?.trim() || undefined;
  const limitParam = searchParams.get("limit");
  const cursor = searchParams.get("cursor");
  if (feed && feed !== "national" && feed !== "international") {
    return NextResponse.json({ error: "Choose a supported news feed." }, { status: 400 });
  }
  if (region && region.length > 120) {
    return NextResponse.json({ error: "The selected region is too long." }, { status: 400 });
  }
  const limit = limitParam === null ? undefined : Number(limitParam);
  if (limit !== undefined && (!Number.isSafeInteger(limit) || limit < 1 || limit > MAX_PAGE_SIZE)) {
    return NextResponse.json({ error: `Choose a page size between 1 and ${MAX_PAGE_SIZE}.` }, { status: 400 });
  }
  if (cursor && cursor.length > 4096) {
    return NextResponse.json({ error: "The pagination cursor is too long." }, { status: 400 });
  }
  let snapshot;
  try {
    snapshot = await getNewsSnapshot({
      ...(feed === "national" || feed === "international" ? { feed } : {}),
      region,
    });
  } catch (error) {
    const message = error instanceof Error
      ? error.message
      : "Configured news providers are unavailable.";
    return NextResponse.json(
      { error: message },
      { status: 503, headers: { "Cache-Control": "no-store, max-age=0" } },
    );
  }

  const filtered = snapshot.stories.filter((story) =>
    (!feed || story.feed === feed)
    && (!category || matchesCategory(story, category))
    && (!region || matchesRegion(story, region)),
  );
  const startIndex = cursor
    ? Math.max(0, filtered.findIndex((story) => story.id === cursor) + 1)
    : 0;
  const stories = limit === undefined
    ? filtered
    : filtered.slice(startIndex, startIndex + limit);
  const nextCursor = limit !== undefined && startIndex + stories.length < filtered.length
    ? stories[stories.length - 1]?.id || null
    : null;

  return NextResponse.json(
    { stories, total: filtered.length, nextCursor, mode: snapshot.mode, updatedAt: new Date().toISOString() },
    { headers: { "Cache-Control": "no-store, max-age=0" } },
  );
}
