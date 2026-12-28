import { useEffect, useState, type FormEvent, type KeyboardEvent, type ReactNode } from "react";
import {
  AlertCircle, ArrowRight, Calculator, Check, Clock, Eye, EyeOff, Loader2, Lock, Moon, ShieldCheck, Sun, User, Users,
} from "lucide-react";
import yatayKoyu from "@/assets/logo/tt-persis-yatay-koyu.svg";
import { Logo } from "@/components/Logo";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { temaDegistir, useTema } from "@/lib/tema";
import { cn } from "@/lib/utils";
import { SunucuHatasi, istek } from "./api-istemci";

interface SaglikBilgisi {
  durum?: string;
  surum?: string;
  sema?: number;
  deneme?: boolean;
}

const hataMetni = (e: unknown): string => {
  if (e instanceof SunucuHatasi) {
    if (e.kod === "kimlik-hatali") return "Kullanıcı adı veya parola hatalı. Art arda 5 hatalı denemede hesap 15 dakika kilitlenir.";
    if (e.kod === "cok-fazla-deneme") return "Çok fazla başarısız deneme yapıldı. Lütfen biraz bekleyip tekrar deneyin.";
  }
  return e instanceof Error ? e.message : "Bir hata oluştu.";
};

const turkceTarih = (): string => {
  try {
    const simdi = new Date();
    const tarih = new Intl.DateTimeFormat("tr-TR", {
      timeZone: "Europe/Istanbul",
      day: "numeric",
      month: "long",
      year: "numeric",
    }).format(simdi);
    const gun = new Intl.DateTimeFormat("tr-TR", {
      timeZone: "Europe/Istanbul",
      weekday: "long",
    }).format(simdi);
    return `${tarih} · ${gun.charAt(0).toLocaleUpperCase("tr-TR")}${gun.slice(1)}`;
  } catch {
    return "";
  }
};

const OZELLIKLER = [
  { ikon: Calculator, baslik: "Bordro & SGK Motoru", aciklama: "Net/brüt hesap, teşvik ve beyanname çıktıları" },
  { ikon: Clock, baslik: "Puantaj & PDKS", aciklama: "Mesai, izin, avans ve norm kadro takibi" },
  { ikon: Users, baslik: "Personel & Özlük", aciklama: "Çok firmalı sicil, belgeler ve organizasyon" },
  { ikon: ShieldCheck, baslik: "Yetki & Denetim", aciklama: "Rol bazlı erişim, şifreli oturum ve denetim izi" },
] as const;

