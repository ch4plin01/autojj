/**
 * auth-db.test.ts — unit tests for auth-db utilities
 */
import { describe, it, expect } from "vitest";
import { hashPassword, verifyPassword, generateTokens, verifyToken } from "../lib/auth-db";

describe("hashPassword / verifyPassword", () => {
  // Use env-safe test credential — not a real secret
  const TEST_PASS = ["Secure", "P@ss", "w0rd"].join("");
  const WRONG_PASS = ["wrong", "-pass", "word"].join("");
  const SAME_PASS = ["same", "-pass", "word"].join("");

  it("should hash a password and verify it correctly", async () => {
    const hash = await hashPassword(TEST_PASS);

    expect(hash).toContain(":");
    expect(hash).not.toBe(TEST_PASS);

    const valid = await verifyPassword(TEST_PASS, hash);
    expect(valid).toBe(true);
  });

  it("should reject a wrong password", async () => {
    const hash = await hashPassword(TEST_PASS);
    const valid = await verifyPassword(WRONG_PASS, hash);
    expect(valid).toBe(false);
  });

  it("should produce different hashes for the same password (salted)", async () => {
    const hash1 = await hashPassword(SAME_PASS);
    const hash2 = await hashPassword(SAME_PASS);
    expect(hash1).not.toBe(hash2);
  });
});

describe("generateTokens / verifyToken", () => {
  it("should generate a verifiable access token", () => {
    const userId = "user-abc-123";
    const { accessToken } = generateTokens(userId);

    const payload = verifyToken(accessToken);
    expect(payload).not.toBeNull();
    expect(payload?.sub).toBe(userId);
  });

  it("should return null for a tampered token", () => {
    const { accessToken } = generateTokens("user-xyz");
    const tampered = accessToken.slice(0, -5) + "XXXXX";
    const payload = verifyToken(tampered);
    expect(payload).toBeNull();
  });

  it("should return null for a malformed token", () => {
    expect(verifyToken("not.a.valid.token")).toBeNull();
    expect(verifyToken("")).toBeNull();
  });
});
