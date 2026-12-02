// oxlint-disable-next-line import/no-unassigned-import -- アプリ全体のスタイルを読み込む
import "../styles/index.css";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";

import { App } from "../ui/index.ts";

const root = document.getElementById("root");
if (root)
  createRoot(root).render(
    <StrictMode>
      <App />
    </StrictMode>,
  );
