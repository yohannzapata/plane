// Plane's own canvas: the shape model, styles and palette. Written for Plane (no tldraw code).
// Coordinates are "page" pixels. A shape's box is x, y, w, h (unrotated), turned by `rot` radians around its centre.

export type Color = "black" | "grey" | "light-violet" | "violet" | "blue" | "light-blue" | "yellow" | "orange" | "green" | "light-green" | "light-red" | "red";
export type Fill = "none" | "semi" | "solid" | "pattern";
export type Dash = "draw" | "solid" | "dashed" | "dotted";
export type Size = "s" | "m" | "l" | "xl";
export type Font = "draw" | "sans" | "serif" | "mono";
export type Align = "start" | "middle" | "end";
export type Head = "none" | "arrow" | "triangle" | "dot" | "bar" | "diamond";
export type Geo = "rectangle" | "ellipse" | "triangle" | "diamond" | "pentagon" | "hexagon" | "octagon" | "star" | "rhombus" | "trapezoid" | "oval" | "heart" | "cloud" | "x-box" | "check-box" | "arrow-left" | "arrow-right" | "arrow-up" | "arrow-down";

export const COLORS: Color[] = ["black", "grey", "light-violet", "violet", "blue", "light-blue", "yellow", "orange", "green", "light-green", "light-red", "red"];
export const GEOS: Geo[] = ["rectangle", "ellipse", "triangle", "diamond", "pentagon", "hexagon", "octagon", "star", "rhombus", "trapezoid", "oval", "heart", "cloud", "x-box", "check-box", "arrow-left", "arrow-up", "arrow-down", "arrow-right"];

/** The style the next shape gets, and what the style panel edits. */
export interface Style { color: Color; fill: Fill; dash: Dash; size: Size; font: Font; align: Align; geo: Geo; opacity: number; headStart: Head; headEnd: Head }
export const DEFAULT_STYLE: Style = { color: "black", fill: "none", dash: "solid", size: "m", font: "sans", align: "middle", geo: "rectangle", opacity: 1, headStart: "none", headEnd: "arrow" };

interface Base { id: string; x: number; y: number; w: number; h: number; rot: number; z: number; opacity: number; locked?: boolean }
export interface GeoShape extends Base { type: "geo"; geo: Geo; color: Color; fill: Fill; dash: Dash; size: Size; font: Font; align: Align; text: string }
/** points are [x, y, pressure] relative to the shape's x, y */
export interface DrawShape extends Base { type: "draw"; points: number[][]; color: Color; fill: Fill; dash: Dash; size: Size; pen: boolean; highlight: boolean; closed: boolean }
/** an arrow end: a page point, optionally stuck to a shape (nx, ny = where on that shape, 0..1) */
export interface Term { x: number; y: number; bind?: { id: string; nx: number; ny: number } }
export interface ArrowShape extends Base { type: "arrow"; start: Term; end: Term; bend: number; color: Color; dash: Dash; size: Size; font: Font; headStart: Head; headEnd: Head; text: string; line: boolean }
export interface TextShape extends Base { type: "text"; text: string; color: Color; size: Size; font: Font; align: Align; auto: boolean }
export interface NoteShape extends Base { type: "note"; text: string; color: Color; size: Size; font: Font; align: Align }
export interface ImageShape extends Base { type: "image"; src: string; name: string; uploading?: boolean }
export interface VideoShape extends Base { type: "video"; src: string; name: string; time: number; uploading?: boolean }
export interface WidgetShape extends Base { type: "widget"; widget: string }
export type Shape = GeoShape | DrawShape | ArrowShape | TextShape | NoteShape | ImageShape | VideoShape | WidgetShape;
export type ShapeType = Shape["type"];

export const STROKE: Record<Size, number> = { s: 2, m: 3.5, l: 5, xl: 10 };
export const FONT_SIZE: Record<Size, number> = { s: 18, m: 24, l: 36, xl: 44 };
export const FONT_FAMILY: Record<Font, string> = {
  draw: '"Shantell Sans", "Comic Sans MS", cursive',
  sans: '"Geist Variable", system-ui, sans-serif',
  serif: 'Georgia, "Times New Roman", serif',
  mono: '"Geist Mono Variable", ui-monospace, Consolas, monospace',
};
export const NOTE = 200; // a sticky note is 200 × 200 and grows down with its text
export const MIN_W = 160, MIN_H = 100; // a widget is never smaller than this

// ---------- colour ----------
const HEX: Record<Color, string> = {
  black: "#1d1d1d", grey: "#9aa3ad", "light-violet": "#e08af2", violet: "#a943c4", blue: "#4a68e6", "light-blue": "#4fa3ef",
  yellow: "#f0ad48", orange: "#e26a1b", green: "#0f9068", "light-green": "#4fb062", "light-red": "#f57a7a", red: "#dd3434",
};
const HEX_DARK: Partial<Record<Color, string>> = { black: "#f2f2f2", grey: "#8c959f", violet: "#c065dc", blue: "#6e8af0", green: "#26a47c", red: "#ec5252" };
const mix = (a: string, b: string, t: number) => {
  const p = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
  const [x, y] = [p(a), p(b)];
  return "#" + x.map((v, i) => Math.round(v + (y[i] - v) * t).toString(16).padStart(2, "0")).join("");
};
/** sticky-note paper: soft, slightly warm pastels ("black" is the classic yellow note) */
const NOTE_PAPER: Record<Color, string> = {
  black: "#fde89a", grey: "#d5dbe1", "light-violet": "#ecc8fb", violet: "#d8a8f6", blue: "#aabdfd", "light-blue": "#b3d7fc",
  yellow: "#fed58c", orange: "#fdb98f", green: "#93d8b0", "light-green": "#bde3a6", "light-red": "#fab9b4", red: "#fb9c9c",
};
/** a note's text size: a little smaller than free text, so a 200px note holds a thought */
export const NOTE_FONT: Record<Size, number> = { s: 17, m: 21, l: 26, xl: 32 };
export const NOTE_GAP = 20; // space between a note and the one made next to it

/** stroke, light fill ("solid"), the near-white fill ("semi"), a sticky-note paper colour, and the highlighter ink */
export function paint(c: Color, dark: boolean) {
  const ink = (dark && HEX_DARK[c]) || HEX[c], paper = dark ? "#1b1b1c" : "#ffffff";
  return {
    stroke: ink,
    solid: mix(ink, paper, dark ? 0.62 : 0.8),
    semi: dark ? "#2a2a2c" : "#f6f6f7",
    note: dark ? mix(HEX[c === "black" ? "yellow" : c], "#161616", 0.5) : NOTE_PAPER[c],
    noteInk: dark ? "#f4f1ea" : "#1d1d1d",
    highlight: dark ? mix(HEX[c], "#000000", 0.25) : mix(HEX[c], "#ffffff", 0.35),
  };
}
export const SELECT = "#3b82f6"; // selection blue

// ---------- ids ----------
export const uid = () => Math.random().toString(36).slice(2, 9) + Math.random().toString(36).slice(2, 5);

/** Which kinds take a text label, what the style panel shows for each, and how they resize. */
export const hasText = (s: Shape) => s.type === "geo" || s.type === "text" || s.type === "note" || s.type === "arrow";
export const lockedAspect = (s: Shape) => s.type === "image" || s.type === "video";
export const canRotate = (s: Shape) => s.type !== "widget" && s.type !== "arrow";
export const canResize = (s: Shape) => s.type !== "note";
export const isStyled = (s: Shape) => s.type !== "image" && s.type !== "video" && s.type !== "widget";
