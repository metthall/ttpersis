// Arayüz ölçeği: derlenen CSS'teki piksel (px) değerlerini calc(N px * var(--olcek)) yapar; html font-size de aynı değişkene bağlıdır.
// Böylece üst çubuktaki Ölçek seçimi (src/renderer/src/lib/olcek.ts) yeniden derleme gerektirmeden her şeyi birlikte büyütür/küçültür.
// 1px ve altı (çizgiler) olduğu gibi kalır; @media/@container koşulları (ekran genişliği eşikleri) değişmez.
export const ARAYUZ_OLCEGI = 0.9; // yalnız --olcek tanımsızsa kullanılan yedek değer
const PX = /(-?\d*\.?\d+)px\b/g;

export default function olcek() {
  return {
    postcssPlugin: "arayuz-olcegi",
    Declaration(decl) {
      if (decl.__olcekli || !decl.value.includes("px")) return;
      if (decl.parent?.type === "atrule" && /font-face/.test(decl.parent.name)) return;
      if (/url\(|["']/.test(decl.value)) return;
      const yeni = decl.value.replace(PX, (_, n) => {
        const v = parseFloat(n);
        if (Math.abs(v) <= 1) return `${n}px`;
        return `calc(${n}px * var(--olcek, ${ARAYUZ_OLCEGI}))`;
      });
      decl.__olcekli = true;
      if (yeni !== decl.value) decl.value = yeni;
    },
  };
}
olcek.postcss = true;
