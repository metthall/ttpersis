/**
 * Bir kullanıcı iletisinin işlenmesi: model → istediği araçlar → model … → yanıt.
 * Geçmişe yalnız SONUNA eklenir. Her tamamlanan adım `kaydet` ile bildirilir; bağlantı koparsa saklanan geçmiş yine tutarlıdır
 * (sonucu olmayan araç çağrısı hiç saklanmaz).
 */
import { SaglayiciHatasi, type AracTanimi, type Blok, type Durma, type Mesaj, type ModelYaniti, type Saglayici } from "./saglayici.js";

export interface AracCagrisi { id: string; ad: string; girdi: unknown }
export interface AracSonucu { metin: string; hata: boolean }

export interface TurAyari {
  saglayici: Saglayici;
  sistem: string;
  araclar: AracTanimi[];
  /** Son iletisi kullanıcının iletisi olan geçmiş. */
  gecmis: Mesaj[];
  sinyal: AbortSignal;
  metin(parca: string): void;
  /** Hata fırlatmamalı; hata modele araç sonucu olarak döner. */
  aracYurut(c: AracCagrisi): Promise<AracSonucu>;
  kaydet(yeni: Mesaj[], yanit: ModelYaniti): Promise<void>;
  /** Saklanan geçmişteki düşünme blokları geçersiz kaldı; kalıcı olarak atılmalı. */
  dusunceAtildi(): Promise<void>;
  enCokAdim?: number;
}
export interface TurSonucu { durma: Exclude<Durma, "arac"> }

/** Araç listesi ya da yönerge değişince (ör. program güncellemesi) eski düşünme blokları reddedilir; hepsi atılıp sürdürülür. */
export function dusunceleriAt(mesajlar: readonly Mesaj[]): Mesaj[] {
  return mesajlar.map((m) => (m.role === "user" ? m : { ...m, content: m.content.filter((b) => b.type !== "thinking" && b.type !== "redacted_thinking") })).filter((m) => m.content.length > 0);
}

const SON_ADIM: Blok = { type: "text", text: "<program>Araç kullanma sınırına gelindi. Yeni araç çağırma; elindeki bilgiyle yanıt ver ve neyin eksik kaldığını söyle.</program>" };

export async function turCalistir(a: TurAyari): Promise<TurSonucu> {
  let mesajlar = [...a.gecmis];
  const enCok = a.enCokAdim ?? 15;
  const iste = () => a.saglayici.uret({ sistem: a.sistem, araclar: a.araclar, mesajlar, sinyal: a.sinyal, metin: a.metin });
  for (let adim = 1; ; adim++) {
    let y: ModelYaniti;
    try { y = await iste(); }
    catch (e) {
      if (!(e instanceof SaglayiciHatasi && e.kod === "gecmis") || a.sinyal.aborted) throw e;
      mesajlar = dusunceleriAt(mesajlar);
      await a.dusunceAtildi();
      y = await iste();
    }
    if (y.durma === "ret") { await a.kaydet([], y); return { durma: "ret" }; }
    const cagrilar = y.bloklar.filter((b) => b.type === "tool_use").map((b): AracCagrisi => ({ id: String(b.id), ad: String(b.name), girdi: b.input }));
    if (y.durma !== "arac" || !cagrilar.length || adim > enCok) {
      // Yarım kalan ya da sınırı aşan araç çağrısının sonucu olmayacak; geçmişe konmaz.
      const bloklar = y.bloklar.filter((b) => b.type !== "tool_use");
      const dolu = bloklar.some((b) => b.type === "text" && b.text);
      await a.kaydet(dolu ? [{ role: "assistant", content: bloklar }] : [], y);
      return { durma: y.durma === "arac" ? "sinir" : y.durma };
    }
    const sonuclar = await Promise.all(cagrilar.map(async (c): Promise<Blok> => {
      const s = await a.aracYurut(c);
      return { type: "tool_result", tool_use_id: c.id, content: s.metin, ...(s.hata ? { is_error: true } : {}) };
    }));
    a.sinyal.throwIfAborted();
    const yeni: Mesaj[] = [{ role: "assistant", content: y.bloklar }, { role: "user", content: adim === enCok ? [...sonuclar, SON_ADIM] : sonuclar }];
    await a.kaydet(yeni, y);
    mesajlar = [...mesajlar, ...yeni];
  }
}
