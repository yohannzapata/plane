import { useCallback, useEffect, useRef, useState } from "react";
import { Frame } from "./shapes";
import type { VideoShape } from "./model";
import type { Store } from "./store";

/**
 * Plane's video on the canvas: a real player.
 * - at rest it shows its first frame, a play button and its length; play starts it with sound
 * - a control bar (play, seek with a time preview, volume, speed, fullscreen) that fades away while it plays
 * - the controls keep the same size on screen at any zoom, and shrink to just a play button when the video is tiny
 * - it remembers where you stopped; your volume is remembered for every video; one video plays at a time
 */
const RADIUS = 12;
let current: HTMLVideoElement | null = null; // the video that is playing: starting another pauses it
const pref = { get volume() { return clamp(Number(localStorage.getItem("plane.video.volume") ?? 1), 0, 1); }, set volume(v: number) { localStorage.setItem("plane.video.volume", String(v)); } };
const clamp = (v: number, a: number, b: number) => (Number.isFinite(v) ? Math.min(b, Math.max(a, v)) : a);
const fmt = (s: number) => { if (!Number.isFinite(s) || s < 0) s = 0; const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), x = Math.floor(s % 60); return (h ? h + ":" + String(m).padStart(2, "0") : m) + ":" + String(x).padStart(2, "0"); };
const SPEEDS = [1, 1.25, 1.5, 2, 0.5];

