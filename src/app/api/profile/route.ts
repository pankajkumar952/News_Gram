import { NextRequest, NextResponse } from "next/server";
import { getAuthenticatedSession, hasSameOrigin } from "@/lib/auth";
import { updateReaderSettings } from "@/lib/database";
import { categories, regions, type FeedType } from "@/lib/news";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const session = getAuthenticatedSession(request);
  if (!session) return NextResponse.json({ error: "Sign in to access your saved settings." }, { status: 401 });
  return NextResponse.json(session.settings, { headers: { "Cache-Control": "no-store, max-age=0" } });
}

export async function PATCH(request: NextRequest) {
  if (!hasSameOrigin(request)) {
    return NextResponse.json({ error: "Cross-origin requests are not allowed." }, { status: 403 });
  }
  const session = getAuthenticatedSession(request);
  if (!session) return NextResponse.json({ error: "Sign in to save your settings." }, { status: 401 });

  let payload: unknown;
  try {
    payload = await request.json();
  } catch {
    return NextResponse.json({ error: "Provide a valid JSON request." }, { status: 400 });
  }
  if (typeof payload !== "object" || payload === null || Array.isArray(payload)) {
    return NextResponse.json({ error: "Provide profile settings as a JSON object." }, { status: 400 });
  }

  const body = payload as Record<string, unknown>;
  const patch: Record<string, unknown> = {};
  if ("bookmarks" in body) {
    if (!Array.isArray(body.bookmarks) || body.bookmarks.length > 500 || !body.bookmarks.every((id) => typeof id === "string" && id.length <= 180)) {
      return NextResponse.json({ error: "Saved story IDs are invalid." }, { status: 400 });
    }
    patch.bookmarks = body.bookmarks;
  }
  if ("liveAlerts" in body) {
    if (typeof body.liveAlerts !== "boolean") return NextResponse.json({ error: "Live alerts must be enabled or disabled." }, { status: 400 });
    patch.liveAlerts = body.liveAlerts;
  }
  if ("interests" in body) {
    if (!Array.isArray(body.interests) || body.interests.length > categories.length - 1
      || !body.interests.every((item) => typeof item === "string" && categories.slice(1).includes(item))) {
      return NextResponse.json({ error: "Select valid story interests." }, { status: 400 });
    }
    patch.interests = body.interests;
  }
  if ("defaultFeed" in body) {
    if (body.defaultFeed !== "national" && body.defaultFeed !== "international") {
      return NextResponse.json({ error: "The default feed must be India or World." }, { status: 400 });
    }
    patch.defaultFeed = body.defaultFeed satisfies FeedType;
  }
  if ("preferredRegion" in body) {
    if (typeof body.preferredRegion !== "string" || (body.preferredRegion !== "All India" && !regions.includes(body.preferredRegion))) {
      return NextResponse.json({ error: "Select a valid state or union territory." }, { status: 400 });
    }
    patch.preferredRegion = body.preferredRegion;
  }

  try {
    const settings = updateReaderSettings(session.user.id, patch);
    return NextResponse.json(settings, { headers: { "Cache-Control": "no-store, max-age=0" } });
  } catch (error) {
    console.error("Could not save reader profile:", error instanceof Error ? error.message : "Unknown profile error.");
    return NextResponse.json({ error: "We couldn't save your settings. Please try again." }, { status: 500 });
  }
}
