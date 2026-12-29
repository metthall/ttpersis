/** Eski otomasyon kuralını (0060; tetik → koşul → eylem) yeni akışa çevirir. Eski kural yalnız öneri üretirdi: eylemler "önce bana sor" ve "beklemeden devam et" olur. */
import { TETIKLER, type Akis, type DugumVerisi } from "../otomasyon-hesap.js";
import type { AkisCizimi, AkisDugum, AkisDugumVerisi, KosulSatiri } from "./tipler.js";

export function eskiKuraliCevir(akis: Akis): AkisCizimi {
  const tetik = akis.nodes.find((n) => n.data.tur === "tetik")?.data.tetik;
  const tipi = (ad: string) => (tetik ? TETIKLER[tetik].degiskenler.find((v) => v.ad === ad)?.tip : undefined);
  const cevir = (d: DugumVerisi): AkisDugumVerisi => {
    if (d.tur === "tetik") return { tur: "olay", ayar: { olay: d.tetik } };
    if (d.tur === "kosul") {
      const k = d.kosul, l: KosulSatiri[] = k ? [{ alan: k.degisken, op: k.op, deger: k.deger }] : [];
      // Eski kuralda boş sayı alanı "≠" koşulunu da tutmazdı.
      if (k && k.op === "≠" && tipi(k.degisken) === "sayi") l.push({ alan: k.degisken, op: "dolu", deger: "" });
      // Eski motorda boş metin ve boş tarih her değerden küçüktü.
      const bosKucuk = !!k && (k.op === "<" || k.op === "≤") && tipi(k.degisken) !== "sayi";
      if (bosKucuk) l.push({ alan: k.degisken, op: "boş", deger: "" });
      return { tur: "kosul", ayar: { kosullar: { bagla: bosKucuk ? "veya" : "ve", satirlar: l } } };
    }
    const e = d.eylem!, ortak = { metin: e.metin ?? "", aciklama: e.aciklama ?? "" }, bekleme = { bekleme: true };
    switch (e.tur) {
      case "uyari": return { tur: "uyari", ayar: ortak };
      case "gorev": return { tur: "gorev", ayar: { ...ortak, gun: e.gun ?? 0, alanId: e.alanId ?? null, onay: true, ...bekleme } };
      case "finans": return { tur: "odeme", ayar: { ...ortak, tutar: e.tutarDegiskeni ?? "", gun: e.gun ?? 0, ...bekleme } };
      case "belge": return { tur: "belge", ayar: { sablonId: e.sablonId ?? null, onay: true, ...bekleme } };
      case "eposta": return { tur: "eposta", ayar: { kime: "personel", ...ortak, yol: "taslak", ...bekleme } };
    }
  };
  return {
    nodes: akis.nodes.map((n): AkisDugum => ({ id: n.id, ...(n.position ? { position: n.position } : {}), data: cevir(n.data) })),
    edges: akis.edges.map((e) => ({ id: e.id, source: e.source, target: e.target, sourceHandle: e.sourceHandle || "cikis" })),
  };
}
