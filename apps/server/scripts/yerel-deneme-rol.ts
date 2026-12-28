/** Yalnız bağımsız yerel denemenin Database ekranı; .env.local okunmaz/yazılmaz. */
import { havuzOlustur, pgYapilandirmasi } from "@bordro/db-pg";
import { okumaRoluKur } from "../src/db-okuma-rol.js";

if (process.env.TT_IZOLE_DENEME !== "1" || process.env.TT_PG_HOST !== "127.0.0.1"
  || process.env.TT_PG_DATABASE !== "hrstudio_deneme" || process.env.TT_PG_YONETICI_USER !== "tt_deneme_admin"
  || process.env.TT_PG_OKUMA_USER !== "tt_deneme_okuma" || !process.env.TT_PG_OKUMA_PASSWORD) {
  throw new Error("Bu araç yalnız bağımsız yerel denemede çalışır.");
}
const h = havuzOlustur({ ...pgYapilandirmasi(), user: process.env.TT_PG_YONETICI_USER, password: process.env.TT_PG_YONETICI_PASSWORD ?? "", max: 1 });
try {
  await okumaRoluKur(h, process.env.TT_PG_OKUMA_USER, process.env.TT_PG_OKUMA_PASSWORD, "public");
  console.log("Deneme Database ekranının salt okunur rolü hazır.");
} finally { await h.end(); }
