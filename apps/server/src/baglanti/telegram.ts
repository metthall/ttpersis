/** Telegram bot: yalnız izin verilen sohbetlere yazar, yalnız onlardan gelen iletiyi olay yapar. */
import type { TelegramSohbeti } from "@bordro/db/akis";
import { gorselRaporOku } from "../ai/gorsel-rapor.js";
import { hata422, servisFormIstek, servisIstek, SERVIS_ADRESI, type Sir } from "./depo.js";
import { metinAl, type Islem } from "./tipler.js";

export interface TelegramIletisi { update_id: number; message?: { message_id: number; date: number; text?: string; caption?: string; chat: { id: number; type: string; title?: string; first_name?: string; last_name?: string; username?: string }; from?: { first_name?: string; last_name?: string; username?: string } } }
export const kisiAdi = (x: { title?: string; first_name?: string; last_name?: string; username?: string } | undefined): string => x?.title || [x?.first_name, x?.last_name].filter(Boolean).join(" ") || x?.username || "Bilinmeyen";
export const telegramIstek = async <T>(s: Sir, yontem: string, govde: unknown = {}): Promise<T> => {
  if (!/^\d+:[\w-]{20,}$/.test(s.anahtar ?? "")) throw hata422("Telegram bot anahtarı “123456:ABC…” biçiminde olmalı");
  return (await servisIstek<{ result: T }>(`${SERVIS_ADRESI.telegram}/bot${s.anahtar}/${yontem}`, { ad: "Telegram", yontem: "POST", govde, sirlar: [s.anahtar!], hataMetni: (j) => (j as { description?: string } | null)?.description })).result;
};
export const telegramFormIstek = async <T>(s: Sir, yontem: string, form: FormData): Promise<T> => {
  if (!/^\d+:[\w-]{20,}$/.test(s.anahtar ?? "")) throw hata422("Telegram bot anahtarı “123456:ABC…” biçiminde olmalı");
  return (await servisFormIstek<{ result: T }>(`${SERVIS_ADRESI.telegram}/bot${s.anahtar}/${yontem}`, form, { ad: "Telegram", sirlar: [s.anahtar!], hataMetni: (j) => (j as { description?: string } | null)?.description })).result;
};
/** 4096 sınırı; mümkünse satır sonundan böler */
export function iletiBol(m: string, n = 4000): string[] {
  const l: string[] = []; let k = m;
  while (k.length > n) { const i = k.lastIndexOf("\n", n), y = i > n / 2 ? i : n; l.push(k.slice(0, y)); k = k.slice(y).trimStart(); }
  return k ? [...l, k] : l;
}
export function sohbetSec(sohbetler: TelegramSohbeti[], istenen: string): TelegramSohbeti {
  const izinli = sohbetler.filter((x) => x.izinli);
  const x = istenen ? izinli.find((y) => y.id === istenen || y.ad === istenen) : izinli.length === 1 ? izinli[0] : undefined;
  if (!x) throw hata422(istenen ? "Bu Telegram sohbetine izin verilmemiş; AI > Bağlantılar'da izin verin" : izinli.length ? "Hangi Telegram sohbetine yazılacağını seçin" : "İzin verilen Telegram sohbeti yok; AI > Bağlantılar'da izin verin");
  return x;
}
export const telegramIslemleri: Record<string, Islem> = {
  async telegram_gonder({ db, kimlik, b, s, g }) {
    const x = sohbetSec(b.ayar.sohbetler ?? [], metinAl(g, "sohbet"));
    const raporId = metinAl(g, "raporId");
    const metin = metinAl(g, "metin", true);
    if (raporId) {
      const gr = await gorselRaporOku(db, kimlik, raporId);
      const form = new FormData();
      form.append("chat_id", x.id);
      form.append("caption", metin.slice(0, 1024));
      const alan = gr.bicim === "png" ? "photo" : "document";
      const yontem = gr.bicim === "png" ? "sendPhoto" : "sendDocument";
      form.append(alan, new Blob([new Uint8Array(gr.icerik)], { type: gr.mime }), gr.dosyaAdi);
      await telegramFormIstek(s, yontem, form);
      if (metin.length > 1024) {
        for (const text of iletiBol(metin.slice(1024))) await telegramIstek(s, "sendMessage", { chat_id: x.id, text });
      }
      return [{ sohbetAdi: x.ad, dosyaAdi: gr.dosyaAdi }];
    }
    for (const text of iletiBol(metin)) await telegramIstek(s, "sendMessage", { chat_id: x.id, text });
    return [{ sohbetAdi: x.ad }];
  },
};
export const telegramDene = async (s: Sir): Promise<string> => `Bağlandı: @${(await telegramIstek<{ username?: string }>(s, "getMe")).username ?? "bot"}`;
