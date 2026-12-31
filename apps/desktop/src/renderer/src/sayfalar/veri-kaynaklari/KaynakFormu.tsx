/** Veri kaynağı ekleme/düzenleme: tür seç, bağlantıyı gir, dene, kaydet. */
import { useEffect, useState, type ReactNode } from "react";
import { toast } from "sonner";
import { CheckCircle2, FileSpreadsheet, FileText, FolderOpen, Loader2, Table2, XCircle } from "lucide-react";
import type { VeriKaynagi, VeriKaynagiAyar, VeriKaynagiGirdi, VeriKaynagiHedefi, VeriKaynagiOge, VeriKaynagiSurucu, VeriKaynagiTest, VeriKaynagiTuru } from "../../../../shared/api";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { islemIzni } from "@/lib/alan-izin";
import { hataMesaji } from "@/lib/bicim";
import { cn } from "@/lib/utils";
import { useCalisma } from "../../calisma";
import { useSaltOkunur } from "../../uygulama";
import { DosyaIcerigi } from "./DosyaIcerigi";
import { DosyaSecici } from "./DosyaSecici";
import { agYolu, gercekYol, HEDEF, okunanHedef, secimSinifi, siklik, TUR, yolBirlestir, yolBol } from "./ortak";

const TABLO: VeriKaynagiAyar = { sayfa: null, baslikSatiri: 1 };
const BOS_AYAR: Record<VeriKaynagiTuru, VeriKaynagiAyar> = {
  KLASOR: { ...TABLO, gizliSutunlar: [], dosyalar: null }, EXCEL_DOSYA: { ...TABLO, gizliSutunlar: [] },
  HARICI_SQL: { motor: "MSSQL", sunucu: "", port: null, veritabani: "", kullanici: "", windowsYetki: false, ssl: false, sorgu: "" },
  GOOGLE_SHEETS: { url: "", sayfaAdi: null },
  REST_API: { url: "", yetki: "YOK", baslikAdi: null, kullanici: null, yontem: "GET", jsonYolu: null },
  EPOSTA_IMAP: { sunucu: "imap.gmail.com", port: 993, kullanici: "", klasor: "INBOX", gonderen: null, konu: null, desen: null, mod: "EN_YENI", sonGun: 30, ...TABLO },
  SYNOLOGY_DSM: { url: "", kullanici: "", yol: "", desen: null, sslYoksay: false, ...TABLO },
};
const MOTOR: Array<[string, string]> = [["MSSQL", "SQL Server"], ["POSTGRESQL", "PostgreSQL"], ["MYSQL", "MySQL / MariaDB"], ["SQLITE", "SQLite dosyası"], ["MSSQL_MDF", "SQL Server dosyası (.mdf)"], ["ODBC", "Windows ODBC bağlantısı"]];
const SIKLIK = [1, 5, 15, 30, 60, 240, 1440, 0];
const bos = (tur: VeriKaynagiTuru): VeriKaynagiGirdi => ({ ad: "", tur, hedef: tur === "KLASOR" || tur === "SYNOLOGY_DSM" ? null : "excel", klasor: "", desen: "*", firmaId: null, aciklama: null, aktif: true, siklikDk: tur === "KLASOR" || tur === "EXCEL_DOSYA" ? 1 : 5, ayar: { ...BOS_AYAR[tur] } });

function Alan({ ad, not, genis, children }: { ad: string; not?: ReactNode; genis?: boolean; children: ReactNode }) {
  return <label className={cn("block space-y-1 text-xs", genis && "sm:col-span-2")}><span>{ad}</span>{children}{not && <span className="block text-muted-foreground">{not}</span>}</label>;
}

