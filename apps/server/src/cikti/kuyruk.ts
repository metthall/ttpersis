/**
 * Çıktı iş kuyruğu: istek anında yalnız kayıt açılır (BEKLIYOR); arka planda sırayla üretilir (aynı anda 1 iş, sunucuyu yormaz).
 * Bordro/pusula PDF'ini Edge ya da Chrome (`tarayici.ts`), diğer PDF ve Excel'i Python işçisi yapar, XML doğrudan üretilir. Sonuç `cikti_isi.icerik` içinde 24 saat tutulur ve indirilir.
 * Sunucu yeniden başlarsa yarım kalan işler HATA olarak işaretlenir (kullanıcı yeniden ister).
 */
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Havuz } from "@bordro/db-pg";
import { denetimYaz } from "../denetim.js";
import type { Log } from "../log.js";
import type { Isci } from "./isci.js";
import { htmlPdf } from "./tarayici.js";
import { uret, type CiktiSecenek, type CiktiTuru } from "./belgeler.js";

const MAX_BAYT = 25 * 1024 * 1024;
const SAKLAMA_SAAT = 24;

export interface IsKaydi {
  id: number; kullanici_id: number; firma_id: number; tur: string; bicim: string; durum: string; taslak: boolean;
  dosya_adi: string | null; hata: string | null; olusturma: string; bitis: string | null; boyut?: number | null;
}

export class CiktiKuyrugu {
  private calisiyor = false;
  private durduruldu = false;
  constructor(private db: Havuz, private isci: Isci, private log: Log) {}

  async baslat(): Promise<void> {
    await this.db.query("UPDATE cikti_isi SET durum='HATA', hata='Sunucu yeniden başladı; çıktıyı yeniden isteyin', bitis=now() WHERE durum IN ('BEKLIYOR','CALISIYOR')");
    await this.temizle();
  }

  durdur(): void { this.durduruldu = true; this.isci.durdur(); }

  async temizle(): Promise<void> {
    await this.db.query(`UPDATE cikti_isi SET icerik = NULL WHERE icerik IS NOT NULL AND olusturma < now() - make_interval(hours => $1)`, [SAKLAMA_SAAT]);
  }

  async ekle(kullaniciId: number, firmaId: number, tur: CiktiTuru, bicim: string, yil: number, ay: number, sec: CiktiSecenek): Promise<number> {
    const bekleyen = Number((await this.db.query<{ n: string }>("SELECT count(*)::text n FROM cikti_isi WHERE kullanici_id=$1 AND durum IN ('BEKLIYOR','CALISIYOR')", [kullaniciId])).rows[0]!.n);
    if (bekleyen >= 5) throw Object.assign(new Error("Bekleyen çok fazla çıktı isteğiniz var; birkaçının bitmesini bekleyin"), { kod: "cok-istek" });
    const id = (await this.db.query<{ id: number }>(
      "INSERT INTO cikti_isi (kullanici_id, firma_id, tur, bicim, parametre) VALUES ($1,$2,$3,$4,$5) RETURNING id",
      [kullaniciId, firmaId, tur, bicim, JSON.stringify({ yil, ay, ...sec })])).rows[0]!.id;
    setImmediate(() => void this.yurut());
    return Number(id);
  }

  /** Bekleyenleri sırayla bitirir; test ve kapanışta beklenebilir. */
  async yurut(): Promise<void> {
    if (this.calisiyor || this.durduruldu) return;
    this.calisiyor = true;
    try {
      for (;;) {
        const is = (await this.db.query<{ id: number; firma_id: number; tur: CiktiTuru; bicim: string; parametre: { yil: number; ay: number } & CiktiSecenek; kullanici_id: number }>(
          "UPDATE cikti_isi SET durum='CALISIYOR' WHERE id = (SELECT id FROM cikti_isi WHERE durum='BEKLIYOR' ORDER BY id LIMIT 1 FOR UPDATE SKIP LOCKED) RETURNING id, firma_id, tur, bicim, parametre, kullanici_id")).rows[0];
        if (!is) break;
        await this.isle(is);
      }
    } finally { this.calisiyor = false; }
  }

  private async isle(is: { id: number; firma_id: number; tur: CiktiTuru; bicim: string; parametre: { yil: number; ay: number } & CiktiSecenek }): Promise<void> {
    let gecici: string | null = null;
    try {
      const { yil, ay, ...sec } = is.parametre;
      const u = await uret(this.db, is.tur, is.firma_id, yil, ay, sec, is.bicim);
      let bayt: Buffer, htmlMi = false;
      if (u.bayt) bayt = u.bayt;
      else if (u.html) {
        const pdf = await htmlPdf(u.html, (m) => this.log("uyari", "PDF tarayıcısı çalışmadı; çıktı kullanıcının tarayıcısında yazdırılacak", { isId: is.id, hata: m.slice(0, 200) }));
        bayt = pdf ?? Buffer.from(u.html, "utf8");
        htmlMi = !pdf;
      }
      else {
        gecici = await mkdtemp(join(tmpdir(), "hrcikti-"));
        const yol = join(gecici, `cikti.${is.bicim}`);
        await this.isci.cagir(is.bicim === "xlsx" ? "cikti.xlsx" : "cikti.pdf", { belge: u.belge, yol }, 180_000);
        bayt = await readFile(yol);
      }
      if (bayt.length > MAX_BAYT) throw new Error("Çıktı çok büyük");
      const ad = u.dosyaAdi.replace(/\.[a-z]+$/, `.${is.bicim}`);
      const mime = htmlMi ? "text/html; charset=utf-8" : is.bicim === "xlsx" ? "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" : is.bicim === "pdf" ? "application/pdf" : u.mime;
      await this.db.query("UPDATE cikti_isi SET durum='TAMAM', dosya_adi=$2, mime=$3, icerik=$4, taslak=$5, hata=NULL, bitis=now() WHERE id=$1", [is.id, ad, mime, bayt, u.taslak]);
    } catch (e) {
      // Kullanıcıya anlaşılır ileti; teknik ayrıntı yalnız sunucu günlüğüne (kişisel veri içermez)
      this.log("hata", "çıktı üretilemedi", { isId: is.id, tur: is.tur, hata: (e as Error).message.slice(0, 200) });
      const mesaj = (e as { durum?: number; message: string }).durum ? (e as Error).message : "Çıktı üretilemedi; yöneticiye bildirin (iş no " + is.id + ")";
      await this.db.query("UPDATE cikti_isi SET durum='HATA', hata=$2, bitis=now() WHERE id=$1", [is.id, mesaj]);
    } finally {
      if (gecici) await rm(gecici, { recursive: true, force: true });
    }
  }

  async denetle(kullanici: string, isId: number, olay: string, ip: string | null): Promise<void> {
    await denetimYaz(this.db, { kullanici, tablo: "cikti_isi", kayitId: isId, olay, ip });
  }
}
