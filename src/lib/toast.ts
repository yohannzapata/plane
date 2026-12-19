// A tiny toast: short confirmations at the bottom of the window.
export function toast(msg: string) {
  const el = document.createElement("div");
  el.textContent = msg;
  el.className = "fixed bottom-6 left-1/2 z-[100] -translate-x-1/2 rounded-full bg-ink px-4 py-2 text-[13px] text-app shadow-xl animate-fade-in";
  document.body.appendChild(el);
  setTimeout(() => el.remove(), 2400);
}
