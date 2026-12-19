// Voice chat: dictate into the chat box, have replies read aloud, or both at once (voice mode).
// Speaking uses the voices built into this computer. Listening uses the browser's speech recognition when it works,
// and in the Windows desktop app Windows' own voice typing (Win+H), which types into the chat box.

export interface VoiceSettings { voice: string; rate: number; lang: string; speak: boolean }
const DEFAULT: VoiceSettings = { voice: "", rate: 1, lang: "", speak: false };
const key = (chat: string) => "plane.voice." + chat;
export const getVoice = (chat: string): VoiceSettings => { try { return { ...DEFAULT, ...JSON.parse(localStorage.getItem(key(chat)) || "{}") }; } catch { return DEFAULT; } };
export const setVoice = (chat: string, v: Partial<VoiceSettings>) => { const next = { ...getVoice(chat), ...v }; localStorage.setItem(key(chat), JSON.stringify(next)); dispatchEvent(new CustomEvent("plane-voice", { detail: chat })); return next; };

export const voices = () => (typeof speechSynthesis === "undefined" ? [] : speechSynthesis.getVoices());

/** Markdown and code read badly: keep the words. */
const plain = (t: string) => t.replace(/```[\s\S]*?```/g, " (code) ").replace(/`([^`]+)`/g, "$1").replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1").replace(/[#*_>|~-]+/g, " ").replace(/\s+/g, " ").trim();

/** Read text aloud with this chat's voice settings. Resolves when it has finished. */
export function speak(text: string, chat: string): Promise<void> {
  return new Promise((done) => {
    if (typeof speechSynthesis === "undefined" || !text.trim()) return done();
    const s = getVoice(chat), u = new SpeechSynthesisUtterance(plain(text).slice(0, 4000));
    const v = voices().find((x) => x.voiceURI === s.voice); if (v) u.voice = v;
    if (s.lang) u.lang = s.lang; u.rate = s.rate || 1;
    u.onend = () => done(); u.onerror = () => done();
    speechSynthesis.speak(u);
  });
}
export const stopSpeaking = () => { if (typeof speechSynthesis !== "undefined") speechSynthesis.cancel(); };

/** True when the desktop app can open Windows voice typing. */
export const canWindowsDictate = () => !!(window as any).planeWindow?.dictate && navigator.userAgent.includes("Windows");
export const windowsDictate = () => (window as any).planeWindow?.dictate?.();

/** Browser speech recognition, when it is there. Calls onText with interim and final text; returns a stop function. */
export function listen(lang: string, onText: (t: string, final: boolean) => void, onEnd: (err?: string) => void): (() => void) | null {
  const SR = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition; if (!SR) return null;
  const r = new SR(); r.lang = lang || navigator.language; r.interimResults = true; r.continuous = false;
  let err: string | undefined;
  r.onresult = (e: any) => { let t = "", fin = false; for (let i = e.resultIndex; i < e.results.length; i++) { t += e.results[i][0].transcript; if (e.results[i].isFinal) fin = true; } onText(t, fin); };
  r.onerror = (e: any) => { err = e.error; };
  r.onend = () => onEnd(err);
  try { r.start(); } catch { return null; }
  return () => { try { r.stop(); } catch {} };
}

export const LANGS: [string, string][] = [["", "Auto-detect"], ["en-US", "English (US)"], ["en-GB", "English (UK)"], ["fil-PH", "Filipino"], ["es-ES", "Spanish"], ["fr-FR", "French"], ["de-DE", "German"], ["it-IT", "Italian"], ["pt-BR", "Portuguese"], ["ja-JP", "Japanese"], ["ko-KR", "Korean"], ["zh-CN", "Chinese"]];
