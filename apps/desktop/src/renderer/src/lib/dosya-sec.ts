/**
 * Dosya seçtirmenin tek kapısı. Web sürümünde kaynak menüsü (`web/DosyaKaynagi.tsx`) kuruludur: "Bu bilgisayardan" ya da bağlı veri kaynakları.
 * Kurulu değilse (masaüstü) doğrudan tarayıcının dosya penceresi açılır. Yeni ekran `<input type="file">` yazmaz, bunu çağırır.
 */
export type DosyaSecici = (uzantilar: string, coklu: boolean) => Promise<File[]>;

let secici: DosyaSecici | null = null;
export const dosyaSeciciKur = (s: DosyaSecici | null): void => { secici = s; };

/** `uzantilar`: ".xlsx,.csv" gibi; boşsa her dosya. Vazgeçilirse boş liste döner. */
export const dosyaSec: DosyaSecici = (uzantilar, coklu) => (secici ?? bilgisayardanSec)(uzantilar, coklu);

export const bilgisayardanSec: DosyaSecici = (uzantilar, coklu) => new Promise((coz) => {
  const g = document.createElement("input");
  g.type = "file"; g.accept = uzantilar; g.multiple = coklu; g.style.display = "none";
  let bitti = false;
  const bit = (v: File[]) => { if (bitti) return; bitti = true; g.remove(); coz(v); };
  g.addEventListener("change", () => bit(Array.from(g.files ?? [])));
  g.addEventListener("cancel", () => bit([]));
  document.body.appendChild(g);
  g.click();
});
