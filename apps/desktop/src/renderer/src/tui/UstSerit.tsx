/** Üst şerit: aynı bilgiler (firma, dönem, ekran, kullanıcı, saat) seçilen oh-my-zsh biçimiyle yazılır. */
import type { CSSProperties, ReactNode } from "react";
import type { Serit } from "./gorunum";

interface Bilgi { firma: string; donem: string; yol: string; kullanici: string; saat: string; firmaAc: () => void; donemAc: () => void }

const renk = (c: string, cm: string) => ({ "--c": `var(--${c})`, "--cm": `var(--${cm})` }) as CSSProperties;

export function UstSerit({ serit, b }: { serit: Serit; b: Bilgi }) {
  const firma = (cocuk: ReactNode, p?: { r?: string; s?: CSSProperties }) => <span role="button" title="F6" onClick={b.firmaAc} data-renk={p?.r} style={p?.s}>{cocuk}</span>;
  const donem = (cocuk: ReactNode, p?: { r?: string; s?: CSSProperties }) => <span role="button" title="F7" onClick={b.donemAc} data-renk={p?.r} style={p?.s}>{cocuk}</span>;
  const sag = <time>{`${b.kullanici}  ${b.saat}`}</time>;

  if (serit === "agnoster") return (
    <header className="tui-ust" data-ok>
      <span style={renk("primary", "primary-foreground")}><b>TT Persis</b></span>
      {firma(b.firma, { s: renk("secondary", "foreground") })}{donem(b.donem, { s: renk("border", "foreground") })}
      <span style={renk("accent", "foreground")}>{b.yol}</span>{sag}
    </header>
  );
  if (serit === "p10k") return (
    <header className="tui-ust" data-ok>
      <span style={renk("foreground", "background")}><b>TT Persis</b></span>
      {firma(b.firma, { s: renk("primary", "primary-foreground") })}{donem(b.donem, { s: renk("warning", "background") })}
      <span style={renk("success", "background")}>{b.yol}</span>
      <div><span style={renk("secondary", "foreground")}>{b.kullanici}</span><span style={renk("foreground", "background")}>{b.saat}</span></div>
    </header>
  );
  if (serit === "robby") return (
    <header className="tui-ust">
      <b data-renk="iyi">{"➜  "}</b><b data-renk="vurgu">{"ttpersis "}</b>
      <span data-renk="soluk">firma:(</span>{firma(b.firma, { r: "hata" })}<span data-renk="soluk">{") "}</span>
      <span data-renk="soluk">dönem:(</span>{donem(b.donem, { r: "uyari" })}<span data-renk="soluk">{") "}</span><b>{b.yol}</b>{sag}
    </header>
  );
  if (serit === "spaceship") return (
    <header className="tui-ust">
      <b data-renk="uyari">TT Persis</b><span data-renk="soluk">{"  firma "}</span>{firma(<b>{b.firma}</b>, { r: "vurgu" })}
      <span data-renk="soluk">{"  dönem "}</span>{donem(<b>{b.donem}</b>, { r: "iyi" })}<span data-renk="soluk">{"  ekran "}</span><b>{b.yol}</b>{sag}
    </header>
  );
  if (serit === "bira") return (
    <header className="tui-ust">
      <span data-renk="soluk">╭─</span><b data-renk="iyi">{`${b.kullanici}@`}</b>{firma(<b>{b.firma}</b>, { r: "iyi" })}<b data-renk="vurgu">{` ${b.yol} `}</b>{donem(`‹${b.donem}›`, { r: "uyari" })}<time>{b.saat}</time>
    </header>
  );
  if (serit === "ys") return (
    <header className="tui-ust">
      <b data-renk="vurgu">{"# "}</b><span data-renk="iyi">{b.kullanici}</span><span data-renk="soluk">{" @ "}</span>{firma(b.firma, { r: "vurgu" })}<span data-renk="soluk">{" in "}</span><b data-renk="uyari">{b.yol}</b>
      <span data-renk="soluk">{" on "}</span>{donem(b.donem, { r: "hata" })}<span>{` [${b.saat}]`}</span>
    </header>
  );
  return (
    <header className="tui-ust">
      <span data-renk="vurgu">{"~/ttpersis/"}</span>{firma(b.firma, { r: "vurgu" })}<span data-renk="vurgu">{` / ${b.yol} `}</span>{donem(` ${b.donem}`, { r: "soluk" })}{sag}
    </header>
  );
}
