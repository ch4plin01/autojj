import { afterEach, describe, expect, it } from "vitest";
import { isLegacyLocalDevApiEnabled, legacyLocalDevDisabledResponse } from "../lib/api-middleware";

const originalNodeEnv = process.env.NODE_ENV;
const originalRustApiUrl = process.env.RUST_API_URL;
const originalPublicApiUrl = process.env.NEXT_PUBLIC_API_URL;

function restoreEnv() {
  const env = process.env as Record<string, string | undefined>;
  if (originalNodeEnv === undefined) delete env.NODE_ENV;
  else env.NODE_ENV = originalNodeEnv;
  if (originalRustApiUrl === undefined) delete env.RUST_API_URL;
  else env.RUST_API_URL = originalRustApiUrl;
  if (originalPublicApiUrl === undefined) delete env.NEXT_PUBLIC_API_URL;
  else env.NEXT_PUBLIC_API_URL = originalPublicApiUrl;
}

describe("legacy local-dev API isolation", () => {
  afterEach(() => {
    restoreEnv();
  });

  it("enables legacy API only in non-production when no Rust API URL is configured", () => {
    const env = process.env as Record<string, string | undefined>;
    env.NODE_ENV = "test";
    delete env.RUST_API_URL;
    delete env.NEXT_PUBLIC_API_URL;
    expect(isLegacyLocalDevApiEnabled()).toBe(true);
    expect(legacyLocalDevDisabledResponse()).toBeNull();
  });

  it("disables legacy API when NODE_ENV is production", () => {
    const env = process.env as Record<string, string | undefined>;
    env.NODE_ENV = "production";
    delete env.RUST_API_URL;
    delete env.NEXT_PUBLIC_API_URL;
    expect(isLegacyLocalDevApiEnabled()).toBe(false);
    expect(legacyLocalDevDisabledResponse()?.status).toBe(503);
  });

  it("disables legacy API when RUST_API_URL is set", () => {
    const env = process.env as Record<string, string | undefined>;
    env.NODE_ENV = "development";
    env.RUST_API_URL = "http://rust-api:5000";
    delete env.NEXT_PUBLIC_API_URL;
    expect(isLegacyLocalDevApiEnabled()).toBe(false);
    expect(legacyLocalDevDisabledResponse()?.status).toBe(503);
  });

  it("disables legacy API when NEXT_PUBLIC_API_URL is set", () => {
    const env = process.env as Record<string, string | undefined>;
    env.NODE_ENV = "development";
    delete env.RUST_API_URL;
    env.NEXT_PUBLIC_API_URL = "http://192.168.18.3:5001";
    expect(isLegacyLocalDevApiEnabled()).toBe(false);
    expect(legacyLocalDevDisabledResponse()?.status).toBe(503);
  });
});
