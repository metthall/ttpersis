/**
 * Skill: asistana belli bir işin nasıl yapılacağını anlatan metin dosyası (`skills/<ad>/SKILL.md`). Yenisi için kod gerekmez.
 * Başlık alanları: name, description (ne zaman kullanılacağı), title (ekrandaki adı), command (isteğe bağlı `/komut`).
 */
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

export interface Skill { ad: string; baslik: string; aciklama: string; komut: string | null; metin: string }
export const SKILL_KLASORU = fileURLToPath(new URL("../skills", import.meta.url));

export function skillCoz(dosya: string): Skill {
  const m = /^---\n([\s\S]*?)\n---\n([\s\S]+)$/.exec(dosya.replace(/^\uFEFF/, "").replace(/\r\n/g, "\n"));
  if (!m) throw new Error("SKILL.md başlığı (--- ile çevrili bölüm) yok");
  const alan = new Map(m[1]!.split("\n").flatMap((s) => { const x = /^([a-z]+):\s*(.+?)\s*$/.exec(s); return x ? [[x[1]!, x[2]!] as const] : []; }));
  const ad = alan.get("name") ?? "", aciklama = alan.get("description") ?? "", komut = alan.get("command") ?? null;
  if (!/^[a-z0-9-]{2,60}$/.test(ad)) throw new Error("SKILL.md: name küçük harf, rakam ve tireden oluşmalı");
  if (!aciklama) throw new Error(`${ad}: description boş`);
  if (komut !== null && !/^[a-z]{2,20}$/.test(komut)) throw new Error(`${ad}: command yalnız küçük harf olmalı`);
  return { ad, baslik: alan.get("title") ?? ad, aciklama, komut, metin: m[2]!.trim() };
}

/** Klasördeki skill'ler, ada göre sıralı (sıra değişirse modelin önbelleği boşa gider). */
export function skilleriOku(klasor = SKILL_KLASORU): Skill[] {
  if (!existsSync(klasor)) return [];
  return readdirSync(klasor).sort().map((d) => join(klasor, d, "SKILL.md")).filter((y) => existsSync(y)).map((y) => skillCoz(readFileSync(y, "utf8")));
}
