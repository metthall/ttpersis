import { kumeYap, type AracKumesi } from "../src/ai/arac-kumesi.js";
import { EYLEM_ARACLARI } from "../src/ai/eylem-araclari.js";
import { ARACLAR } from "../src/ai/araclar.js";
/** Programla gelen bütün araçlar, veritabanı olmadan. */
export const programKumesi = (): AracKumesi => kumeYap(Object.entries(ARACLAR).map(([ad, a]) => ({ ...a, ad, kaynak: "program" as const, yazan: false })), []);
export const eylemKumesi = (): AracKumesi["araclar"] => Object.entries(EYLEM_ARACLARI).map(([ad, a]) => ({ modul: "", sayfa: null, ...(a as object), ad, kaynak: "eylem", yazan: true, yurut: async () => null }) as unknown as AracKumesi["araclar"][number]);
