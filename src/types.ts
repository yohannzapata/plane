export type Role = "user" | "assistant" | "tool" | "err" | "ok" | "ask";
export interface Msg { id?: string; role: Role; text: string; ask?: { tool: string; input?: unknown; status: "pending" | "allowed" | "denied" } }
export interface ChatSummary { id: string; title: string; updated: number; preview: string; pinned?: boolean; unread?: boolean; archived?: boolean; waiting?: string }
export interface Chat { id: string; title: string; messages: Msg[]; busy: boolean }
export interface WidgetDef { id: string; name: string; icon: string; description: string; w: number; h: number; frameless: boolean; header?: boolean; view: boolean; mod: boolean }
export interface Item { id: string; type: string; x: number; y: number; w: number; h: number; z?: number; /** placed by the server without a spot: the canvas finds one */ auto?: boolean }
export interface Board { name: string; view: { x: number; y: number; z: number }; items: Item[] }
export interface Schedule { type: "daily" | "interval" | "once"; time: string; days: number[]; every: number; at: string }
export interface Routine { id: string; name: string; prompt: string; enabled: boolean; chat: string; last: number; next: number | null; schedule: Schedule }
export interface Totals { runs: number; cost: number; input: number; output: number; ms: number }
export interface Usage { today: Totals; week: Totals; all: Totals; recent: { t: number; cost: number; ms: number; turns: number; input: number; output: number; error: boolean }[]; chats?: UsageChat[] }
export interface UsageLine { id: string; runs: number; cost: number; tokens: number }
export interface UsageChat extends UsageLine { title: string; gone?: boolean; routines: (UsageLine & { name: string })[] }
export interface Info { root: string; port: number; claude: string; model: string; permission: string; models: string[]; permissions: string[]; busy: boolean }
export type AiEvent = { type: "ai"; chat?: string; kind: string; text?: string; id?: string; ask?: Msg["ask"]; status?: "allowed" | "denied" };
export interface CatalogApp { id: string; name: string; domain: string; category: string; blurb: string; auth: "oauth" | "open" | "token"; token: { fields: { key: string; label: string; hint: string }[]; steps: string[]; link: string } | null }
export interface McpServer { id: string; name: string; app: string; kind: "http" | "stdio"; url: string; command: string; args: string[]; headers: string[]; env: string[]; enabled: boolean; status: "ok" | "failed" | "auth" | "untested" | "signin" | "signin-needed" | "reconnect"; tools: number; toolNames: string[]; domain: string; auth: string; signedIn: boolean; error: string; at: number }
