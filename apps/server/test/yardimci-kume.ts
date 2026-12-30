import { kumeYap, type AracKumesi } from "../src/ai/arac-kumesi.js";
import { ARACLAR } from "../src/ai/araclar.js";
/** Programla gelen bütün araçlar, veritabanı olmadan. */
export const programKumesi = (): AracKumesi => kumeYap(Object.entries(ARACLAR).map(([ad, a]) => ({ ...a, ad, kaynak: "program" as const, yazan: false })), []);