export function VideoView({ s: shape, store, zoom, hovered, selected, busy }: { s: VideoShape; store: Store; zoom: number; hovered: boolean; selected: boolean; busy: boolean }) {
  const url = shape.src, asset = { props: { name: shape.name } };
  const video = useRef<HTMLVideoElement>(null), box = useRef<HTMLDivElement>(null), idle = useRef(0);
  const [st, setSt] = useState({ ready: false, playing: false, ended: false, waiting: false, error: "", t: shape.time || 0, dur: 0, buf: 0 });
  const [vol, setVol] = useState(pref.volume), [muted, setMuted] = useState(false), [speed, setSpeed] = useState(1), [awake, setAwake] = useState(true), [full, setFull] = useState(false);
  const patch = (p: Partial<typeof st>) => setSt((s) => ({ ...s, ...p }));

  // how big the video is on screen decides how much player it gets
  const sw = shape.w * zoom, sh = shape.h * zoom;
  const size = sw < 110 || sh < 70 ? "none" : sw < 300 || sh < 170 ? "mini" : "full";

  // the element's own events are the source of truth
  useEffect(() => {
    const v = video.current; if (!v) return;
    v.volume = vol; v.muted = muted;
    const on = (n: string, f: () => void) => { v.addEventListener(n, f); return () => v.removeEventListener(n, f); };
    const buf = () => (v.buffered.length ? v.buffered.end(v.buffered.length - 1) : 0);
    const offs = [
      on("loadedmetadata", () => { patch({ dur: v.duration, ready: true, error: "" }); if (shape.time && shape.time < v.duration - 0.5) v.currentTime = shape.time; }),
      on("timeupdate", () => patch({ t: v.currentTime, buf: buf() })), on("progress", () => patch({ buf: buf() })),
      on("play", () => { if (current && current !== v) current.pause(); current = v; patch({ playing: true, ended: false }); }),
      on("pause", () => { patch({ playing: false }); remember(v.currentTime); }),
      on("ended", () => { patch({ playing: false, ended: true }); remember(0); }),
      on("seeked", () => { if (v.paused && !v.ended) remember(v.currentTime); }), // a jump while paused is where you are now
      on("waiting", () => patch({ waiting: true })), on("playing", () => patch({ waiting: false })), on("canplay", () => patch({ waiting: false })),
      on("error", () => patch({ error: v.error?.code === 4 ? "This video format can’t be played here." : "This video couldn’t be loaded.", waiting: false })),
    ];
    return () => { offs.forEach((f) => f()); if (current === v) current = null; };
  }, [url]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { const v = video.current; if (v) { v.volume = vol; v.muted = muted || vol === 0; } }, [vol, muted]);
  useEffect(() => { if (video.current) video.current.playbackRate = speed; }, [speed]);
  useEffect(() => () => { video.current?.pause(); }, []); // removed from the canvas: stop the sound

  /** Where you stopped, kept in the canvas (outside undo) so it resumes there after a reload. */
  const remember = (t: number) => store.as("quiet", () => store.patch<VideoShape>(shape.id, { time: Math.round(t * 10) / 10 }));

  const toggle = useCallback(() => { const v = video.current; if (!v || st.error) return; if (v.paused || v.ended) { if (v.ended) v.currentTime = 0; v.play().catch(() => {}); } else v.pause(); }, [st.error]);
  const seek = (t: number) => { const v = video.current; if (v && Number.isFinite(v.duration)) { v.currentTime = clamp(t, 0, v.duration); patch({ t: v.currentTime, ended: false }); } };
  const setVolume = (x: number) => { const v = clamp(x, 0, 1); setVol(v); pref.volume = v; setMuted(v === 0); };
  const fullscreen = () => { const v = video.current; if (!v) return; if (document.fullscreenElement) document.exitFullscreen(); else v.requestFullscreen?.().catch(() => {}); };
  useEffect(() => { const f = () => { const on = document.fullscreenElement === video.current; setFull(on); if (video.current) video.current.controls = on; }; document.addEventListener("fullscreenchange", f); return () => document.removeEventListener("fullscreenchange", f); }, []);

  // the bar stays while you move over it and fades 2s after you stop, but only while playing
  const wake = () => { setAwake(true); clearTimeout(idle.current); idle.current = window.setTimeout(() => setAwake(false), 2000); };
  useEffect(() => { if (hovered) wake(); }, [hovered, st.playing]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => clearTimeout(idle.current), []);

  const keys = (e: React.KeyboardEvent) => {
    const k = e.key.toLowerCase(), v = video.current; if (!v) return;
    const acts: Record<string, () => void> = { " ": toggle, k: toggle, arrowleft: () => seek(v.currentTime - 5), arrowright: () => seek(v.currentTime + 5), j: () => seek(v.currentTime - 10), l: () => seek(v.currentTime + 10), m: () => setMuted((m) => !m), f: fullscreen, arrowup: () => setVolume(vol + 0.1), arrowdown: () => setVolume(vol - 0.1) };
    if (acts[k]) { e.preventDefault(); e.stopPropagation(); acts[k](); wake(); }
  };

  const started = st.t > 0.05 || st.playing;
  const showBar = size === "full" && !busy && st.ready && !st.error && started && (!st.playing || ((hovered || selected) && awake));
  const showCenter = size !== "none" && !busy && st.ready && !st.error && !st.playing && !st.waiting;
  const z = 1 / zoom; // the overlay is drawn in screen pixels, then scaled back onto the canvas

  return (
    <Frame s={shape} className="pv" style={{ borderRadius: RADIUS, overflow: "hidden", background: "#0d0d0d" }}>
      {url && (
        <video ref={video} key={url} src={url + "#t=0.001"} preload="metadata" playsInline disablePictureInPicture disableRemotePlayback
          className="pv-video" aria-label={asset.props.name || "video"} />
      )}
      <div ref={box} tabIndex={-1} onKeyDown={keys} onPointerMove={wake} className={"pv-layer" + (st.playing ? " is-playing" : "") + (showBar ? "" : " no-bar")}
        style={{ width: sw, height: sh, transform: `scale(${z})` }}>
        {(!url || (!st.ready && !st.error) || st.waiting) && size !== "none" && <span className="pv-spin" aria-label="Loading" />}

        {st.error && size !== "none" && <div className="pv-error"><svg viewBox="0 0 24 24" aria-hidden><path d="M12 8v5M12 16.5h.01M10.3 3.9 2.4 18a2 2 0 0 0 1.7 3h15.8a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0Z" /></svg>{size === "full" && <span>{st.error}</span>}</div>}

        {showCenter && (
          <button className={"pv-big ctl " + size} onPointerDown={stop} onClick={() => { toggle(); box.current?.focus({ preventScroll: true }); }} aria-label={st.ended ? "Play again" : "Play"} title={st.ended ? "Play again" : "Play (space)"}>
            {st.ended ? <Ico d="M4 12a8 8 0 1 0 2.4-5.7M4 4v5h5" stroke /> : <Ico d="M8 5.5v13l11-6.5-11-6.5Z" />}
          </button>
        )}
        {!started && st.ready && !st.error && size === "full" && <span className="pv-len">{fmt(st.dur)}</span>}

        {size === "full" && st.ready && !st.error && started && (
          <div className={"pv-bar" + (showBar ? "" : " hide")} onPointerDown={stop} onClick={() => box.current?.focus({ preventScroll: true })}>
            <Scrub t={st.t} dur={st.dur} buf={st.buf} onSeek={seek} />
            <div className="pv-row">
              <button className="ctl" onClick={toggle} aria-label={st.playing ? "Pause" : "Play"} title={st.playing ? "Pause (k)" : "Play (k)"}>
                {st.playing ? <Ico d="M7 5h3.5v14H7ZM13.5 5H17v14h-3.5Z" /> : <Ico d="M7.5 5v14L19 12 7.5 5Z" />}
              </button>
              <div className="pv-vol">
                <button className="ctl" onClick={() => { if (vol === 0) setVolume(0.6); else setMuted(!muted); }} aria-label={muted || vol === 0 ? "Unmute" : "Mute"} title={muted || vol === 0 ? "Unmute (m)" : "Mute (m)"}>
                  <Ico stroke d={muted || vol === 0 ? "M4 9.5h3.5L12 5.5v13l-4.5-4H4ZM16 9.5l5 5M21 9.5l-5 5" : vol < 0.5 ? "M4 9.5h3.5L12 5.5v13l-4.5-4H4ZM15.5 9.2a4 4 0 0 1 0 5.6" : "M4 9.5h3.5L12 5.5v13l-4.5-4H4ZM15.5 9.2a4 4 0 0 1 0 5.6M18.3 6.5a8 8 0 0 1 0 11"} />
                </button>
                <Slider value={muted ? 0 : vol} onChange={(v) => { setVolume(v); setMuted(false); }} label="Volume" />
              </div>
              <span className="pv-time">{fmt(st.t)} <i>/ {fmt(st.dur)}</i></span>
              <span className="pv-gap" />
              <button className="ctl pv-speed" onClick={() => setSpeed(SPEEDS[(SPEEDS.indexOf(speed) + 1) % SPEEDS.length])} aria-label={`Speed ${speed}×`} title="Playback speed">{speed}×</button>
              <button className="ctl" onClick={fullscreen} aria-label={full ? "Exit full screen" : "Full screen"} title="Full screen (f)">
                <Ico stroke d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" />
              </button>
            </div>
          </div>
        )}
      </div>
    </Frame>
  );
}

