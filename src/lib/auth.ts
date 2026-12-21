import { createHash, randomBytes, randomUUID, scrypt as nodeScrypt, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";
import type { NextRequest, NextResponse } from "next/server";
import { createSession, createUser, deleteSession, findSession, findUserByEmail } from "@/lib/database";

export { findUserByEmail };

const scrypt = promisify(nodeScrypt);
export const SESSION_COOKIE = "india_live_session";
export const SESSION_DURATION_MS = 30 * 24 * 60 * 60 * 1000;
const PASSWORD_HASH_BYTES = 64;

export type AuthenticatedSession = NonNullable<ReturnType<typeof findSession>>;

export async function hashPassword(password: string) {
  const salt = randomBytes(16);
  const derived = await scrypt(password.normalize("NFKC"), salt, PASSWORD_HASH_BYTES) as Buffer;
  return `scrypt$${salt.toString("hex")}$${derived.toString("hex")}`;
}

export async function verifyPassword(password: string, encoded: string) {
  const [algorithm, saltHex, hashHex] = encoded.split("$");
  if (algorithm !== "scrypt" || !saltHex || !hashHex || !/^[0-9a-f]{32}$/i.test(saltHex) || !/^[0-9a-f]{128}$/i.test(hashHex)) {
    return false;
  }
  const expected = Buffer.from(hashHex, "hex");
  const actual = await scrypt(password.normalize("NFKC"), Buffer.from(saltHex, "hex"), PASSWORD_HASH_BYTES) as Buffer;
  return timingSafeEqual(expected, actual);
}

export function normalizeEmail(value: string) {
  return value.trim().normalize("NFKC").toLowerCase();
}

export function registerAccount(email: string, displayName: string, passwordHash: string) {
  createUser(randomUUID(), email, displayName.trim(), passwordHash);
  const user = findUserByEmail(email);
  if (!user) throw new Error("The new account could not be loaded.");
  return { id: user.id, email: user.email, displayName: user.display_name };
}

export function startSession(userId: string) {
  const token = randomBytes(32).toString("base64url");
  createSession(userId, hashSessionToken(token), Date.now() + SESSION_DURATION_MS);
  return token;
}

export function endSession(token: string | undefined) {
  if (token) deleteSession(hashSessionToken(token));
}

export function getAuthenticatedSession(request: NextRequest) {
  const token = request.cookies.get(SESSION_COOKIE)?.value;
  if (!token || token.length > 100) return undefined;
  return findSession(hashSessionToken(token));
}

export function setSessionCookie(response: NextResponse, token: string) {
  response.cookies.set(SESSION_COOKIE, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "strict",
    path: "/",
    maxAge: SESSION_DURATION_MS / 1000,
  });
}

export function clearSessionCookie(response: NextResponse) {
  response.cookies.set(SESSION_COOKIE, "", {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "strict",
    path: "/",
    maxAge: 0,
  });
}

export function hasSameOrigin(request: NextRequest) {
  const origin = request.headers.get("origin");
  if (!origin) return request.headers.get("sec-fetch-site") === "same-origin";

  const host = (
    request.headers.get("x-forwarded-host") ?? request.headers.get("host")
  )?.split(",")[0].trim();
  if (!host) return false;

  try {
    return new URL(origin).host === host;
  } catch {
    return false;
  }
}

function hashSessionToken(token: string) {
  return createHash("sha256").update(token).digest("hex");
}
