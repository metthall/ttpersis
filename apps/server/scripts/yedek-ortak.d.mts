export const BASLIK: Buffer;
export function ortam(kok: string): NodeJS.ProcessEnv;
export function kayitliKurulumlar(cikti: string): string[];
export function enYeniPgBin(kurulumlar: string[], dosya: string, varMi?: (yol: string) => boolean): string | null;
export function pgBin(env: NodeJS.ProcessEnv, ad: string): string;
export function pgOrtami(env: NodeJS.ProcessEnv, veritabani?: string): NodeJS.ProcessEnv;
export function anahtarTuret(parola: string, tuz: Buffer): Buffer;
export function sifrele(girisYol: string, cikisYol: string, parola: string): Promise<string>;
export function coz(girisYol: string, cikisYol: string, parola: string): Promise<void>;
