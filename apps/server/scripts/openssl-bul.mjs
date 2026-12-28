// openssl'in yerini bulur: OPENSSL_EXE → PATH'teki git'in kurulum klasörü → Git'in olağan klasörleri → PATH. Git for Windows openssl ile gelir ama onu PATH'e eklemez.
import { execFileSync } from "node:child_process";
import { dirname, join } from "node:path";

const ALT = [["usr", "bin"], ["mingw64", "bin"]];

/** git.exe yolundan (Git\cmd, Git\bin ya da Git\mingw64\bin içinde olabilir) openssl.exe adayları. */
export const gittenAdaylar = (git) => [join(dirname(git), ".."), join(dirname(git), "..", "..")].flatMap((k) => ALT.map((a) => join(k, ...a, "openssl.exe")));

/** Çalışan ilk openssl'in yolu; yoksa null. */
export function opensslBul(env = process.env) {
  const adaylar = env.OPENSSL_EXE ? [env.OPENSSL_EXE] : [];
  if (process.platform === "win32") {
    try {
      const c = execFileSync("where", ["git"], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
      for (const g of c.split(/\r?\n/).map((x) => x.trim()).filter(Boolean)) adaylar.push(...gittenAdaylar(g));
    } catch { /* git PATH'te yok */ }
    for (const k of [env.ProgramFiles, env["ProgramFiles(x86)"], env.LOCALAPPDATA && join(env.LOCALAPPDATA, "Programs")]) {
      if (k) adaylar.push(...ALT.map((a) => join(k, "Git", ...a, "openssl.exe")));
    }
  }
  adaylar.push("openssl");
  for (const a of adaylar) { try { execFileSync(a, ["version"], { stdio: "ignore" }); return a; } catch { /* sıradaki */ } }
  return null;
}
