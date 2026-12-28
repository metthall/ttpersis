import type { ApiIstemci } from "../../shared/api";

declare global {
  interface Window {
    api: ApiIstemci;
  }
}

export {};
