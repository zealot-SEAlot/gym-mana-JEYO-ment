import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter } from "react-router";

// The app's one font, bundled by Vite so the gym PC needs no internet and the content security
// policy (fonts from 'self' only) allows it. This file has every width as well as every weight:
// headings use the wide, heavy end
import "@fontsource-variable/archivo/wdth.css";
import "./app/app.css";
import { App } from "./app/App.tsx";

const rootElement = document.getElementById("root");
if (!rootElement) {
  throw new Error("index.html has no element with id root");
}

createRoot(rootElement).render(
  <StrictMode>
    {/* Reads the address bar, so each screen has its own address and the back button works (KTD20) */}
    <BrowserRouter>
      <App />
    </BrowserRouter>
  </StrictMode>,
);
