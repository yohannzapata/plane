const P: Record<string, string> = {
  plus: "M12 5v14M5 12h14", minus: "M5 12h14", x: "M6 6l12 12M18 6 6 18", search: "M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14ZM21 21l-4.3-4.3",
  pencil: "M12 20h9M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z", eye: "M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12ZM12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6Z",
  grid: "M4 4h16v16H4ZM4 12h16M12 4v16", gear: "M12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6ZM12 2v3M12 19v3M2 12h3M19 12h3M4.9 4.9l2.1 2.1M17 17l2.1 2.1M4.9 19.1 7 17M17 7l2.1-2.1",
  usage: "M4 20V10M10 20V4M16 20v-8M22 20H2", panel: "M3 5h18v14H3ZM15 5v14", clock: "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18ZM12 7v5l3 2",
  note: "M5 3h10l4 4v14H5ZM14 3v5h5M8 12h8M8 16h6", trash: "M4 7h16M9 7V4h6v3M6 7l1 14h10l1-14", send: "M12 19V5M5.5 11.5 12 5l6.5 6.5",
  stop: "M7 7h10v10H7Z", download: "M12 4v12M7 11l5 5 5-5M5 20h14", reload: "M20 12a8 8 0 1 1-2.4-5.7M20 4v5h-5", shield: "M12 3l7 3v5c0 4.5-3 8.2-7 10-4-1.8-7-5.5-7-10V6l7-3Z",
  model: "M12 3l2.2 5.8L20 11l-5.8 2.2L12 19l-2.2-5.8L4 11l5.8-2.2L12 3Z", cube: "M12 2.5 3.5 7v10L12 21.5 20.5 17V7L12 2.5ZM3.5 7 12 11.5 20.5 7M12 11.5v10",
  keys: "M3 7h18v10H3ZM7 11h.01M11 11h.01M15 11h.01M7.5 14.5h9", sliders: "M4 21v-7M4 10V3M12 21v-9M12 8V3M20 21v-5M20 12V3M1 14h6M9 8h6M17 16h6",
  copy: "M8 8h12v12H8ZM16 8V4H4v12h4", down: "M12 5v14M5.5 12.5 12 19l6.5-6.5", chev: "M9 6l6 6-6 6", maxi: "M5 5h14v14H5Z", restore: "M8 8h11v11H8ZM5 15V5h10",
  lock: "M6 11h12v10H6ZM8.5 11V7.5a3.5 3.5 0 0 1 7 0V11", unlock: "M6 11h12v10H6ZM8.5 11V7.5a3.5 3.5 0 0 1 6.8-1.2", stack: "M12 3 3 8l9 5 9-5-9-5ZM3 13l9 5 9-5", dots: "M6 12h.01M12 12h.01M18 12h.01",
  eyeoff: "M3 3l18 18M10.6 5.1A10 10 0 0 1 12 5c6.4 0 10 7 10 7a17 17 0 0 1-3.1 3.9M6.6 6.6C3.7 8.4 2 12 2 12s3.6 7 10 7a9.6 9.6 0 0 0 5.4-1.6M9.9 9.9a3 3 0 0 0 4.2 4.2",
  bell: "M6 16V11a6 6 0 0 1 12 0v5l1.5 2h-15ZM10 20.5a2.2 2.2 0 0 0 4 0", speaker: "M4 9.5h3.5L12 5.5v13l-4.5-4H4ZM15.5 9a4 4 0 0 1 0 6M18 6.5a7.5 7.5 0 0 1 0 11",
  check: "M5 12.5l4.5 4.5L19 7.5", sun: "M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8ZM12 2v2M12 20v2M2 12h2M20 12h2", sidebar: "M3 5h18v14H3ZM9 5v14",
};
export function Icon({ name, size = 18, className = "" }: { name: string; size?: number; className?: string }) {
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.7} strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden><path d={P[name] || ""} /></svg>;
}
export const Cat = ({ size = 20 }: { size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden><path d="M4 3l4.5 3.2h7L20 3v9.5c0 4.4-3.6 8-8 8s-8-3.6-8-8V3Zm5.3 8.2a1.2 1.2 0 1 0 0 2.4 1.2 1.2 0 0 0 0-2.4Zm5.4 0a1.2 1.2 0 1 0 0 2.4 1.2 1.2 0 0 0 0-2.4Z" /></svg>
);
