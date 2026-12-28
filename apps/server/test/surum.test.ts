import { describe, expect, it } from "vitest";
import { surumYeterli } from "../src/sunucu.js";

describe("asgari istemci sürümü", () => {
  it("sürüm karşılaştırması", () => {
    expect(surumYeterli("0.2.0", "0.1.0")).toBe(true);
    expect(surumYeterli("0.1.0", "0.1.0")).toBe(true);
    expect(surumYeterli("0.0.9", "0.1.0")).toBe(false);
    expect(surumYeterli("1.0.0", "0.9.9")).toBe(true);
    expect(surumYeterli("0.10.0", "0.9.0")).toBe(true);
  });
  it("eksik veya bozuk sürüm yetersizdir", () => {
    expect(surumYeterli("", "0.1.0")).toBe(false);
    expect(surumYeterli("abc", "0.1.0")).toBe(false);
    expect(surumYeterli("1.0", "0.1.0")).toBe(false);
  });
});
