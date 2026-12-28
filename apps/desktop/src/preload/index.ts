import { contextBridge, ipcRenderer } from "electron";
import { KANALLAR, type ApiIstemci } from "../shared/api";

const api = Object.fromEntries(
  KANALLAR.map((k) => [k, (...a: unknown[]) => ipcRenderer.invoke(k, ...a)]),
) as ApiIstemci;

contextBridge.exposeInMainWorld("api", api);
