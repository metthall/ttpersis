export interface YerelDenemeAyari {
  isaret: string; veri: string; port: number; parola: string; bin: string;
  pid?: number; webPort?: number; sistem?: string;
}
export function ayarDogrula(c: unknown, kok?: string): YerelDenemeAyari;
export function denemeOrtami(c: YerelDenemeAyari, eski?: NodeJS.ProcessEnv): NodeJS.ProcessEnv;
export function surecKomutuUyuyor(komut: string, betik?: string): boolean;
export function calis(islem: string): Promise<void>;
