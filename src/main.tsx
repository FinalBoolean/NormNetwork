import { StrictMode } from "react";
import { hydrateRoot } from "react-dom/client";
import App from "./app/App.js";
import type { PageProps } from "./app/App.js";

const props: PageProps = JSON.parse(
  document.getElementById("page-data")!.textContent!,
);
hydrateRoot(
  document.getElementById("root")!,
  <StrictMode>
    <App {...props} />
  </StrictMode>,
);
