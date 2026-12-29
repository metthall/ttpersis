import { randomBytes } from "node:crypto";
import { fileURLToPath } from "node:url";
import { envYukle, havuzOlustur, pgYapilandirmasi, type Havuz } from "../src/index.js";

export function pgVarMi(): boolean {
  envYukle(fileURLToPath(new URL("../../..", import.meta.url)));
  return Boolean(process.env.TT_DB_PASSWORD);
}

/** Her test dosyasına izole bir PostgreSQL şeması verir; bitince düşürür. */
export async function izoleSema(): Promise<{ havuz: Havuz; sema: string; temizle: () => Promise<void> }> {
  const cfg = pgYapilandirmasi();
  const sema = `t_${randomBytes(6).toString("hex")}`;
  const yonetim = havuzOlustur(cfg);
  await yonetim.query(`CREATE SCHEMA ${sema}`);
  const havuz = havuzOlustur(cfg, { sema });
  return {
    havuz,
    sema,
    temizle: async () => {
      await havuz.end();
      await yonetim.query(`DROP SCHEMA ${sema} CASCADE`);
      await yonetim.end();
    },
  };
}
