/**
 * Python işçisi istemcisi: ihtiyaç anında başlatılır, stdio üzerinden satır bazlı JSON-RPC konuşur.
 * Geliştirmede `uv run` ile python/ projesinden; paketli sürümde gömülü Python ile (resources/python).
 */
import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { app } from "electron";
import log from "electron-log/main";

interface Bekleyen {
  coz: (v: unknown) => void;
  reddet: (e: Error) => void;
  zamanlayici: NodeJS.Timeout;
}

export class PythonHatasi extends Error {
  constructor(readonly tur: string, mesaj: string) {
    super(`${tur}: ${mesaj}`);
  }
}

function komut(): { cmd: string; args: string[]; cwd: string } {
  if (process.env.BORDRO_PYTHON) {
    return { cmd: process.env.BORDRO_PYTHON, args: ["-m", "isci"], cwd: pythonKlasoru() };
  }
  if (app.isPackaged) {
    const kok = join(process.resourcesPath, "python");
    return { cmd: join(kok, "runtime", "python.exe"), args: ["-m", "isci"], cwd: kok };
  }
  return { cmd: "uv", args: ["run", "--quiet", "python", "-m", "isci"], cwd: pythonKlasoru() };
}

function pythonKlasoru(): string {
  // apps/desktop/out/main -> depo kökü/python
  const aday = join(app.getAppPath(), "..", "..", "python");
  return existsSync(aday) ? aday : join(process.cwd(), "..", "..", "python");
}

export class PythonIsci {
  private surec: ChildProcessWithoutNullStreams | null = null;
  private sayac = 0;
  private bekleyenler = new Map<number, Bekleyen>();

  private baslat(): ChildProcessWithoutNullStreams {
    if (this.surec && this.surec.exitCode === null) return this.surec;
    const { cmd, args, cwd } = komut();
    log.info(`python işçisi başlıyor: ${cmd} ${args.join(" ")} (${cwd})`);
    const p = spawn(cmd, args, {
      cwd, windowsHide: true,
      env: { ...process.env, PYTHONIOENCODING: "utf-8", PYTHONUTF8: "1" },
    });
    createInterface({ input: p.stdout }).on("line", (satir) => this.yanit(satir));
    createInterface({ input: p.stderr }).on("line", (satir) => log.info(`[python] ${satir}`));
    p.on("exit", (kod) => {
      log.warn(`python işçisi kapandı (kod ${kod})`);
      for (const b of this.bekleyenler.values()) {
        clearTimeout(b.zamanlayici);
        b.reddet(new Error("Python işçisi kapandı"));
      }
      this.bekleyenler.clear();
      this.surec = null;
    });
    p.on("error", (e) => log.error("python işçisi başlatılamadı", e));
    this.surec = p;
    return p;
  }

  private yanit(satir: string): void {
    let y: { id: number; sonuc?: unknown; hata?: { tur: string; mesaj: string } };
    try {
      y = JSON.parse(satir);
    } catch {
      log.warn(`python: protokol dışı çıktı: ${satir.slice(0, 200)}`);
      return;
    }
    const b = this.bekleyenler.get(y.id);
    if (!b) return;
    this.bekleyenler.delete(y.id);
    clearTimeout(b.zamanlayici);
    if (y.hata) b.reddet(new PythonHatasi(y.hata.tur, y.hata.mesaj));
    else b.coz(y.sonuc);
  }

  cagir<T>(yontem: string, parametre: Record<string, unknown> = {}, zamanAsimiMs = 120_000): Promise<T> {
    const p = this.baslat();
    const id = ++this.sayac;
    return new Promise<T>((coz, reddet) => {
      const zamanlayici = setTimeout(() => {
        this.bekleyenler.delete(id);
        reddet(new Error(`Python işçisi yanıt vermedi: ${yontem}`));
      }, zamanAsimiMs);
      this.bekleyenler.set(id, { coz: coz as (v: unknown) => void, reddet, zamanlayici });
      p.stdin.write(JSON.stringify({ id, yontem, parametre }) + "\n");
    });
  }

  durdur(): void {
    this.surec?.stdin.end();
    this.surec = null;
  }
}
