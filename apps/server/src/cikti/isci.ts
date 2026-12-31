/**
 * Python işçisi istemcisi (sunucu): ihtiyaç anında başlar, stdio üzerinden satır bazlı JSON-RPC (ağ portu YOK).
 * Excel/PDF/XML-doğrulama gibi ağır işleri yapar; DB'ye erişmez, dosya yolları üzerinden çalışır.
 * `TT_PYTHON` verilirse o python (örn. gömülü); yoksa depodaki python/ projesinde `uv run`.
 */
import { spawn, spawnSync, type ChildProcessWithoutNullStreams } from "node:child_process";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";
import { HttpHatasi } from "../kimlik.js";

interface Bekleyen { coz: (v: unknown) => void; reddet: (e: Error) => void; zamanlayici: NodeJS.Timeout; satir: string }

/** İstemci işi bırakınca (İptal / bağlantı koptu) fırlatılır; kullanıcıya hata gösterilmez, sunucu bunu sessizce yutar. */
export class IptalEdildi extends Error {
  constructor() { super("İptal edildi"); this.name = "IptalEdildi"; }
}

export class PythonHatasi extends Error {
  constructor(readonly tur: string, mesaj: string) { super(`${tur}: ${mesaj}`); }
}

/** İşçi başlatılamadı ya da iş bitmeden kapandı: ekran beklemesin, kullanıcı ne yapacağını görsün. */
const isciYok = () => new HttpHatasi(503, "isci-calismiyor",
  "Sunucuda Excel/PDF yardımcı programı (Python) kurulu değil ya da başlatılamadı. Sunucu bilgisayarında hizmet klasöründeki python-kur.cmd dosyasına çift tıklayın (bir kez, internet gerekir), bitince guncelle.cmd ile sunucuyu yeniden başlatın.");

const PYTHON_KLASORU = fileURLToPath(new URL("../../../../python", import.meta.url));
const DEPO_KLASORU = join(PYTHON_KLASORU, "..");
/** python-kur.cmd araçları depo içine kurar (hizmetin çalıştığı hesap hangisi olursa olsun erişebilsin): uv ve onun indirdiği Python buradadır. */
export const ARAC_KLASORU = join(DEPO_KLASORU, ".araclar");
const win = process.platform === "win32";

/** uv'yi arar: PATH (yalnızca "uv"), depodaki .araclar, çalışan hesabın .local\bin klasörü. Bulunamazsa null. */
export function uvBul(): string | null {
  const exe = win ? "uv.exe" : "uv";
  const adaylar = [join(ARAC_KLASORU, "uv", exe), join(process.env.USERPROFILE ?? process.env.HOME ?? "", ".local", "bin", exe)];
  for (const a of adaylar) if (existsSync(a)) return a;
  return null; // PATH'teki "uv" için komut() son çare olarak adı olduğu gibi dener
}

/** Kurulu sanal ortamın python'u (python-kur.cmd / uv sync sonrası): uv'ye hiç gerek kalmadan doğrudan çalışır. */
export function venvPython(): string | null {
  const p = win ? join(PYTHON_KLASORU, ".venv", "Scripts", "python.exe") : join(PYTHON_KLASORU, ".venv", "bin", "python");
  return existsSync(p) ? p : null;
}

function komut(): { cmd: string; args: string[] } {
  const p = process.env.TT_PYTHON?.trim();
  if (p) return { cmd: p, args: ["-m", "isci"] };
  const v = venvPython();
  if (v) return { cmd: v, args: ["-m", "isci"] };
  return { cmd: uvBul() ?? "uv", args: ["run", "--quiet", "python", "-m", "isci"] };
}

export interface CagriSecenegi { /** Aborted olursa iş bırakılır: bekleyen reddedilir, işçi süreci öldürülür (başkalarının işleri yeni süreçte yeniden gönderilir). */ signal?: AbortSignal }

export interface Isci {
  cagir<T>(yontem: string, parametre?: Record<string, unknown>, zamanAsimiMs?: number, secenek?: CagriSecenegi): Promise<T>;
  durdur(): void;
}

export class PythonIsci implements Isci {
  private surec: ChildProcessWithoutNullStreams | null = null;
  private sayac = 0;
  private bekleyenler = new Map<number, Bekleyen>();
  private kasitli = new WeakSet<ChildProcessWithoutNullStreams>();   // bilerek öldürülen süreçler ("kapandı" olarak sayılmaz)

  /** @param komutu süreç komutu; yalnız testler değiştirir. */
  constructor(private readonly komutu: () => { cmd: string; args: string[] } = komut) {}

