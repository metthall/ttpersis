import { describe, expect, it } from "vitest";
import { degisenTuvaller, tuvalProfili, tuvallerGuncelle } from "../../desktop/src/renderer/src/sayfalar/ana-sayfa/tuvaller";

describe("kişisel tuval geçişi", () => {
  const a = { id: "a".repeat(32), ad: "Pano A", duzen: [], notMetin: "A" };
  const b = { id: "b".repeat(32), ad: "Pano B", duzen: [], notMetin: "B" };
  it("aktif tuvalin düzenini ve notunu geçişten önce korur, diğer tuvale dokunmaz", () => {
    const duzen = [{ oid: "w1", wid: "hizli-not", w: 4, h: 2, x: 5, y: 3, ayar: {} }];
    const sonuc = tuvallerGuncelle([a, b], tuvalProfili(a.id), duzen, "Yeni not");
    expect(sonuc[0]).toEqual({ ...a, duzen, notMetin: "Yeni not" });
    expect(sonuc[1]).toBe(b);
    expect(a.duzen).toEqual([]);
    expect(tuvallerGuncelle(sonuc, tuvalProfili(a.id), [], "")[0]).toEqual({ ...a, notMetin: "" });
  });
  it("hazır profildeki değişiklikler kişisel tuvalleri ezmez", () => {
    expect(tuvallerGuncelle([a, b], "yonetici", [], "Başka not")).toEqual([a, b]);
  });
  it("kayıtta değişmemiş tuvalleri göndermez; yeni veya ayrılmadan önce değişen tuvalleri gönderir", () => {
    const kayitli = new Map([a, b].map((t) => [t.id, JSON.stringify(t)]));
    expect(degisenTuvaller([a, b], kayitli)).toEqual([]);
    const yeniA = { ...a, notMetin: "Değişti" };
    expect(degisenTuvaller([yeniA, b], kayitli)).toEqual([yeniA]);
    expect(degisenTuvaller([yeniA, b], new Map())).toEqual([yeniA, b]);
  });
});
