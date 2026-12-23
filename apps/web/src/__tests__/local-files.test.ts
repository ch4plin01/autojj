import { afterEach, describe, expect, it, vi } from "vitest";
import { AxiosHeaders, type InternalAxiosRequestConfig } from "axios";
import { generateClientId, inferMediaType } from "../lib/local-files";
import { apiClient } from "../lib/api-client";

const UUID_V4_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

describe("local-files insecure-context compatibility", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("generates unique UUIDv4 IDs when crypto.randomUUID is unavailable (plain HTTP LAN)", () => {
    const origCrypto = globalThis.crypto;
    vi.stubGlobal("crypto", {
      getRandomValues: origCrypto.getRandomValues.bind(origCrypto),
    });

    const id1 = generateClientId();
    const id2 = generateClientId();
    expect(id1).toMatch(UUID_V4_RE);
    expect(id2).toMatch(UUID_V4_RE);
    expect(id1).not.toBe(id2);
  });

  it("falls back cleanly when crypto is completely unavailable", () => {
    vi.stubGlobal("crypto", undefined);
    const id = generateClientId();
    expect(id).toMatch(UUID_V4_RE);
  });

  it("infers media type from extension when MIME type is empty or generic", () => {
    expect(inferMediaType({ type: "", name: "song.wav" })).toBe("audio");
    expect(inferMediaType({ type: "application/octet-stream", name: "photo.png" })).toBe("image");
    expect(inferMediaType({ type: "", name: "clip.mp4" })).toBe("video");
  });
});

describe("apiClient multipart header handling", () => {
  it("strips Content-Type for FormData so the browser sets multipart boundary", () => {
    const handlers = (
      apiClient.interceptors.request as unknown as {
        handlers: Array<{
          fulfilled?: (cfg: InternalAxiosRequestConfig) => InternalAxiosRequestConfig;
        }>;
      }
    ).handlers;
    const reqInterceptor = handlers.find((h) => typeof h.fulfilled === "function")?.fulfilled;
    expect(reqInterceptor).toBeDefined();

    const form = new FormData();
    form.append("file", new Blob(["abc"], { type: "video/mp4" }), "test.mp4");
    const headers = new AxiosHeaders({ "Content-Type": "application/json" });
    const cfg = { headers, data: form } as InternalAxiosRequestConfig;

    const updated = reqInterceptor!(cfg);
    expect(updated.headers.get("Content-Type")).toBeUndefined();
  });
});
