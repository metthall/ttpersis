/** Genel HTTP servisi: istek yalnız bağlantının kök adresinin altına gider. */
import { metinSuz } from "@bordro/ai";
import { hata422, servisIstek, type Baglanti, type Sir } from "./depo.js";
import { jsondanKayitlar, kisalt } from "./kayit.js";
import { metinAl, type Cagri, type Islem } from "./tipler.js";

export function adresDenetle(v: string): string {
  let u: URL; try { u = new URL(v.trim()); } catch { throw hata422("Adres https:// ile başlayan tam bir adres olmalı"); }
  if (!/^https?:$/.test(u.protocol) || u.username || u.password) throw hata422("Adres https:// ile başlamalı, içinde kullanıcı adı ya da parola olmamalı");
  const h = u.hostname.replace(/\.$/, "");
  if (/^169\.254\.|^\[(::ffff:a9fe:|fe[89ab])|\.internal$/i.test(h)) throw hata422("Bu adrese bağlanılmaz");
  return u.toString().replace(/\/$/, "");
}
export function altAdres(kok: string, yol: string): string {
  const k = new URL(kok), taban = k.pathname.replace(/\/$/, "");
  const u = new URL(`${k.origin}${taban}${yol && !/^[/?]/.test(yol) ? "/" : ""}${yol}`);
  if (u.origin !== k.origin || (u.pathname !== taban && !u.pathname.startsWith(`${taban}/`)) || /%2e%2e|%2f|%5c/i.test(u.pathname)) throw hata422("Adresin devamı bağlantının kök adresinin dışına çıkıyor");
  // Kodlanmış yazımın içinde kalan TC ve IBAN'ı süzgeç göremez; çözülmüş hâline bakılır
  let duz: string; try { duz = decodeURIComponent(`${u.pathname.slice(taban.length)}${u.search}`.replace(/\+/g, " ")); } catch { throw hata422("Adresin devamı anlaşılamadı"); }
  if (metinSuz(duz) !== duz) throw hata422("Adresin içinde TC ya da IBAN var; dışarı gönderilmedi");
  if (!u.search && k.search) u.search = k.search;
  return u.toString();
}
const istek = (b: Baglanti, s: Sir, yontem: string, yol: string, govde?: unknown): Promise<unknown> => servisIstek<unknown>(altAdres(b.adres ?? "", yol), {
  ad: b.ad, yontem, govde, sirlar: [s.anahtar ?? "", (s.anahtar ?? "").replace(/^\S+\s+/, "")], basliklar: s.anahtar ? { [b.ayar.baslik?.trim() || "authorization"]: s.anahtar } : {},
});
const yaz = async ({ b, s, g }: Cagri): Promise<unknown> => {
  const y = metinAl(g, "yontem").toUpperCase() || "POST", ham = g.govde;
  if (!["POST", "PUT", "PATCH", "DELETE"].includes(y)) throw hata422("Yöntem POST, PUT, PATCH ya da DELETE olabilir");
  let govde: unknown = ham;
  if (typeof ham === "string") { try { govde = ham.trim() ? JSON.parse(ham) : undefined; } catch { throw hata422("Gönderilen JSON geçerli değil; tırnakları ve virgülleri kontrol edin"); } }
  return istek(b, s, y, metinAl(g, "yol"), govde);
};
export const httpIslemleri: Record<string, Islem> = {
  http_al: async ({ b, s, g }) => jsondanKayitlar(await istek(b, s, "GET", metinAl(g, "yol"))).slice(0, 20_000),
  http_gonder: async (x) => { const r = await yaz(x); return [{ yanit: r === null || r === undefined ? "" : kisalt(typeof r === "string" ? r : JSON.stringify(r), 4000) }]; },
};
export const httpDene = async (b: Baglanti, s: Sir): Promise<string> => { await istek(b, s, "GET", ""); return "Servis yanıt verdi"; };
