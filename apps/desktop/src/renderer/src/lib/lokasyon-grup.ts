/**
 * Lokasyon grupları (Parametreler > Tipler ve Gruplamalı Lokasyonlar) için ortak saf arayüz yardımcıları.
 */
import type { LokasyonGrupDetay } from "../../../shared/api";

/** Alt grupları (`ust_id`) döngüye girmeden (BFS) toplayıp hedef grup id kümesini döndürür. */
export function altGrupKumesi(
  gruplar: ReadonlyArray<Pick<LokasyonGrupDetay, "id" | "ust_id">>,
  kokId: number,
): Set<number> {
  const cocuklar = new Map<number, number[]>();
  for (const g of gruplar) {
    if (g.ust_id == null) continue;
    const liste = cocuklar.get(g.ust_id) ?? [];
    liste.push(g.id);
    cocuklar.set(g.ust_id, liste);
  }
  const sonuc = new Set<number>([kokId]);
  const kuyruk = [kokId];
  while (kuyruk.length) {
    const id = kuyruk.shift()!;
    for (const c of cocuklar.get(id) ?? []) {
      if (!sonuc.has(c)) {
        sonuc.add(c);
        kuyruk.push(c);
      }
    }
  }
  return sonuc;
}

/**
 * Seçili grup id'lerinden (ve alt gruplarından) kapsanan lokasyon id kümesini döndürür.
 * Seçim boşsa `null` (süzgeç yok).
 */
export function seciliGrupLokasyonIdleri(
  gruplar: ReadonlyArray<LokasyonGrupDetay>,
  seciliGrupIdler: ReadonlyArray<string | number>,
): Set<number> | null {
  if (!seciliGrupIdler.length) return null;
  const grupMap = new Map(gruplar.map((g) => [g.id, g]));
  const grupIdleri = new Set<number>();
  for (const ham of seciliGrupIdler) {
    const id = Number(ham);
    if (!Number.isFinite(id) || !grupMap.has(id)) continue;
    for (const altId of altGrupKumesi(gruplar, id)) grupIdleri.add(altId);
  }
  const lokasyonlar = new Set<number>();
  for (const gid of grupIdleri) {
    const g = grupMap.get(gid);
    if (!g) continue;
    for (const lid of g.uyeIds) lokasyonlar.add(lid);
  }
  return lokasyonlar;
}

/** Yalnız aktif gruplardan her `lokasyonId` için bağlı grup adlarının birleşik metni. */
export function lokasyonGrupEtiketHaritasi(gruplar: ReadonlyArray<LokasyonGrupDetay>): Map<number, string> {
  const harita = new Map<number, Set<string>>();
  for (const g of gruplar) {
    if (g.aktif !== 1) continue;
    const etiket = `${g.kod} ${g.ad}`;
    for (const lid of g.uyeIds) {
      let set = harita.get(lid);
      if (!set) {
        set = new Set<string>();
        harita.set(lid, set);
      }
      set.add(etiket);
    }
  }
  const sonuc = new Map<number, string>();
  for (const [lid, set] of harita) {
    sonuc.set(lid, [...set].sort((a, b) => a.localeCompare(b, "tr")).join(", "));
  }
  return sonuc;
}

/** Yalnız aktif gruplar için `Secim` / `CokluSecim` seçenek listesi. */
export function lokasyonGrupSecenekleri(
  gruplar: ReadonlyArray<LokasyonGrupDetay>,
): Array<{ deger: string; etiket: string }> {
  return gruplar
    .filter((g) => g.aktif === 1)
    .map((g) => ({ deger: String(g.id), etiket: `${g.tipAd}: ${g.kod} ${g.ad}` }));
}
