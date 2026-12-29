export class AyarHatasi extends Error {}
export const GIZLI_DOSYALAR: Record<string, string>;
export function sunucuKok(depo: string, ortam?: NodeJS.ProcessEnv): string;
export function ayarDosyasi(depo: string, ortam?: NodeJS.ProcessEnv): { yol: string; yeni: boolean } | null;
export function ayarCoz(metin: string): Record<string, string>;
export function ayarOku(depo: string, ortam?: NodeJS.ProcessEnv): { degerler: Record<string, string>; dosyalar: string[] };
export function ayarliOrtam(depo: string, ortam?: NodeJS.ProcessEnv): NodeJS.ProcessEnv;
export function satirYaz(metin: string, degerler: Record<string, string>): string;
export function ayarYaz(depo: string, degerler: Record<string, string>, ortam?: NodeJS.ProcessEnv): string[];
