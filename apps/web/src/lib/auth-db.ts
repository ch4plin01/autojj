/**
 * auth-db.ts — simple file-based user store for local development.
 * Stores users in .next/auth-users.json (gitignored, auto-created).
 */

import { promises as fs } from "fs";
import path from "path";
import crypto from "crypto";

interface StoredUser {
  id: string;
  name: string;
  email: string;
  passwordHash: string;
  createdAt: string;
}

const DB_PATH = path.join(process.cwd(), ".next", "auth-users.json");

export async function readUsers(): Promise<StoredUser[]> {
  try {
    const raw = await fs.readFile(DB_PATH, "utf-8");
    return JSON.parse(raw) as StoredUser[];
  } catch {
    return [];
  }
}

export async function writeUsers(users: StoredUser[]): Promise<void> {
  // Make sure the .next directory exists
  await fs.mkdir(path.dirname(DB_PATH), { recursive: true });
  await fs.writeFile(DB_PATH, JSON.stringify(users, null, 2), "utf-8");
}

export async function hashPassword(password: string): Promise<string> {
  // PBKDF2 – good enough for local dev; replace with bcrypt in production
  return new Promise((resolve, reject) => {
    const salt = crypto.randomBytes(16).toString("hex");
    crypto.pbkdf2(password, salt, 100_000, 64, "sha512", (err, derived) => {
      if (err) reject(err);
      else resolve(`${salt}:${derived.toString("hex")}`);
    });
  });
}

export async function verifyPassword(password: string, hash: string): Promise<boolean> {
  return new Promise((resolve, reject) => {
    const parts = hash.split(":");
    const salt = parts[0]!;
    const stored = parts[1]!;
    crypto.pbkdf2(password, salt, 100_000, 64, "sha512", (err, derived) => {
      if (err) reject(err);
      else resolve(derived.toString("hex") === stored);
    });
  });
}

export function generateTokens(userId: string): { accessToken: string; refreshToken: string } {
  // Simple signed token: base64(payload).base64(signature)
  // NOT for production — swap with proper JWT library when connecting real backend
  const secret = process.env.JWT_SECRET ?? "autojj-dev-secret-change-in-prod";
  const accessPayload = JSON.stringify({ sub: userId, exp: Date.now() + 7 * 24 * 60 * 60 * 1000 });
  const refreshPayload = JSON.stringify({ sub: userId, exp: Date.now() + 30 * 24 * 60 * 60 * 1000 });

  const sign = (payload: string) => {
    const b64 = Buffer.from(payload).toString("base64url");
    const sig = crypto.createHmac("sha256", secret).update(b64).digest("base64url");
    return `${b64}.${sig}`;
  };

  return { accessToken: sign(accessPayload), refreshToken: sign(refreshPayload) };
}

export function verifyToken(token: string): { sub: string } | null {
  try {
    const secret = process.env.JWT_SECRET ?? "autojj-dev-secret-change-in-prod";
    const parts2 = token.split(".");
    const b64 = parts2[0]!;
    const sig = parts2[1]!;
    const expected = crypto.createHmac("sha256", secret).update(b64).digest("base64url");
    if (sig !== expected) return null;
    const payload = JSON.parse(Buffer.from(b64, "base64url").toString()) as { sub: string; exp: number };
    if (payload.exp < Date.now()) return null;
    return { sub: payload.sub };
  } catch {
    return null;
  }
}
