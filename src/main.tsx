import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "./index.css";
import { App } from "./App";
import { QuickAsk } from "./components/QuickAsk";
import { Mascot } from "./components/Mascot";

if (navigator.userAgent.includes("Electron")) document.body.classList.add("electron");
document.documentElement.dataset.skin = localStorage.getItem("plane.skin") || "grok";
// #characters is a small gallery of generated characters (for checking how they look)
const Gallery = () => <div className="grid grid-cols-8 gap-4 p-6">{Array.from({ length: 32 }, (_, i) => <div key={i} className="grid place-items-center rounded-[20px] bg-card p-3"><Mascot size={64} seed={"chat" + i} /></div>)}</div>;
createRoot(document.getElementById("root")!).render(<StrictMode>{location.hash === "#quick" ? <QuickAsk /> : location.hash === "#characters" ? <Gallery /> : <App />}</StrictMode>);

// Ctrl/Cmd+A selects all only inside a text field; anywhere else it does nothing, so the whole window never highlights.
addEventListener("keydown", (e) => {
  if (!((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "a")) return;
  const el = document.activeElement as HTMLElement | null;
  if (!el || !(el.matches("input, textarea") || el.isContentEditable)) e.preventDefault();
});