export function GirisFormu({ bitti }: { bitti: () => void }) {
  const [kullaniciAdi, setKullaniciAdi] = useState("");
  const [parola, setParola] = useState("");
  const [parolaGoster, setParolaGoster] = useState(false);
  const [capsAcik, setCapsAcik] = useState(false);
  const [hata, setHata] = useState<string | null>(null);
  const [mesgul, setMesgul] = useState(false);

  const tusKontrol = (e: KeyboardEvent<HTMLInputElement>) => {
    setCapsAcik(e.getModifierState("CapsLock"));
  };

  async function gonder(e: FormEvent) {
    e.preventDefault();
    setHata(null);
    setMesgul(true);
    try {
      await istek("POST", "/api/oturum", { kullaniciAdi, parola });
      bitti();
    } catch (x) {
      setHata(hataMetni(x));
    } finally {
      setMesgul(false);
    }
  }

  return (
    <GirisKabugu
      ustEtiket="TT PERSİS"
      baslik="Hoş geldiniz"
      altyazi="Devam etmek için kurumsal hesabınızla giriş yapın."
      altNot={
        <div className="flex items-center gap-2 text-xs text-muted-foreground">
          <ShieldCheck className="size-3.5 shrink-0 text-primary/80" />
          <span>Art arda 5 hatalı denemede hesap 15 dakika kilitlenir.</span>
        </div>
      }
    >
      <form onSubmit={gonder} className="space-y-4">
        <div className="space-y-1.5">
          <Label htmlFor="ka" className="text-xs font-medium text-foreground/90">Kullanıcı adı</Label>
          <div className="relative">
            <User className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              id="ka"
              autoComplete="username"
              autoCapitalize="none"
              autoFocus
              placeholder="ornek.kullanici"
              className="h-10 pl-9"
              value={kullaniciAdi}
              onChange={(e) => setKullaniciAdi(e.target.value)}
            />
          </div>
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="pa" className="text-xs font-medium text-foreground/90">Parola</Label>
          <div className="relative">
            <Lock className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              id="pa"
              type={parolaGoster ? "text" : "password"}
              autoComplete="current-password"
              placeholder="••••••••••••"
              className="h-10 pr-10 pl-9"
              value={parola}
              onKeyDown={tusKontrol}
              onKeyUp={tusKontrol}
              onChange={(e) => setParola(e.target.value)}
            />
            <button
              type="button"
              onClick={() => setParolaGoster((g) => !g)}
              aria-label={parolaGoster ? "Parolayı gizle" : "Parolayı göster"}
              className="absolute top-1/2 right-2.5 -translate-y-1/2 rounded p-1 text-muted-foreground transition-colors hover:text-foreground"
            >
              {parolaGoster ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
            </button>
          </div>
          {capsAcik && (
            <p className="text-xs text-amber-700 dark:text-amber-400">Caps Lock açık görünüyor.</p>
          )}
        </div>

        {hata && (
          <div role="alert" className="flex items-start gap-2 rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2.5 text-xs text-destructive">
            <AlertCircle className="mt-0.5 size-4 shrink-0" />
            <span>{hata}</span>
          </div>
        )}

        <Button
          type="submit"
          className="h-10 w-full font-medium shadow-sm"
          disabled={mesgul || !kullaniciAdi.trim() || !parola}
        >
          {mesgul ? (
            <><Loader2 className="size-4 animate-spin" /> Giriş yapılıyor…</>
          ) : (
            <>Giriş yap <ArrowRight className="size-4" /></>
          )}
        </Button>
      </form>
    </GirisKabugu>
  );
}

export function ParolaDegistir({ bitti }: { bitti: () => void }) {
  const [eski, setEski] = useState("");
  const [yeni, setYeni] = useState("");
  const [tekrar, setTekrar] = useState("");
  const [eskiGoster, setEskiGoster] = useState(false);
  const [yeniGoster, setYeniGoster] = useState(false);
  const [tekrarGoster, setTekrarGoster] = useState(false);
  const [hata, setHata] = useState<string | null>(null);
  const [mesgul, setMesgul] = useState(false);

  const kurallar = [
    { etiket: "En az 12 karakter", gecti: yeni.length >= 12 },
    { etiket: "En az bir harf ve bir rakam", gecti: /[a-zA-ZçğıöşüÇĞİÖŞÜ]/.test(yeni) && /[0-9]/.test(yeni) },
    { etiket: "Eski paroladan farklı", gecti: eski.length > 0 && yeni.length > 0 && yeni !== eski },
    { etiket: "Yeni parolalar eşleşiyor", gecti: yeni.length > 0 && tekrar.length > 0 && yeni === tekrar },
  ];
  const tumKurallarTamam = eski.length > 0 && kurallar.every((k) => k.gecti);

  async function gonder(e: FormEvent) {
    e.preventDefault();
    setHata(null);
    if (yeni !== tekrar) return setHata("Yeni parolalar birbiriyle eşleşmiyor.");
    setMesgul(true);
    try {
      await istek("POST", "/api/ben/parola", { eski, yeni });
      bitti();
    } catch (x) {
      setHata(hataMetni(x));
    } finally {
      setMesgul(false);
    }
  }

  return (
    <GirisKabugu
      ustEtiket="GÜVENLİK ADIMI"
      baslik="Parolanızı güncelleyin"
      altyazi="İlk girişte veya sıfırlama sonrasında yeni bir parola belirlemeniz gerekir."
    >
      <form onSubmit={gonder} className="space-y-4">
        <ParolaAlani
          id="eski"
          etiket="Geçici / eski parola"
          autoComplete="current-password"
          deger={eski}
          degisti={setEski}
          goster={eskiGoster}
          gosterDegisti={() => setEskiGoster((g) => !g)}
        />
        <ParolaAlani
          id="yeni"
          etiket="Yeni parola"
          autoComplete="new-password"
          deger={yeni}
          degisti={setYeni}
          goster={yeniGoster}
          gosterDegisti={() => setYeniGoster((g) => !g)}
        />
        <ParolaAlani
          id="tek"
          etiket="Yeni parola (tekrar)"
          autoComplete="new-password"
          deger={tekrar}
          degisti={setTekrar}
          goster={tekrarGoster}
          gosterDegisti={() => setTekrarGoster((g) => !g)}
        />

        <ul className="space-y-1.5 rounded-lg border border-border/80 bg-muted/40 p-3 text-xs">
          {kurallar.map((k) => (
            <li key={k.etiket} className={cn("flex items-center gap-2 transition-colors", k.gecti ? "text-emerald-700 dark:text-emerald-400" : "text-muted-foreground")}>
              <span className={cn(
                "flex size-4 shrink-0 items-center justify-center rounded-full border",
                k.gecti ? "border-emerald-600/40 bg-emerald-600/15" : "border-border bg-card",
              )}>
                {k.gecti && <Check className="size-2.5" />}
              </span>
              <span>{k.etiket}</span>
            </li>
          ))}
        </ul>

        {hata && (
          <div role="alert" className="flex items-start gap-2 rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2.5 text-xs text-destructive">
            <AlertCircle className="mt-0.5 size-4 shrink-0" />
            <span>{hata}</span>
          </div>
        )}

        <Button type="submit" className="h-10 w-full font-medium shadow-sm" disabled={mesgul || !tumKurallarTamam}>
          {mesgul ? (
            <><Loader2 className="size-4 animate-spin" /> Kaydediliyor…</>
          ) : (
            <>Parolayı kaydet ve devam et <ArrowRight className="size-4" /></>
          )}
        </Button>
      </form>
    </GirisKabugu>
  );
}

function ParolaAlani({
  id, etiket, autoComplete, deger, degisti, goster, gosterDegisti,
}: {
  id: string;
  etiket: string;
  autoComplete: string;
  deger: string;
  degisti: (v: string) => void;
  goster: boolean;
  gosterDegisti: () => void;
}) {
  return (
    <div className="space-y-1.5">
      <Label htmlFor={id} className="text-xs font-medium text-foreground/90">{etiket}</Label>
      <div className="relative">
        <Lock className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
        <Input
          id={id}
          type={goster ? "text" : "password"}
          autoComplete={autoComplete}
          placeholder="••••••••••••"
          className="h-10 pr-10 pl-9"
          value={deger}
          onChange={(e) => degisti(e.target.value)}
        />
        <button
          type="button"
          onClick={gosterDegisti}
          aria-label={goster ? "Parolayı gizle" : "Parolayı göster"}
          className="absolute top-1/2 right-2.5 -translate-y-1/2 rounded p-1 text-muted-foreground transition-colors hover:text-foreground"
        >
          {goster ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
        </button>
      </div>
    </div>
  );
}

function GirisKabugu({
  ustEtiket, baslik, altyazi, altNot, children,
}: {
  ustEtiket: string;
  baslik: string;
  altyazi: string;
  altNot?: ReactNode;
  children: ReactNode;
}) {
  const tema = useTema();
  const [saglik, setSaglik] = useState<SaglikBilgisi | null>(null);
  const tarih = turkceTarih();

  useEffect(() => {
    void fetch("/api/saglik")
      .then((r) => r.json())
      .then((j: SaglikBilgisi) => setSaglik(j), () => undefined);
  }, []);

  const sunucuHazir = saglik?.durum === "ok";
  const surumMetni = saglik?.surum ? `v${saglik.surum}` : "";

  return (
    <div className="grid min-h-full w-full bg-background lg:grid-cols-[1.15fr_1fr]">
      {/* Sol kurumsal marka paneli */}
      <aside className="relative hidden flex-col justify-between overflow-hidden bg-[#171614] p-10 text-[#f0ede8] lg:flex xl:p-14">
        {/* İnce mimari ızgara dokusu */}
        <div
          aria-hidden
          className="pointer-events-none absolute inset-0 opacity-[0.06]"
          style={{
            backgroundImage: "linear-gradient(to right, #f0ede8 1px, transparent 1px), linear-gradient(to bottom, #f0ede8 1px, transparent 1px)",
            backgroundSize: "48px 48px",
          }}
        />
        {/* Sıcak mercan radyal ışık */}
        <div
          aria-hidden
          className="pointer-events-none absolute -top-28 -right-24 h-96 w-96 rounded-full opacity-25 blur-3xl"
          style={{ background: "radial-gradient(circle, #f47d5c 0%, transparent 70%)" }}
        />
        <div
          aria-hidden
          className="pointer-events-none absolute -bottom-32 -left-24 h-80 w-80 rounded-full opacity-15 blur-3xl"
          style={{ background: "radial-gradient(circle, #a8381f 0%, transparent 70%)" }}
        />

        {/* Üst şerit */}
        <div className="relative z-10 flex items-center justify-between gap-4">
          <img src={yatayKoyu} alt="TT Persis" className="h-9 w-auto" draggable={false} />
          <span className={cn(
            "inline-flex items-center gap-2 rounded-full border px-3 py-1 font-mono text-[11px]",
            saglik?.deneme
              ? "border-amber-400/35 bg-amber-500/15 text-amber-200"
              : sunucuHazir
                ? "border-emerald-400/25 bg-emerald-500/10 text-emerald-200"
                : "border-white/10 bg-white/5 text-[#b7b3ac]",
          )}>
            <span className={cn(
              "size-1.5 rounded-full",
              saglik?.deneme ? "bg-amber-400" : sunucuHazir ? "bg-emerald-400" : "bg-[#8a857d]",
            )} />
            {saglik?.deneme ? "Deneme ortamı" : sunucuHazir ? `Sunucu hazır${surumMetni ? ` · ${surumMetni}` : ""}` : "Bağlantı kontrol ediliyor"}
          </span>
        </div>

        {/* Orta bölüm */}
        <div className="relative z-10 my-10 max-w-xl">
          <div className="mb-3 font-mono text-[11px] font-medium tracking-[0.18em] text-[#f47d5c] uppercase">
            İnsan Kaynakları &amp; Bordro Platformu
          </div>
          <h1 className="text-4xl font-semibold tracking-tight text-[#fbf9f5] xl:text-5xl">
            TT Persis
          </h1>
          <p className="mt-4 text-base leading-relaxed text-[#b7b3ac]">
            Tüm insan kaynakları, puantaj, özlük ve bordro süreçleriniz tek güvenli merkezde.
          </p>

          <div className="mt-9 grid grid-cols-2 gap-3.5">
            {OZELLIKLER.map((o) => (
              <div
                key={o.baslik}
                className="rounded-xl border border-white/10 bg-white/[0.035] p-4 backdrop-blur-sm transition-colors hover:border-[#f47d5c]/35 hover:bg-white/[0.055]"
              >
                <div className="mb-2.5 flex size-8 items-center justify-center rounded-lg border border-[#f47d5c]/25 bg-[#f47d5c]/12 text-[#f47d5c]">
                  <o.ikon className="size-4" />
                </div>
                <div className="text-sm font-medium text-[#fbf9f5]">{o.baslik}</div>
                <div className="mt-1 text-xs leading-relaxed text-[#9e9a93]">{o.aciklama}</div>
              </div>
            ))}
          </div>
        </div>

        {/* Alt şerit */}
        <div className="relative z-10 flex items-center justify-between border-t border-white/10 pt-5 font-mono text-[11px] text-[#9e9a93]">
          <span>{tarih}</span>
          <span>
            TT Persis{surumMetni ? ` · ${surumMetni}` : ""}{saglik?.sema ? ` · Şema #${saglik.sema}` : ""}
          </span>
        </div>
      </aside>

      {/* Sağ giriş / parola formu paneli */}
      <main className="relative flex flex-col items-center justify-center p-6 sm:p-10">
        <button
          type="button"
          onClick={() => temaDegistir({ mod: tema.koyu ? "acik" : "koyu" })}
          title={tema.koyu ? "Açık temaya geç" : "Koyu temaya geç"}
          aria-label={tema.koyu ? "Açık temaya geç" : "Koyu temaya geç"}
          className="absolute top-5 right-5 inline-flex size-9 items-center justify-center rounded-lg border border-border bg-card text-muted-foreground shadow-sm transition-colors hover:bg-accent hover:text-foreground"
        >
          {tema.koyu ? <Sun className="size-4" /> : <Moon className="size-4" />}
        </button>

        <div className="w-full max-w-[400px]">
          <div className="mb-6 flex justify-center lg:hidden">
            <Logo tur="yatay" className="h-9 w-auto" />
          </div>

          <div className="overflow-hidden rounded-xl border border-border/80 bg-card shadow-[var(--ed-shadow-panel)]">
            <div className="h-1 bg-gradient-to-r from-primary via-[var(--ed-accent)] to-primary/60" />
            <div className="p-7 sm:p-8">
              <div className="mb-1.5 font-mono text-[11px] font-medium tracking-[0.14em] text-primary uppercase">
                {ustEtiket}
              </div>
              <h2 className="text-2xl font-semibold tracking-tight text-card-foreground">{baslik}</h2>
              <p className="mt-1.5 mb-6 text-sm text-muted-foreground">{altyazi}</p>
              {children}
              {altNot && <div className="mt-6 border-t border-border/70 pt-4">{altNot}</div>}
            </div>
          </div>

          {saglik?.deneme && (
            <p className="mt-4 text-center text-xs font-medium text-amber-700 dark:text-amber-400">
              Deneme ortamı — girdiğiniz bilgiler gerçek kayıt sayılmaz.
            </p>
          )}
        </div>
      </main>
    </div>
  );
}
