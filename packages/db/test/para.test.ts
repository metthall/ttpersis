import { describe, expect, it } from "vitest";
import { tlMetni } from "../src/index.js";

describe("tlMetni", () => {
  it("kuruşu binlik noktalı, virgüllü Türkçe metne çevirir", () => {
    expect(tlMetni(923858677)).toBe("9.238.586,77");
    expect(tlMetni(27039773)).toBe("270.397,73");
    expect(tlMetni(100)).toBe("1,00");
    expect(tlMetni(5)).toBe("0,05");
    expect(tlMetni(0)).toBe("0,00");
    expect(tlMetni(-123456)).toBe("-1.234,56");
  });
});
