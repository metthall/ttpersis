// Geliştirme için kendinden imzalı localhost sertifikası üretir (openssl gerekir; Git for Windows ile gelir).
// Çıktı: <kök>/.sertifika/{localhost.pem, localhost.key} — git'e girmez. Gerçek kurulumda kurumsal/geçerli sertifika kullanın.
import { execFileSync } from "node:child_process";
import { mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const kok = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..");
const klasor = join(kok, ".sertifika");
mkdirSync(klasor, { recursive: true });
execFileSync("openssl", [
  "req", "-x509", "-newkey", "rsa:2048", "-nodes", "-days", "365",
  "-keyout", join(klasor, "localhost.key"), "-out", join(klasor, "localhost.pem"),
  "-subj", "/CN=localhost", "-addext", "subjectAltName=DNS:localhost,IP:127.0.0.1",
], { stdio: "inherit" });
console.log(`Sertifika üretildi: ${klasor}\nTT_TLS_CERT=.sertifika/localhost.pem  TT_TLS_KEY=.sertifika/localhost.key`);
