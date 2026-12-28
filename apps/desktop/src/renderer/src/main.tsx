import "./index.css";
import "./lib/olcek";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import App from "./App";
import { temaBaslat } from "./lib/tema";

temaBaslat();

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
