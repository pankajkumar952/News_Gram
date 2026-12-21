import { NextRequest, NextResponse } from "next/server";
import {
  clearSessionCookie,
  endSession,
  findUserByEmail,
  getAuthenticatedSession,
  hashPassword,
  hasSameOrigin,
  normalizeEmail,
  registerAccount,
  setSessionCookie,
  startSession,
  verifyPassword,
} from "@/lib/auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type RouteContext = { params: Promise<{ action: string }> };
const AUTH_WINDOW_MS = 15 * 60 * 1_000;
const AUTH_ATTEMPT_LIMIT = 8;
const authAttempts = new Map<string, { count: number; expiresAt: number }>();

export async function GET(request: NextRequest, context: RouteContext) {
  const { action } = await context.params;
  if (action !== "me") return NextResponse.json({ error: "Not found." }, { status: 404 });

  const session = getAuthenticatedSession(request);
  if (!session) {
    return NextResponse.json(
      { authenticated: false, user: null, settings: null },
      { headers: { "Cache-Control": "no-store, max-age=0" } },
    );
  }

  return NextResponse.json({ authenticated: true, ...session }, {
    headers: { "Cache-Control": "no-store, max-age=0" },
  });
}

export async function POST(request: NextRequest, context: RouteContext) {
  const { action } = await context.params;
  if (!["login", "register", "logout"].includes(action)) {
    return NextResponse.json({ error: "Not found." }, { status: 404 });
  }
  if (!hasSameOrigin(request)) {
    return NextResponse.json({ error: "Cross-origin requests are not allowed." }, { status: 403 });
  }

  if (action === "logout") {
    endSession(request.cookies.get("india_live_session")?.value);
    const response = NextResponse.json({ ok: true });
    clearSessionCookie(response);
    return response;
  }

  let payload: unknown;
  try {
    payload = await request.json();
  } catch {
    return NextResponse.json({ error: "Provide a valid JSON request." }, { status: 400 });
  }

  const body = asRecord(payload);
  const email = typeof body.email === "string" ? normalizeEmail(body.email) : "";
  const password = typeof body.password === "string" ? body.password : "";
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254) {
    return NextResponse.json({ error: "Enter a valid email address." }, { status: 400 });
  }
  if (password.length < 10 || password.length > 128) {
    return NextResponse.json({ error: "Use a password between 10 and 128 characters." }, { status: 400 });
  }
  const attemptKey = `${action}:${email}`;
  const now = Date.now();
  for (const [key, attempt] of authAttempts) {
    if (attempt.expiresAt <= now) authAttempts.delete(key);
  }
  const attempt = authAttempts.get(attemptKey);
  if (attempt && attempt.count >= AUTH_ATTEMPT_LIMIT) {
    return NextResponse.json(
      { error: "Too many account attempts. Wait 15 minutes and try again." },
      { status: 429, headers: { "Retry-After": String(Math.ceil((attempt.expiresAt - now) / 1_000)) } },
    );
  }
  authAttempts.set(attemptKey, {
    count: (attempt?.count ?? 0) + 1,
    expiresAt: attempt?.expiresAt ?? now + AUTH_WINDOW_MS,
  });
  if (authAttempts.size > 5_000) {
    const oldestKey = authAttempts.keys().next().value;
    if (oldestKey) authAttempts.delete(oldestKey);
  }

  try {
    let user;
    if (action === "register") {
      const displayName = typeof body.displayName === "string" ? body.displayName.trim() : "";
      if (displayName.length < 2 || displayName.length > 60) {
        return NextResponse.json({ error: "Enter a name between 2 and 60 characters." }, { status: 400 });
      }
      if (findUserByEmail(email)) {
        return NextResponse.json({ error: "An account with that email already exists." }, { status: 409 });
      }
      user = registerAccount(email, displayName, await hashPassword(password));
    } else {
      const existing = findUserByEmail(email);
      if (!existing || !(await verifyPassword(password, existing.password_hash))) {
        return NextResponse.json({ error: "Email or password is incorrect." }, { status: 401 });
      }
      user = { id: existing.id, email: existing.email, displayName: existing.display_name };
    }

    const token = startSession(user.id);
    const response = NextResponse.json({ user }, { headers: { "Cache-Control": "no-store, max-age=0" } });
    setSessionCookie(response, token);
    return response;
  } catch (error) {
    if (isUniqueConstraintError(error)) {
      return NextResponse.json({ error: "An account with that email already exists." }, { status: 409 });
    }
    console.error(`Account ${action} failed:`, error instanceof Error ? error.message : "Unknown account error.");
    return NextResponse.json({ error: "We couldn't complete your request. Please try again." }, { status: 500 });
  }
}

function isUniqueConstraintError(error: unknown) {
  return typeof error === "object" && error !== null && "errcode" in error
    && error.errcode === 2_067;
}

function asRecord(value: unknown): Record<string, unknown> {
  return typeof value === "object" && value !== null
    ? value as Record<string, unknown>
    : {};
}
