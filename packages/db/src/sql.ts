/** SQL metni çözümleme (saf; arayüz de kullanır: `@bordro/db/sql`). */
/** Metin, yorum ve tırnaklı tanıtıcılar dışındaki ilk ";" sonrasında başka ifade var mı / :parametre adları. */
export function sqlCozumle(sql: string): { ifadeSayisi: number; parametreler: string[] } {
  const parametreler: string[] = [];
  let ifade = 0;
  let icerik = false;
  for (let i = 0; i < sql.length; i++) {
    const c = sql[i]!;
    if (c === "-" && sql[i + 1] === "-") { const j = sql.indexOf("\n", i); i = j < 0 ? sql.length : j; continue; }
    if (c === "/" && sql[i + 1] === "*") { const j = sql.indexOf("*/", i + 2); i = j < 0 ? sql.length : j + 1; continue; }
    if (c === "'" || c === '"' || c === "`" || c === "[") {
      const kapanis = c === "[" ? "]" : c;
      let j = i + 1;
      while (j < sql.length && !(sql[j] === kapanis && sql[j + 1] !== kapanis)) j += sql[j] === kapanis ? 2 : 1;
      i = j; icerik = true; continue;
    }
    if (c === ";") { if (icerik) ifade++; icerik = false; continue; }
    if (c === ":" && sql[i + 1] === ":") { i++; icerik = true; continue; } // PostgreSQL tür dönüşümü (::int) parametre değildir
    if ((c === ":" || c === "@" || c === "$") && /[A-Za-z_ğüşıöçĞÜŞİÖÇ]/.test(sql[i + 1] ?? "")) {
      const m = /^[A-Za-z0-9_ğüşıöçĞÜŞİÖÇ]+/.exec(sql.slice(i + 1))!;
      if (!parametreler.includes(m[0])) parametreler.push(m[0]);
      i += m[0].length; icerik = true; continue;
    }
    if (!/\s/.test(c)) icerik = true;
  }
  if (icerik) ifade++;
  return { ifadeSayisi: ifade, parametreler };
}