export function KaynakFormu({ duzenlenen, kok, kapat, kaydedildi }: { duzenlenen: VeriKaynagi | null; kok: string | null; kapat: () => void; kaydedildi: (id: number) => void }) {
  const { firmalar } = useCalisma();
  const yazabilir = !useSaltOkunur() && islemIzni("kaynak.yaz");
  const [g, setG] = useState<VeriKaynagiGirdi | null>(null);
  const [gizliVar, setGizliVar] = useState(false);
  const [test, setTest] = useState<VeriKaynagiTest | null>(null);
  const [liste, setListe] = useState<{ yol: string; ogeler: VeriKaynagiOge[] } | null>(null);
  const [mesgul, setMesgul] = useState<"" | "test" | "liste" | "kaydet">("");
  const [suruculer, setSuruculer] = useState<VeriKaynagiSurucu[]>([]);
  const [secici, setSecici] = useState(false);
  const [tetik, setTetik] = useState(0);
  const id = duzenlenen?.id;

  useEffect(() => { window.api["vk:suruculer"]().then(setSuruculer, () => undefined); }, []);   // bulunamazsa yol elle yazılır

  useEffect(() => {
    if (!duzenlenen) return;
    const { ad, tur, hedef, klasor, desen, firmaId, aciklama, aktif, siklikDk } = duzenlenen;
    window.api["vk:ayar"](duzenlenen.id).then((r) => { setGizliVar(r.gizliVar); setG({ ad, tur, hedef, klasor, desen, firmaId, aciklama, aktif, siklikDk, ayar: { ...BOS_AYAR[tur], ...(tur === "KLASOR" ? { dosyalar: null } : {}), ...r.ayar } }); }, (e) => { toast.error(hataMesaji(e)); kapat(); });
  }, [duzenlenen]); // eslint-disable-line react-hooks/exhaustive-deps -- kaynak açılınca bir kez

  const deg = (p: Partial<VeriKaynagiGirdi>) => { setTest(null); setG((x) => x && { ...x, ...p }); };
  const ayar = (p: VeriKaynagiAyar) => { setTest(null); setG((x) => x && { ...x, ayar: { ...x.ayar, ...p } }); };
  const gonderilecek = (): VeriKaynagiGirdi => ({ ...g!, gizli: g!.gizli || null });
  const is = async (ad: typeof mesgul, f: () => Promise<void>) => { setMesgul(ad); try { await f(); } catch (e) { toast.error(hataMesaji(e)); } finally { setMesgul(""); } };
  const dene = () => is("test", async () => setTest(await window.api["vk:test"](gonderilecek(), id)));
  const kaydet = () => is("kaydet", async () => kaydedildi(await window.api["vk:kaydet"](gonderilecek(), id)));
  const listele = (yol = "") => is("liste", async () => {
    const sql = g!.tur === "HARICI_SQL";
    // Tablo/klasör listesi için sorgu ve yol henüz yazılmamış olabilir
    const girdi = { ...gonderilecek(), ad: g!.ad || "Yeni kaynak", ayar: { ...g!.ayar, ...(sql ? { sorgu: g!.ayar.sorgu || "SELECT 1" } : { yol: g!.ayar.yol || "/" }) } };
    setListe({ yol, ogeler: await window.api["vk:gozat"](yol, girdi, id) });
  });
  const sec = (o: VeriKaynagiOge) => {
    if (g!.tur === "HARICI_SQL") {
      if (g!.ayar.motor === "SQLITE" && /\.(db|sqlite)$/i.test(o.yol)) ayar({ veritabani: o.yol });
      else { const m = g!.ayar.motor as string, t = o.yol.split(".").map((x) => (m === "MYSQL" ? `\`${x}\`` : m === "POSTGRESQL" || m === "SQLITE" ? `"${x}"` : `[${x}]`)).join("."); ayar({ sorgu: `SELECT * FROM ${t}` }); }
      return setListe(null);
    }
    ayar({ yol: o.yol });
    if (o.klasor) void listele(o.yol); else setListe(null);
  };

  const metin = (k: string, ek: { yer?: string; zorunlu?: boolean } = {}) => <Input value={String(g!.ayar[k] ?? "")} required={ek.zorunlu} placeholder={ek.yer} onChange={(e) => ayar({ [k]: e.target.value || (ek.zorunlu ? "" : null) })} />;
  const sayiAlani = (k: string, yer?: string) => <Input type="number" min={0} value={g!.ayar[k] === null || g!.ayar[k] === undefined ? "" : String(g!.ayar[k])} placeholder={yer} onChange={(e) => ayar({ [k]: e.target.value === "" ? null : Number(e.target.value) })} />;
  const kutu = (k: string, ad: string) => <label className="flex items-center gap-2 text-xs"><input type="checkbox" checked={!!g!.ayar[k]} onChange={(e) => ayar({ [k]: e.target.checked })} /> {ad}</label>;
  const parola = (ad: string, not?: string) => <Alan ad={ad} not={not}><Input type="password" autoComplete="new-password" value={g!.gizli ?? ""} placeholder={gizliVar ? "Kayıtlı, değiştirmek için yazın" : ""} onChange={(e) => deg({ gizli: e.target.value })} /></Alan>;
  const secButonu = (ad: string, yol = "") => <Button type="button" size="sm" variant="outline" disabled={!!mesgul} onClick={() => void listele(yol)}>{mesgul === "liste" ? <Loader2 className="animate-spin" /> : <FolderOpen />} {ad}</Button>;
  const sayfaAlanlari = (not = "Boşsa ilk sayfa") => <><Alan ad="Sayfa adı" not={not}>{metin("sayfa")}</Alan><Alan ad="Başlık satırı">{sayiAlani("baslikSatiri", "1")}</Alan></>;

  const yolYaz = (y: string) => {   // başka dosyanın sayfa ve sütun seçimi yeni dosyaya taşınmaz
    const [klasor, ad] = g!.tur === "KLASOR" ? [y, g!.desen] : yolBol(y);
    if (klasor === g!.klasor && ad === g!.desen) return;
    deg({ klasor, desen: ad, ayar: { ...g!.ayar, sayfa: null, gizliSutunlar: [], ...(Array.isArray(g!.ayar.dosyalar) ? { dosyalar: [] } : {}) } });
  };
  const dosyaYolu = !g ? "" : g.tur === "KLASOR" ? g.klasor ?? "" : yolBirlestir(g.klasor, g.desen === "*" ? "" : g.desen);

  return (
    <Dialog open onOpenChange={(a) => { if (!a) kapat(); }}>
      <DialogContent className="max-h-[90vh] overflow-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{id ? "Kaynağı düzenle" : g ? `Yeni kaynak: ${TUR[g.tur].ad}` : "Nereye bağlanalım?"}</DialogTitle>
          <DialogDescription>{g ? "Bağlantıyı deneyin, sonra kaydedin. Kaydedince sunucu veriyi kendiliğinden çekmeye başlar." : "Bağlanacağınız yeri seçin."}</DialogDescription>
        </DialogHeader>

        {!g ? (duzenlenen ? <Loader2 className="mx-auto animate-spin" /> : (
          <div className="grid gap-2 sm:grid-cols-2">
            {(Object.keys(TUR) as VeriKaynagiTuru[]).map((t) => { const T = TUR[t]; return (
              <button key={t} type="button" onClick={() => setG(bos(t))} className="flex items-center gap-3 rounded border p-3 text-left hover:border-primary hover:bg-muted/50">
                <T.ikon className="size-5 shrink-0 text-primary" /><span><span className="block text-sm font-medium">{T.ad}</span><span className="block text-xs text-muted-foreground">{T.aciklama}</span></span>
              </button>); })}
          </div>
        )) : (
          <form className="grid gap-3 sm:grid-cols-2" onSubmit={(e) => { e.preventDefault(); void kaydet(); }}>
            <Alan ad="Ad" genis><Input required autoFocus minLength={2} value={g.ad} placeholder="Aylık PDKS" onChange={(e) => deg({ ad: e.target.value })} /></Alan>
            <Alan ad="Açılacağı ekran" genis><select className={secimSinifi} value={g.hedef ?? ""} onChange={(e) => deg({ hedef: (e.target.value || null) as VeriKaynagiHedefi | null })}><option value="">Genel (tüm ekranlarda seçilir — PDF, Excel, CSV…)</option>{Object.entries(HEDEF).map(([k, h]) => <option key={k} value={k}>{h.ad} ({h.aciklama})</option>)}</select></Alan>

            {(g.tur === "KLASOR" || g.tur === "EXCEL_DOSYA") && <>
              <Alan genis ad={g.tur === "KLASOR" ? "Klasör" : "Dosya"} not={<>Sunucu PC'deyse tam yolu yazın ya da Seç ile bulun. Başka bir bilgisayardaysa klasör orada paylaşılmış olmalı; adresi şöyle yazılır: <span className="font-mono">\\bilgisayar\paylasim</span></>}>
                <div className="flex gap-1">
                  <Input required value={dosyaYolu} placeholder={g.tur === "KLASOR" ? "D:\\Raporlar ya da \\\\ofis-pc\\ortak" : "D:\\Raporlar\\puantaj.xlsx ya da \\\\ofis-pc\\ortak\\puantaj.xlsx"}
                    onChange={(e) => yolYaz(e.target.value)}
                    onBlur={(e) => { const y = gercekYol(e.target.value, suruculer); if (y !== e.target.value) yolYaz(y); if (!agYolu(y) || !g.ayar.kullanici) setTetik((n) => n + 1); }} />
                  <Button type="button" size="sm" variant="outline" onClick={() => setSecici(true)}><FolderOpen /> Seç</Button>
                </div></Alan>
              {agYolu(g.klasor) && <>
                <Alan ad="O bilgisayarın ya da NAS'ın kullanıcı adı" not="Örnek: OFIS-PC\ayse. Paylaşım herkese açıksa boş bırakın.">{metin("kullanici")}</Alan>
                {!!g.ayar.kullanici && parola("Ağ parolası", "Şifreli saklanır, ekranda bir daha görünmez")}
              </>}
              {g.tur === "KLASOR" && !Array.isArray(g.ayar.dosyalar) && <Alan genis ad="Dosya deseni" not="* hepsi demektir (ör. *.pdf ya da puantaj*.xlsx). Genel kaynakta PDF, resim, Excel, CSV, XML vb.; SGK Raporlu Günler'de PDF ve resim; Belge Okuyucu'da belge ve tablolar; Excel/PDKS/Zirve hedeflerinde yalnız tablo dosyaları okunur."><Input required value={g.desen} onChange={(e) => deg({ desen: e.target.value })} /></Alan>}
              <DosyaIcerigi girdi={g} id={id} tetik={tetik} ayar={ayar} />
            </>}

            {g.tur === "HARICI_SQL" && <>
              <Alan ad="Veritabanı türü"><select className={secimSinifi} value={String(g.ayar.motor)} onChange={(e) => ayar({ motor: e.target.value, ssl: false, windowsYetki: false })}>{MOTOR.map(([k, a]) => <option key={k} value={k}>{a}</option>)}</select></Alan>
              {["MSSQL", "POSTGRESQL", "MYSQL"].includes(String(g.ayar.motor)) && <>
                <Alan ad="Sunucu adresi">{metin("sunucu", { yer: "192.168.1.50", zorunlu: true })}</Alan>
                <Alan ad="Port" not="Boşsa varsayılan">{sayiAlani("port")}</Alan>
              </>}
              {g.ayar.motor === "ODBC"
                ? <Alan ad="ODBC bağlantı adı (DSN)">{metin("dsn", { zorunlu: true })}</Alan>
                : ["SQLITE", "MSSQL_MDF"].includes(String(g.ayar.motor))
                  ? <Alan ad="Dosya" not={g.ayar.motor === "SQLITE" ? "Sunucu PC'deki tam yol" : <>Sunucudaki <span className="font-mono">{kok}</span> altında</>}>{metin("veritabani", { yer: g.ayar.motor === "SQLITE" ? "D:\\Veri\\satis.db" : "Veritabani/satis.mdf", zorunlu: true })}</Alan>
                  : <Alan ad="Veritabanı adı">{metin("veritabani", { zorunlu: true })}</Alan>}
              {!["SQLITE", "MSSQL_MDF"].includes(String(g.ayar.motor)) && !g.ayar.windowsYetki && <><Alan ad="Kullanıcı adı" not="Yalnız okuma yetkili bir kullanıcı önerilir">{metin("kullanici")}</Alan>{parola("Parola")}</>}
              <div className="flex flex-wrap items-center gap-4 sm:col-span-2">
                {["MSSQL", "ODBC"].includes(String(g.ayar.motor)) && kutu("windowsYetki", "Windows oturumuyla bağlan")}
                {["MSSQL", "POSTGRESQL", "MYSQL"].includes(String(g.ayar.motor)) && kutu("ssl", "Şifreli bağlantı zorunlu (SSL)")}
              </div>
              <Alan genis ad="Çekilecek veri (SELECT sorgusu)" not="Yalnız okuma yapılır; değiştiren komutlar reddedilir. En çok 20.000 satır."><Textarea required rows={4} className="font-mono text-xs" value={String(g.ayar.sorgu ?? "")} onChange={(e) => ayar({ sorgu: e.target.value })} /></Alan>
              <div className="sm:col-span-2">{secButonu("Tabloları listele")}</div>
            </>}

            {g.tur === "GOOGLE_SHEETS" && <>
              <Alan genis ad="Google Sheets bağlantısı" not={'Tablonun paylaşımı "Bağlantıya sahip olan herkes görüntüleyebilir" olmalı. Kişisel veri içeren tablolar için uygun değildir.'}>{metin("url", { yer: "https://docs.google.com/spreadsheets/d/...", zorunlu: true })}</Alan>
              <Alan ad="Sayfa adı" not="Boşsa bağlantıdaki sayfa">{metin("sayfaAdi")}</Alan>
            </>}

            {g.tur === "REST_API" && <>
              <Alan genis ad="Adres">{metin("url", { yer: "https://", zorunlu: true })}</Alan>
              <Alan ad="Giriş biçimi"><select className={secimSinifi} value={String(g.ayar.yetki)} onChange={(e) => ayar({ yetki: e.target.value })}><option value="YOK">Giriş istemiyor</option><option value="API_KEY">API anahtarı</option><option value="BEARER">Bearer belirteci</option><option value="BASIC">Kullanıcı adı ve parola</option></select></Alan>
              {g.ayar.yetki === "API_KEY" && <Alan ad="Anahtarın başlık adı">{metin("baslikAdi", { yer: "X-API-Key" })}</Alan>}
              {g.ayar.yetki === "BASIC" && <Alan ad="Kullanıcı adı">{metin("kullanici")}</Alan>}
              {g.ayar.yetki !== "YOK" && parola(g.ayar.yetki === "BASIC" ? "Parola" : "Anahtar")}
              <Alan ad="Verinin yeri" not="Boşsa kendisi bulur. Örnek: data.kayitlar">{metin("jsonYolu")}</Alan>
            </>}

            {g.tur === "EPOSTA_IMAP" && <>
              <Alan ad="E-posta adresi">{metin("kullanici", { yer: "ik@sirket.com", zorunlu: true })}</Alan>
              {parola("Uygulama şifresi", "Gmail'de hesap parolası değil, 16 haneli uygulama şifresi")}
              <Alan ad="IMAP sunucusu">{metin("sunucu", { zorunlu: true })}</Alan>
              <Alan ad="Port">{sayiAlani("port", "993")}</Alan>
              <Alan ad="Gönderen" not="İçinde geçen yeterli">{metin("gonderen")}</Alan>
              <Alan ad="Konu" not="İçinde geçen yeterli">{metin("konu")}</Alan>
              <Alan ad="Ek dosya deseni">{metin("desen", { yer: "*.xlsx" })}</Alan>
              <Alan ad="Posta klasörü">{metin("klasor")}</Alan>
              <Alan ad="Hangi postalar"><select className={secimSinifi} value={String(g.ayar.mod)} onChange={(e) => ayar({ mod: e.target.value })}><option value="EN_YENI">Yalnız en yenisi</option><option value="TUMU">Uyan bütün postalar birleşik</option></select></Alan>
              <Alan ad="Son kaç gün" not="0: hepsi">{sayiAlani("sonGun")}</Alan>
              {sayfaAlanlari()}
            </>}

            {g.tur === "SYNOLOGY_DSM" && <>
              <Alan genis ad="NAS adresi ya da QuickConnect adı">{metin("url", { yer: "https://192.168.1.50:5001", zorunlu: true })}</Alan>
              <Alan ad="Kullanıcı adı" not="İki adımlı girişi olmayan, yalnız okuma yetkili bir kullanıcı açın">{metin("kullanici", { zorunlu: true })}</Alan>
              {parola("Parola")}
              <Alan ad="Klasör ya da dosya"><div className="flex gap-1">{metin("yol", { yer: "/ortak/raporlar", zorunlu: true })}{secButonu("Seç")}</div></Alan>
              <Alan ad="Dosya deseni">{metin("desen", { yer: "* (ör. *.pdf ya da *.xlsx)" })}</Alan>
              {okunanHedef(g.hedef)
                ? <p className="text-xs text-muted-foreground sm:col-span-2">Klasördeki yeni {g.hedef === "belge" ? "belgeler" : "PDF/resimler"} sunucu tarafından artımlı okunur.</p>
                : sayfaAlanlari(g.hedef === null ? "Yalnız Excel/CSV için; PDF'te boş bırakın" : "Boşsa ilk sayfa")}
              <div className="sm:col-span-2">{kutu("sslYoksay", "NAS'ın kendi sertifikasını kabul et (yalnız şirket içi ağda)")}</div>
            </>}

            {secici && <DosyaSecici girdi={g} id={id} gizliVar={gizliVar} suruculer={suruculer} kapat={() => setSecici(false)} sec={(y) => { yolYaz(y); setSecici(false); setTetik((n) => n + 1); }}
              klasorSec={(y) => {   // SGK raporları klasörden okunur: "tek dosya" türünde bile klasör seçilince tür klasöre döner
                if (g.tur === "KLASOR") yolYaz(y);
                else setG((x) => x && { ...x, tur: "KLASOR", klasor: y, desen: "*", ayar: { ...BOS_AYAR.KLASOR, kullanici: x.ayar.kullanici ?? null, dosyalar: null } });
                setTest(null); setSecici(false); setTetik((n) => n + 1);
              }}
              degistir={(p) => { if (p.gizli !== undefined) deg({ gizli: p.gizli }); if (p.kullanici !== undefined) ayar({ kullanici: p.kullanici }); }} />}
            {liste && (
              <div className="rounded border sm:col-span-2">
                <div className="flex items-center justify-between border-b px-2 py-1 text-xs text-muted-foreground"><span className="font-mono">{liste.yol || (g.tur === "HARICI_SQL" ? "Tablolar" : "/")}</span>
                  <span>
                    {g.tur === "SYNOLOGY_DSM" && liste.yol && <Button type="button" size="sm" variant="outline" onClick={() => { ayar({ yol: liste.yol }); setListe(null); }}>Bu klasörü seç</Button>}
                    {liste.yol && <Button type="button" size="sm" variant="ghost" onClick={() => void listele(liste.yol.split("/").slice(0, -1).join("/"))}>Üst klasör</Button>}
                    <Button type="button" size="sm" variant="ghost" onClick={() => setListe(null)}>Kapat</Button>
                  </span></div>
                <div className="max-h-44 overflow-auto p-1">
                  {liste.ogeler.map((o) => {
                    const I = o.klasor ? FolderOpen : g.tur === "HARICI_SQL" ? Table2 : /\.(xlsx|xlsm|xlsb|xls|ods|csv|tsv)$/i.test(o.ad) ? FileSpreadsheet : FileText;
                    return <button key={o.yol} type="button" onClick={() => sec(o)} className="flex w-full items-center gap-2 rounded px-2 py-1 text-left text-sm hover:bg-muted"><I className="size-4 text-muted-foreground" />{o.ad}</button>;
                  })}
                  {!liste.ogeler.length && <p className="p-2 text-xs text-muted-foreground">Burada bir şey yok.</p>}
                </div>
              </div>
            )}

            <hr className="sm:col-span-2" />
            <Alan ad="Veri ne sıklıkla çekilsin"><select className={secimSinifi} value={g.siklikDk} onChange={(e) => deg({ siklikDk: Number(e.target.value) })}>{[...new Set([...SIKLIK, g.siklikDk])].map((d) => <option key={d} value={d}>{siklik(d)}</option>)}</select></Alan>
            <Alan ad="Firma"><select className={secimSinifi} value={g.firmaId ?? ""} onChange={(e) => deg({ firmaId: e.target.value ? Number(e.target.value) : null })}><option value="">Üst çubukta seçili olan</option>{firmalar.map((f) => <option key={f.id} value={f.id}>{f.unvan}</option>)}</select></Alan>
            <Alan genis ad="Açıklama"><Input value={g.aciklama ?? ""} onChange={(e) => deg({ aciklama: e.target.value || null })} /></Alan>
            <label className="flex items-center gap-2 text-xs sm:col-span-2"><input type="checkbox" checked={g.aktif} onChange={(e) => deg({ aktif: e.target.checked })} /> Bağlantı açık olsun</label>

            {test && (
              <div role="status" className={cn("flex items-start gap-2 rounded border p-2 text-xs sm:col-span-2", test.tamam ? "border-emerald-300 bg-emerald-50 text-emerald-900 dark:border-emerald-900 dark:bg-emerald-950 dark:text-emerald-200" : "border-rose-300 bg-rose-50 text-rose-900 dark:border-rose-900 dark:bg-rose-950 dark:text-rose-200")}>
                {test.tamam ? <CheckCircle2 className="size-4 shrink-0" /> : <XCircle className="size-4 shrink-0" />}
                <span className="min-w-0 break-words">{test.tamam ? <><b>Bağlandı.</b> {test.sutunlar.length ? `${test.satir.toLocaleString("tr-TR")} satır, ${test.sutunlar.length} sütun: ${test.sutunlar.slice(0, 8).join(", ")}${test.sutunlar.length > 8 ? "…" : ""}` : test.mesaj}</> : <><b>Bağlanamadı.</b> {test.mesaj}</>}</span>
              </div>
            )}
            <div className="flex justify-end gap-2 sm:col-span-2">
              <Button type="button" size="sm" variant="ghost" onClick={kapat}>Vazgeç</Button>
              <Button type="button" size="sm" variant="outline" disabled={!!mesgul || !yazabilir} onClick={() => void dene()}>{mesgul === "test" && <Loader2 className="animate-spin" />} Bağlantıyı dene</Button>
              <Button size="sm" disabled={!!mesgul || !yazabilir}>{mesgul === "kaydet" && <Loader2 className="animate-spin" />} Kaydet ve bağlan</Button>
            </div>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}