/** Controls take the pointer from the canvas, so pressing one never selects or drags the video. */
const stop = (e: React.PointerEvent) => e.stopPropagation();

function Ico({ d, stroke }: { d: string; stroke?: boolean }) {
  return <svg viewBox="0 0 24 24" aria-hidden fill={stroke ? "none" : "currentColor"} stroke={stroke ? "currentColor" : "none"} strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round"><path d={d} /></svg>;
}

/** The seek bar: drag anywhere on it; hovering shows the time you would land on. */
function Scrub({ t, dur, buf, onSeek }: { t: number; dur: number; buf: number; onSeek(t: number): void }) {
  const el = useRef<HTMLDivElement>(null), [hover, setHover] = useState<number | null>(null), [drag, setDrag] = useState<number | null>(null);
  const at = (e: React.PointerEvent) => { const r = el.current!.getBoundingClientRect(); return clamp((e.clientX - r.left) / r.width, 0, 1); };
  const pct = (x: number) => (dur ? clamp(x / dur, 0, 1) * 100 : 0), shown = drag ?? pct(t) / 100;
  return (
    <div ref={el} className={"pv-scrub" + (drag !== null ? " drag" : "")} role="slider" aria-label="Seek" aria-valuemin={0} aria-valuemax={Math.round(dur)} aria-valuenow={Math.round(t)} aria-valuetext={fmt(t)}
      onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); const x = at(e); setDrag(x); onSeek(x * dur); }}
      onPointerMove={(e) => { const x = at(e); setHover(x); if (drag !== null) { setDrag(x); onSeek(x * dur); } }}
      onPointerUp={() => setDrag(null)} onPointerCancel={() => setDrag(null)} onPointerLeave={() => setHover(null)}>
      <div className="pv-track"><i className="buf" style={{ width: pct(buf) + "%" }} /><i className="fill" style={{ width: shown * 100 + "%" }} /></div>
      <i className="pv-thumb" style={{ left: shown * 100 + "%" }} />
      {hover !== null && <span className="pv-tip" style={{ left: hover * 100 + "%" }}>{fmt(hover * dur)}</span>}
    </div>
  );
}

function Slider({ value, onChange, label }: { value: number; onChange(v: number): void; label: string }) {
  const el = useRef<HTMLDivElement>(null), [drag, setDrag] = useState(false);
  const at = (e: React.PointerEvent) => { const r = el.current!.getBoundingClientRect(); return clamp((e.clientX - r.left) / r.width, 0, 1); };
  return (
    <div ref={el} className={"pv-slider" + (drag ? " drag" : "")} role="slider" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(value * 100)}
      onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); setDrag(true); onChange(at(e)); }}
      onPointerMove={(e) => drag && onChange(at(e))} onPointerUp={() => setDrag(false)} onPointerCancel={() => setDrag(false)}>
      <div className="pv-track"><i className="fill" style={{ width: value * 100 + "%" }} /></div>
      <i className="pv-thumb" style={{ left: value * 100 + "%" }} />
    </div>
  );
}
