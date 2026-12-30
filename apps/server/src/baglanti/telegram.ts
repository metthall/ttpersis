/** Telegram bot: yalnız izin verilen sohbetlere yazar, yalnız onlardan gelen iletiyi olay yapar. */
import type { TelegramSohbeti } from "@bordro/db/akis";
import { hata422, servisIstek, SERVIS_ADRESI, type Sir } from "./depo.js";
import { metinAl, type Islem } from "./tipler.js";

export interface TelegramIletisi { update_id: number; message?: { message_id: number; date: number; text?: string; caption?: string; chat: { id: number; type: string; title?: string; first_name?: string; last_name?: string; username?: string }; from?: { first_name?: string; last_name?: string; username?: string } } }
export const kisiAdi = (x: { title?: string; first_name?: string; last_name?: string; username?: string } | undefined): string => x?.title || [x?.first_name, x?.last_name].filter(Boolean).join(" ") || x?.username || "Bilinmeyen";
export const telegramIstek = async <T>(s: Sir, yontem: string, govde: unknown = {}): Promise<T> => {
  if (!/^\d+:[\w-]{20,}$/.test(s.anahtar ?? "")) throw hata422("Telegram bot anahtarı “123456:ABC…” biçiminde olmalı");
  return (await servisIstek<{ result: T }>(`${SERVIS_ADRESI.telegram}/bot${s.anahtar}/${yontem}`, { ad: "Telegram", yontem: "POST", govde, sirlar: [s.anahtar!], hataMetni: (j) => (j as { description?: string } | null)?.description })).result;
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
  async telegram_gonder({ b, s, g }) {
    const x = sohbetSec(b.ayar.sohbetler ?? [], metinAl(g, "sohbet"));
    for (const text of iletiBol(metinAl(g, "metin", true))) await telegramIstek(s, "sendMessage", { chat_id: x.id, text });
    return [{ sohbetAdi: x.ad }];
  },
};
export const telegramDene = async (s: Sir): Promise<string> => `Bağlandı: @${(await telegramIstek<{ username?: string }>(s, "getMe")).username ?? "bot"}`;
