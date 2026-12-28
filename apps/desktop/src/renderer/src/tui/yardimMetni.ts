/** F1 yardım penceresinin metni. */
import { modulBilgisi } from "../moduller";
import type { Bolum } from "./tipler";
import { KISAYOL_GRUPLARI } from "./vimTuslari";

export const klasikTuslar: Bolum[] = [
  { b: "Gezinme", s: [
    ["↑ ↓ ← →", "satır ve sütun arasında gez (en soldayken ← menüye geçer)"],
    ["PgUp PgDn Home End", "sayfa, liste başı, liste sonu"],
    ["Enter", "aç / hücreyi düzenle"], ["Esc", "geri: arama, pencere, alt ekran, menü"],
    ["Tab", "menü, tablo ve ayrıntı bölmesi arasında geç"], ["Ctrl + ← →", "ekranın sekmeleri (ilk satırda ↑ da sekmelere çıkar)"],
  ] },
  { b: "İşlem tuşları", s: [
    ["F2", "bu satırda ve ekranda yapılabilecek bütün işlemler"], ["F3 ya da harf yaz", "tabloda ara"], ["F4", "kaydı ya da hücreyi düzenle"], ["F5", "yenile"],
    ["F6", "firma seç"], ["F7", "dönem (yıl, ay) seç"], ["F8", "yeni kayıt"], ["Delete", "kaydı sil (onay ister)"], ["F9", "menüye geç / dön"], ["F10", "seçenekler: tema, vim tuşları, klasik arayüz"],
  ] },
  { b: "İşaretleme ve kopyalama", s: [["Boşluk", "satırı işaretle (toplu işlemler işaretlilere uygulanır)"], ["Shift + ↑ ↓", "işaretleyerek ilerle"], ["Ctrl + A", "hepsini işaretle"], ["Ctrl + C", "satırları panoya kopyala"]] },
  { b: "Formlar", s: [["↑ ↓ Tab Enter", "alanlar arasında geç"], ["← →", "seçeneği değiştir (Enter listeyi açar)"], ["F10 ya da Ctrl + Enter", "kaydet"], ["Esc", "vazgeç"]] },
  { b: "Aylık bordroda giriş", s: [["Rakam yaz", "altı çizili hücreye doğrudan yazar; Enter aşağı, Tab sağa geçer"], ["Delete, Enter", "elle girilen değeri siler, otomatik değere döner"]] },
  { b: "Fare", s: [["Tık / çift tık / sağ tık", "seç / aç / işlemler"], ["Sütun başlığı", "sırala"]] },
];
export const vimTuslar = (): Bolum[] => [
  { b: "Vim tuşları", s: [["h j k l", "oklar"], ["gg  G  Ctrl D  Ctrl U", "baş, son, sayfa"], ["/", "ara"], [":", "modül adıyla git"], ["i", "düzenle"], ["o", "yeni"], ["x", "sil"], ["v", "işaretle"], ["gt  gT", "sekmeler"], ["H  L", "menü, ekran"]] },
  ...KISAYOL_GRUPLARI.map((g) => ({ b: `g ya da boşluk + … (${g.baslik})`, s: g.kisayollar.map((k): [string, string] => [k.tus, modulBilgisi(k.modul).baslik]) })),
];
