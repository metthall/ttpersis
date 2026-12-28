// sor → sorGizli → sor sırası (veri-al.cmd'nin gerçek akışı): TTY taklidiyle. Önceden parola sorusundan sonra sonraki soru cevapsız kalıp program kapanıyordu.
import { PassThrough } from "node:stream";
import { afterEach, describe, expect, it, vi } from "vitest";

class SahteTty extends PassThrough {
  isTTY = true; ham = false;
  setRawMode(v: boolean) { this.ham = v; return this; }
}

afterEach(() => { vi.unstubAllEnvs(); vi.resetModules(); });

describe("eve-ortak: etkileşimli soru sırası", () => {
  it("normal soru → gizli parola → normal soru; üçü de cevap alır, parola ekrana yazılmaz", async () => {
    vi.stubEnv("TT_EVE_CEVAPLAR", "");
    delete process.env.TT_EVE_CEVAPLAR;
    const tty = new SahteTty();
    const eskiStdin = Object.getOwnPropertyDescriptor(process, "stdin")!;
    Object.defineProperty(process, "stdin", { value: tty, configurable: true });
    const yazilan: string[] = [];
    const eskiYaz = process.stdout.write.bind(process.stdout);
    (process.stdout as unknown as { write: (s: string) => boolean }).write = (s: string) => { yazilan.push(String(s)); return true; };
    try {
      // @ts-ignore — .mjs betik, tip bildirimi yok
      const ortak = await import("../scripts/eve-ortak.mjs");
      const gonder = (m: string) => setTimeout(() => tty.write(m), 30);
      const s1 = ortak.sor("Kullanıcı adı: "); gonder("postgres\n");
      expect(await s1).toBe("postgres");
      const s2 = ortak.sorGizli("Parola: "); gonder("gizli-parola-123\r");   // ham modda Enter = \r
      expect(await s2).toBe("gizli-parola-123");
      expect(tty.ham).toBe(false);
      const s3 = ortak.sor("Veritabanı adı: "); gonder("hrstudio\n");
      expect(await Promise.race([s3, new Promise((_, no) => setTimeout(() => no(new Error("üçüncü soru cevapsız kaldı")), 3000))])).toBe("hrstudio");
      const s4 = ortak.sor("Bir daha: "); gonder("tamam\n");
      expect(await s4).toBe("tamam");
      ortak.girdiKapat();
    } finally {
      (process.stdout as unknown as { write: unknown }).write = eskiYaz;
      Object.defineProperty(process, "stdin", eskiStdin);
    }
    expect(yazilan.join("")).not.toContain("gizli-parola-123");
  });
});
