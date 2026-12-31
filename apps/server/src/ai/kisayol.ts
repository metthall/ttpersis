/**
 * Persis AI sohbet kısayolları (`/`, `@`, `#`, `?`, `!`) için doğrulama şeması,
 * yapısal yönerge metni üretici ve katalog özeti yardımcıları.
 */
import { metinSuz } from "@bordro/ai";
import { z } from "zod";

export const kisayolSema = z.object({
  tur: z.enum(["skill", "arac", "modul", "firma", "donem", "birim", "mevzuat", "artefact", "taslak", "sablon"]),
  kod: z.string().trim().min(1).max(80),
  etiket: z.string().trim().min(1).max(120),
  deger: z.string().max(200).optional(),
});

export type SeciliKisayol = z.infer<typeof kisayolSema>;

export const EN_COK_KISAYOL = 12;

const IC_META_ARACLAR = new Set(["arac_ara", "arac_calistir", "skill_oku"]);

const ARTEFACT_ARAC_IPUCU: Record<string, string> = {
  excel: "excel_uret veya excel_bordro_ozet_uret (indirilebilir .xlsx)",
  pdf: "pdf_rapor_uret veya pdf_yonetici_brifing_uret (antetli .pdf)",
  docx: "docx_rapor_uret (düzenlenebilir .docx)",
  pptx: "pptx_sunum_uret (çok slaytlı .pptx)",
  ui: "etkilesimli_ekran, etkilesimli_dashboard veya etkilesimli_whatif_zam (canlı HTML+CSS+JS kartı)",
  grafik: "grafik_pareto, grafik_selale_maliyet, grafik_kutu_dagilim, grafik_kohort_isi veya grafik_gantt_plan (PNG)",
};

const TASLAK_TUR_ADI: Record<string, string> = {
  skill: "Skill (/komut)",
  arac: "Özel Araç",
  otomasyon: "Otomasyon Akışı",
};

/** Seçilen `#` firma rozetinden pozitif firma kimliğini çıkarır. */
export function kisayolFirmaId(kisayollar: readonly SeciliKisayol[]): number | null {
  for (let i = kisayollar.length - 1; i >= 0; i--) {
    const k = kisayollar[i]!;
    if (k.tur !== "firma" || !k.deger) continue;
    if (/^\d+$/.test(k.deger)) {
      const n = Number(k.deger);
      if (Number.isSafeInteger(n) && n > 0) return n;
    }
  }
  return null;
}

/** Seçilen `/` skill rozetinin komut adını (`/` olmadan) döndürür. */
export function kisayolSkillKomutu(kisayollar: readonly SeciliKisayol[]): string | null {
  const s = kisayollar.find((k) => k.tur === "skill");
  if (!s) return null;
  const temiz = s.kod.replace(/^\/+/, "").trim().toLowerCase();
  return temiz || null;
}

/** Seçilen rozetleri TC/IBAN süzgecinden geçmiş yapısal `<kisayollar>` bloğuna çevirir. */
export function kisayolMetni(kisayollar: readonly SeciliKisayol[]): string | null {
  if (!kisayollar.length) return null;
  const satirlar: string[] = [];
  for (const k of kisayollar) {
    switch (k.tur) {
      case "arac":
        satirlar.push(`- Öncelikli araç: ${k.kod} (${k.etiket}) — bu aracı doğrudan veya arac_calistir ile kullan.`);
        break;
      case "modul":
        satirlar.push(`- İlgili ekran/modül: ${k.etiket}.`);
        break;
      case "firma":
        satirlar.push(`- Firma kapsamı: ${k.etiket}.`);
        break;
      case "donem":
        satirlar.push(`- Dönem kapsamı: ${k.etiket}.`);
        break;
      case "birim":
        satirlar.push(`- Birim kapsamı: ${k.etiket}.`);
        break;
      case "mevzuat":
        satirlar.push(`- Mevzuat/parametre odağı: ${k.etiket} (ilgili mevzuat, parametre veya kod aracını çalıştır).`);
        break;
      case "artefact": {
        const ipucu = ARTEFACT_ARAC_IPUCU[k.kod] ?? k.etiket;
        satirlar.push(`- İstenen çıktı (artefact): ${k.etiket} — uygun üretim aracını çalıştır (${ipucu}).`);
        break;
      }
      case "taslak": {
        const turAdi = TASLAK_TUR_ADI[k.kod] ?? k.etiket;
        satirlar.push(`- Taslak oluşturma modu (${turAdi}): Doğrudan kaydetme veya yapılmış gibi anlatma; önce sohbette yapılandırılmış tam taslağı (Ad, Komut/Tetik, Açıklama, Kullanılacak Araçlar, Adımlar/Yönerge) sun ve kullanıcı onayı iste.`);
        break;
      }
      case "skill":
        satirlar.push(`- Seçilen skill komutu: /${k.kod.replace(/^\/+/, "")} (${k.etiket}).`);
        break;
      case "sablon":
        satirlar.push(`- Şablon seçimi: ${k.etiket} (kod: ${k.kod}) — üretim araçlarında sablon="${k.kod}" parametresini kullan.`);
        break;
    }
  }
  return metinSuz(`<kisayollar>\n${satirlar.join("\n")}\n</kisayollar>`);
}

const AY_ADLARI = ["Ocak", "Şubat", "Mart", "Nisan", "Mayıs", "Haziran", "Temmuz", "Ağustos", "Eylül", "Ekim", "Kasım", "Aralık"];

/** `YYYY-MM-DD` tarihinden geriye doğru son 6 ayı ve içinde bulunulan yılı üretir. */
export function sonDonemler(bugunIso: string): Array<{ kod: string; etiket: string }> {
  const m = /^(\d{4})-(\d{2})/.exec(bugunIso);
  const yil = m ? Number(m[1]) : 2026;
  const ay = m ? Number(m[2]) : 1;
  const sonuc: Array<{ kod: string; etiket: string }> = [];
  let y = yil;
  let a = ay;
  for (let i = 0; i < 6; i++) {
    const kod = `${y}-${String(a).padStart(2, "0")}`;
    sonuc.push({ kod, etiket: `${AY_ADLARI[a - 1] ?? a} ${y} (${kod})` });
    a--;
    if (a < 1) { a = 12; y--; }
  }
  sonuc.push({ kod: String(yil), etiket: `${yil} Yılı (Ocak–Aralık)` });
  return sonuc;
}

export interface KisayolAracOzeti {
  ad: string;
  etiket: string;
  modul: string;
  aciklama: string;
  yazan: boolean;
}

/** İç meta araçları çıkarıp `@` paletinde anlık arama için özet liste üretir. */
export function kisayolAracOzeti(
  araclar: ReadonlyArray<{ ad: string; etiket: string; modul: string; aciklama: string; yazan: boolean }>,
): KisayolAracOzeti[] {
  return araclar
    .filter((a) => !IC_META_ARACLAR.has(a.ad))
    .map((a) => ({
      ad: a.ad,
      etiket: a.etiket,
      modul: a.modul,
      aciklama: a.aciklama.slice(0, 140),
      yazan: a.yazan,
    }))
    .sort((x, y) => x.modul.localeCompare(y.modul, "tr") || x.etiket.localeCompare(y.etiket, "tr"));
}
