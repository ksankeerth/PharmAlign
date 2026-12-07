import { describe, expect, it } from "vitest";
import { isLocalHost } from "../lib/deployment";

describe("isLocalHost", () => {
  it("is true for the developer's machine and private networks", () => {
    for (const host of ["localhost", "app.localhost", "127.0.0.1", "[::1]", "10.1.2.3", "192.168.0.7", "172.16.4.4", "172.31.0.1"]) {
      expect(isLocalHost(host), host).toBe(true);
    }
  });
  it("is false for a cloud address", () => {
    for (const host of ["pharmalign-web-abc123-uc.a.run.app", "demo.example.org", "34.120.1.2", "172.32.0.1", "172.15.0.1", "localhost.example.com"]) {
      expect(isLocalHost(host), host).toBe(false);
    }
  });
});
