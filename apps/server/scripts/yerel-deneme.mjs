// Yalnız bu depo için bağımsız PostgreSQL + uydurma veri. .env.local okunmaz/değişmez.
import { randomBytes } from 'node:crypto';
import { execFileSync, spawn } from 'node:child_process';
import { closeSync, existsSync, mkdirSync, openSync, readFileSync, realpathSync, unlinkSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { dirname, isAbsolute, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import pg from 'pg';
import { pgBin } from './yedek-ortak.mjs';

const KOK = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const YER = join(KOK, '.araclar', 'yerel-deneme');
const AYAR = join(YER, 'ayar.json');
const BETIK = join(KOK, 'apps/server/scripts/deneme-baslat.mjs');
const ISARET = 'tt-persis-yerel-deneme-v1';
const win = process.platform === 'win32';
const ayniYol = (a, b) => win ? resolve(a).toLowerCase() === resolve(b).toLowerCase() : resolve(a) === resolve(b);

export function ayarDogrula(c, kok = KOK) {
  if (c?.isaret !== ISARET || typeof c.veri !== 'string' || !isAbsolute(c.veri)
    || !ayniYol(c.veri, join(kok, '.araclar/yerel-deneme/data'))
    || !Number.isInteger(c.port) || c.port < 1024 || c.port > 65535
    || !/^[a-f0-9]{64}$/.test(c.parola ?? '')) throw new Error('Yerel deneme ayarı geçersiz; başka PostgreSQL kümesine işlem yapılmadı.');
  return c;
}

export function denemeOrtami(c, eski = process.env) {
  // Kaynak bağlantıları, yedekler ve gerçek veriye ait bütün TT/PG ayarları yalıtılır.
  const env = Object.fromEntries(Object.entries(eski).filter(([k]) => !/^(TT_|PG)/i.test(k)));
  // Asistan uydurma veriyle denenebilsin: API anahtarı ya da Claude üyelik belirteci yalnız o pencerede elle verildiyse geçer.
  for (const k of ['TT_ANTHROPIC_API_KEY', 'TT_CLAUDE_OAUTH_TOKEN', 'TT_AI_MODEL']) if (eski[k]) env[k] = eski[k];
  return { ...env, TT_IZOLE_DENEME: '1', TT_AI_UYELIK_KULLANICI: 'deneme.yonetici', TT_CHATGPT_KLASOR: join(YER, 'chatgpt'), TT_DB_HOST: '127.0.0.1', TT_DB_PORT: String(c.port),
    TT_DB_USER: 'tt_deneme_app', TT_DB_PASSWORD: c.parola, TT_DB_NAME: 'tt_deneme_kontrol',
    TT_DB_ADMIN_USER: 'tt_deneme_admin', TT_DB_ADMIN_PASSWORD: c.parola,
    TT_DB_READONLY_USER: 'tt_deneme_okuma', TT_DB_READONLY_PASSWORD: c.parola,
    TT_PG_BIN: c.bin, TT_DB_SSL: '0', TT_DENEME_DB: 'hrstudio_deneme', TT_DENEME_PORT: String(c.webPort || 8444),
    TT_YEDEK_ZAMANLAYICI: '0', TT_KAYNAK_ZAMANLAYICI: '0', TT_BACKUP_DIR: '', TT_BACKUP_PASSWORD: '',
    TT_YEDEK_KOPYA_KLASOR: '', TT_EV_KOPYASI: '', TT_TLS_CERT: '', TT_TLS_KEY: '',
    TT_PYTHON: join(KOK, 'python/.venv', win ? 'Scripts/python.exe' : 'bin/python') };
}

export function surecKomutuUyuyor(komut, betik = BETIK) {
  const temiz = (s) => s.replaceAll('\\', '/').toLowerCase();
  const satir = temiz(komut ?? '');
  const hedef = temiz(betik);
  // Tam script argümanı; benzer adlı bir dosya veya başka depodaki süreç kabul edilmez.
  return satir.includes(`"${hedef}"`) || satir.endsWith(` ${hedef}`);
}

function ayarOku() {
  if (!existsSync(AYAR)) return null;
  const c = ayarDogrula(JSON.parse(readFileSync(AYAR, 'utf8')));
  if (existsSync(c.veri) && !ayniYol(realpathSync(c.veri), c.veri)) throw new Error('PostgreSQL veri yolu bir kısayola yönleniyor; işlem durduruldu.');
  return c;
}
const kaydet = (c) => writeFileSync(AYAR, JSON.stringify(c, null, 2), { mode: 0o600 });
const pgAraci = (c, ad, args) => execFileSync(join(c.bin, ad + (win ? '.exe' : '')), args, { stdio: 'ignore', windowsHide: true });
function pgAcik(c) { try { pgAraci(c, 'pg_ctl', ['-D', c.veri, 'status']); return true; } catch { return false; } }
function surecVar(c) {
  if (!Number.isInteger(c.pid) || c.pid < 1) return false;
  try {
    const komut = win
      ? execFileSync('powershell.exe', ['-NoProfile', '-Command', `(Get-CimInstance Win32_Process -Filter 'ProcessId = ${c.pid}').CommandLine`], { encoding: 'utf8', windowsHide: true })
      : execFileSync('ps', ['-p', String(c.pid), '-o', 'args='], { encoding: 'utf8' });
    return surecKomutuUyuyor(komut.trim());
  } catch { return false; }
}
async function bosPort(istenen = 0) {
  const s = createServer();
  try { await new Promise((ok, red) => { s.once('error', red); s.listen(istenen, '127.0.0.1', ok); }); }
  catch (e) { if (istenen && e.code === 'EADDRINUSE') return bosPort(); throw e; }
  const port = s.address().port;
  await new Promise((ok) => s.close(ok));
  return port;
}
async function hazirla() {
  mkdirSync(YER, { recursive: true });
  let c = ayarOku();
  if (!c) {
    const veri = join(YER, 'data');
    if (existsSync(veri)) throw new Error('İşaretsiz veri klasörü var; üzerine yazılmadı.');
    const initdb = pgBin({}, 'initdb');
    const tamBin = isAbsolute(initdb) ? initdb : execFileSync(win ? 'where.exe' : 'which', [initdb], { encoding: 'utf8', windowsHide: true }).trim().split(/\r?\n/)[0];
    c = ayarDogrula({ isaret: ISARET, veri, bin: dirname(tamBin), port: await bosPort(), parola: randomBytes(32).toString('hex') });
    const pw = join(YER, 'init-password');
    writeFileSync(pw, c.parola, { mode: 0o600 });
    try { pgAraci(c, 'initdb', ['-D', c.veri, '-U', 'tt_deneme_admin', `--pwfile=${pw}`, '--auth=scram-sha-256', '--encoding=UTF8', '--locale=C']); }
    finally { unlinkSync(pw); }
    writeFileSync(join(c.veri, 'postgresql.auto.conf'), `listen_addresses = '127.0.0.1'\nport = ${c.port}\nmax_connections = 100\n`);
    kaydet(c);
  }
  if (!pgAcik(c)) pgAraci(c, 'pg_ctl', ['-D', c.veri, '-l', join(YER, 'postgres.log'), '-w', 'start']);
  const db = new pg.Client({ host: '127.0.0.1', port: c.port, user: 'tt_deneme_admin', password: c.parola, database: 'postgres', connectionTimeoutMillis: 5000 });
  try {
    await db.connect();
    const sistem = (await db.query('SELECT system_identifier::text AS id FROM pg_control_system()')).rows[0].id;
    if (c.sistem && c.sistem !== sistem) throw new Error('PostgreSQL küme kimliği değişmiş; işlem durduruldu.');
    c.sistem = sistem; kaydet(c);
    if (!(await db.query("SELECT 1 FROM pg_roles WHERE rolname = 'tt_deneme_app'")).rowCount) {
      await db.query(`CREATE ROLE tt_deneme_app LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE PASSWORD '${c.parola}'`);
    }
  } finally { await db.end(); }
  return c;
}
const bekle = (ms) => new Promise((ok) => setTimeout(ok, ms));
async function saglik(c) {
  const portlar = c.webPort ? [c.webPort] : Array.from({ length: 21 }, (_, i) => 8444 + i);
  for (const port of portlar) {
    try {
      const r = await fetch(`http://127.0.0.1:${port}/api/saglik`, { signal: AbortSignal.timeout(400) });
      if (r.ok && (await r.json()).deneme === true) return port;
    } catch { /* henüz hazır değil */ }
  }
  return null;
}
async function baslat() {
  const eski = ayarOku();
  if (eski && surecVar(eski)) {
    const port = await saglik(eski);
    if (port) { console.log(`Deneme zaten açık: http://127.0.0.1:${port}/`); return; }
    throw new Error('Deneme süreci zaten çalışıyor; hazır değilse önce deneme-kapat.cmd ile kapatın.');
  }
  const c = await hazirla();
  c.webPort = await bosPort(8444);
  const fd = openSync(join(YER, 'uygulama.log'), 'a');
  const alt = spawn(process.execPath, [BETIK], { cwd: KOK, env: denemeOrtami(c), windowsHide: true, detached: true, stdio: ['ignore', fd, fd] });
  alt.unref(); closeSync(fd);
  c.pid = alt.pid; kaydet(c);
  console.log('Örnek veriler ve arayüz hazırlanıyor; ilk açılış birkaç dakika sürebilir.');
  for (let i = 0; i < 180; i++) {
    const port = await saglik(c);
    if (port && surecVar(c)) {
      c.webPort = port; kaydet(c);
      console.log(`Hazır: http://127.0.0.1:${port}/\nKullanıcı: deneme.yonetici\nDeneme şifresi: Deneme-Parola-26\nKapatmak için deneme-kapat.cmd dosyasını açın.`);
      return;
    }
    if (i % 10 === 0 && !surecVar(c)) throw new Error('Deneme başlatılamadı. Günlük: .araclar/yerel-deneme/uygulama.log');
    await bekle(1000);
  }
  throw new Error('Başlatma zaman aşımı; deneme-kapat.cmd ile kapatıp günlüğü kontrol edin.');
}
async function durdur() {
  const c = ayarOku();
  if (!c) { console.log('Bu depoda yerel deneme ortamı kurulmamış.'); return; }
  if (surecVar(c)) {
    if (win) execFileSync('taskkill.exe', ['/PID', String(c.pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true });
    else process.kill(c.pid, 'SIGTERM');
  }
  if (pgAcik(c)) pgAraci(c, 'pg_ctl', ['-D', c.veri, '-w', '-m', 'fast', 'stop']);
  delete c.pid; delete c.webPort; kaydet(c);
  console.log('Yerel deneme kapatıldı. Örnek veriler sonraki açılış için korundu.');
}
export async function calis(islem) {
  if (islem === 'baslat') return baslat();
  if (islem === 'durdur') return durdur();
  if (islem === 'durum') {
    const c = ayarOku();
    console.log(c && surecVar(c) ? `Deneme çalışıyor${c.webPort ? `: http://127.0.0.1:${c.webPort}/` : ''}` : 'Deneme kapalı.');
    return;
  }
  throw new Error('İşlem baslat, durdur veya durum olmalı.');
}
if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  try { await calis(process.argv[2] || 'baslat'); }
  catch (e) { console.error(e.message); process.exitCode = 1; }
}
