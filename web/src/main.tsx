import { lazy, StrictMode, Suspense } from "react";
import { createRoot } from "react-dom/client";
import CalmLoader from "./CalmLoader";
import "./entry.css";

const LegalPage = lazy(() => import("./LegalPage"));
const ProductRoot = lazy(() => import("./ProductRoot"));
const isLegalPage = ["/privacy", "/terms"].includes(window.location.pathname);

const root = document.getElementById("root");
if (!root) throw new Error("The application root element is missing.");

createRoot(root).render(
  <StrictMode>
    <Suspense fallback={<CalmLoader label="Opening Learnloom…" />}>
      {isLegalPage ? <LegalPage /> : <ProductRoot />}
    </Suspense>
  </StrictMode>,
);