  private baslat(): ChildProcessWithoutNullStreams {
    if (this.surec && this.surec.exitCode === null) return this.surec;
    const { cmd, args } = this.komutu();
    const p = spawn(cmd, args, { cwd: PYTHON_KLASORU, windowsHide: true, env: { ...process.env, PYTHONIOENCODING: "utf-8", PYTHONUTF8: "1", ...(existsSync(join(ARAC_KLASORU, "python")) ? { UV_PYTHON_INSTALL_DIR: join(ARAC_KLASORU, "python") } : {}) } });
    createInterface({ input: p.stdout }).on("line", (satir) => this.yanit(satir));
    p.stderr.resume(); // işçi günlüğü sunucu loguna taşınmaz (kişisel veri sızmasın)
    // Komut bulunamazsa (uv kurulu değil) Node yalnız "error" verir, "exit" GELMEZ: iki olay da bekleyenleri reddeder.
    const kapandi = () => {
      if (this.kasitli.has(p)) return;            // iptal için bilerek öldürüldü; bekleyenler yeni süreçte sürüyor
      if (this.surec && this.surec !== p) return; // yerine yenisi başladı; onun işlerine dokunma
      this.surec = null;
      for (const b of this.bekleyenler.values()) { clearTimeout(b.zamanlayici); b.reddet(isciYok()); }
      this.bekleyenler.clear();
    };
    p.on("exit", kapandi);
    p.on("error", kapandi);
    p.stdin.on("error", () => { /* süreç kapandıysa yazma hatası; bekleyenleri "error"/"exit" reddeder */ });
    this.surec = p;
    return p;
  }

  private yanit(satir: string): void {
    let y: { id: number; sonuc?: unknown; hata?: { tur: string; mesaj: string } };
    try { y = JSON.parse(satir); } catch { return; }
    const b = this.bekleyenler.get(y.id);
    if (!b) return;
    this.bekleyenler.delete(y.id);
    clearTimeout(b.zamanlayici);
    if (y.hata) b.reddet(new PythonHatasi(y.hata.tur, y.hata.mesaj));
    else b.coz(y.sonuc);
  }

  cagir<T>(yontem: string, parametre: Record<string, unknown> = {}, zamanAsimiMs = 120_000, secenek: CagriSecenegi = {}): Promise<T> {
    const { signal } = secenek;
    if (signal?.aborted) return Promise.reject(new IptalEdildi());
    const p = this.baslat();
    const id = ++this.sayac;
    const satir = JSON.stringify({ id, yontem, parametre }) + "\n";
    return new Promise<T>((coz, reddet) => {
      const iptal = () => { if (this.bekleyenler.has(id)) { this.bekleyenler.delete(id); clearTimeout(zamanlayici); reddet(new IptalEdildi()); this.yenidenBaslat(); } };
      const zamanlayici = setTimeout(() => {
        if (this.bekleyenler.has(id)) {
          this.bekleyenler.delete(id);
          signal?.removeEventListener("abort", iptal);
          reddet(new Error(`Python işçisi yanıt vermedi: ${yontem}`));
          this.yenidenBaslat();
        }
      }, zamanAsimiMs);
      this.bekleyenler.set(id, {
        coz: (v) => { signal?.removeEventListener("abort", iptal); (coz as (v: unknown) => void)(v); },
        reddet: (e) => { signal?.removeEventListener("abort", iptal); reddet(e); },
        zamanlayici, satir,
      });
      signal?.addEventListener("abort", iptal, { once: true });
      p.stdin.write(satir);
    });
  }

  /**
   * İptal sonrası: işçi tek süreç ve iş sırayla işlendiği için iptal edilen işin bitmesi beklenmez; süreç öldürülür, hâlâ bekleyen
   * (başka kullanıcıların) işler yeni süreçte AYNEN yeniden gönderilir. İşçi yöntemleri DB'ye yazmaz (saf okuma/dönüştürme), bu yüzden yeniden çalıştırmak güvenlidir.
   */
  /** Süreci (Windows'ta `uv run` ile başlayan alt süreçleriyle birlikte) öldürür. */
  private oldur(p: ChildProcessWithoutNullStreams): void {
    try {
      if (win && p.pid) spawnSync("taskkill", ["/pid", String(p.pid), "/T", "/F"], { stdio: "ignore", windowsHide: true });
      else p.kill();
    } catch { /* zaten kapalı */ }
  }

  private yenidenBaslat(): void {
    const eski = this.surec;
    if (eski) { this.kasitli.add(eski); this.oldur(eski); }
    this.surec = null;
    if (this.bekleyenler.size === 0) return;      // sonraki çağrı lazy başlatır
    const yeni = this.baslat();
    for (const b of this.bekleyenler.values()) yeni.stdin.write(b.satir);
  }

  durdur(): void { this.surec?.stdin.end(); this.surec = null; }
}
