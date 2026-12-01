// Stateless MCP server (Streamable HTTP, JSON responses) that proxies to xAI Grok.
// Env: XAI_API_KEY (required), MCP_TOKEN (required, secret in URL path), GROK_MODEL (optional).
import { timingSafeEqual } from "node:crypto";

const XAI = "https://api.x.ai/v1";
const PROTOCOL_VERSIONS = ["2025-06-18", "2025-03-26", "2024-11-05"];
const DEFAULT_MODEL = () => process.env.GROK_MODEL || "grok-4";

const TOOLS = [
  {
    name: "ask_grok",
    description: "Send a prompt to xAI Grok and return its answer. Use for a second opinion or Grok-specific knowledge.",
    inputSchema: {
      type: "object",
      properties: {
        prompt: { type: "string", description: "The user message to send to Grok" },
        system: { type: "string", description: "Optional system prompt" },
        model: { type: "string", description: "Model id (default from server config; see list_models)" },
        temperature: { type: "number", minimum: 0, maximum: 2 },
        max_tokens: { type: "integer", minimum: 1, maximum: 32000 }
      },
      required: ["prompt"]
    }
  },
  {
    name: "grok_search",
    description: "Ask Grok a question answered with live web and X (Twitter) search. Returns the answer plus cited URLs.",
    inputSchema: {
      type: "object",
      properties: {
        query: { type: "string", description: "Question to research" },
        sources: { type: "array", items: { type: "string", enum: ["web", "x"] }, description: "Default both" },
        model: { type: "string" }
      },
      required: ["query"]
    }
  },
  {
    name: "list_models",
    description: "List Grok model ids available to this API key.",
    inputSchema: { type: "object", properties: {} }
  }
];

async function xai(path, body) {
  const key = process.env.XAI_API_KEY;
  if (!key) throw new Error("XAI_API_KEY is not set on the server");
  const res = await fetch(XAI + path, {
    method: body ? "POST" : "GET",
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    body: body ? JSON.stringify(body) : undefined
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`xAI ${res.status}: ${text.slice(0, 800)}`);
  return JSON.parse(text);
}

async function callTool(name, args = {}) {
  if (name === "ask_grok") {
    if (typeof args.prompt !== "string" || !args.prompt) throw new Error("prompt is required");
    const messages = [];
    if (args.system) messages.push({ role: "system", content: String(args.system) });
    messages.push({ role: "user", content: args.prompt });
    const body = { model: args.model || DEFAULT_MODEL(), messages };
    if (args.temperature !== undefined) body.temperature = args.temperature;
    if (args.max_tokens !== undefined) body.max_tokens = args.max_tokens;
    const d = await xai("/chat/completions", body);
    return `${d.choices?.[0]?.message?.content ?? ""}\n\n— ${d.model}`;
  }
  if (name === "grok_search") {
    if (typeof args.query !== "string" || !args.query) throw new Error("query is required");
    const sources = Array.isArray(args.sources) && args.sources.length ? args.sources : ["web", "x"];
    const tools = sources.map((s) => ({ type: s === "x" ? "x_search" : "web_search" }));
    const d = await xai("/responses", { model: args.model || DEFAULT_MODEL(), input: args.query, tools });
    const parts = [];
    const urls = new Set(d.citations || []);
    for (const item of d.output || []) {
      if (item.type !== "message") continue;
      for (const c of item.content || []) {
        if (c.type === "output_text") {
          parts.push(c.text);
          for (const a of c.annotations || []) if (a.url) urls.add(a.url);
        }
      }
    }
    let out = parts.join("\n") || d.output_text || "";
    if (urls.size) out += "\n\nSources:\n" + [...urls].map((u) => `- ${u}`).join("\n");
    return `${out}\n\n— ${d.model}`;
  }
  if (name === "list_models") {
    const d = await xai("/models");
    return (d.data || []).map((m) => m.id).sort().join("\n");
  }
  throw Object.assign(new Error(`Unknown tool: ${name}`), { rpc: -32602 });
}

async function handle(msg) {
  const { id, method, params } = msg;
  const ok = (result) => ({ jsonrpc: "2.0", id, result });
  const err = (code, message) => ({ jsonrpc: "2.0", id: id ?? null, error: { code, message } });
  if (id === undefined) return null; // notification
  switch (method) {
    case "initialize": {
      const v = PROTOCOL_VERSIONS.includes(params?.protocolVersion) ? params.protocolVersion : PROTOCOL_VERSIONS[0];
      return ok({ protocolVersion: v, capabilities: { tools: {} }, serverInfo: { name: "grok-mcp", version: "1.0.0" } });
    }
    case "ping":
      return ok({});
    case "tools/list":
      return ok({ tools: TOOLS });
    case "tools/call":
      try {
        const text = await callTool(params?.name, params?.arguments);
        return ok({ content: [{ type: "text", text }] });
      } catch (e) {
        if (e.rpc) return err(e.rpc, e.message);
        return ok({ content: [{ type: "text", text: `Error: ${e.message}` }], isError: true });
      }
    default:
      return err(-32601, `Method not found: ${method}`);
  }
}

function tokenOk(given) {
  const want = process.env.MCP_TOKEN;
  if (!want || typeof given !== "string") return false;
  const a = Buffer.from(given), b = Buffer.from(want);
  return a.length === b.length && timingSafeEqual(a, b);
}

export default async function handler(req, res) {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type, Mcp-Session-Id, Mcp-Protocol-Version");
  res.setHeader("Access-Control-Allow-Methods", "POST, GET, DELETE, OPTIONS");
  if (req.method === "OPTIONS") return res.status(204).end();
  if (!tokenOk(req.query?.token)) return res.status(404).json({ error: "not found" });
  if (req.method !== "POST") return res.status(405).setHeader("Allow", "POST").end();

  let body = req.body;
  if (typeof body === "string") {
    try { body = JSON.parse(body); } catch { return res.status(400).json({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "Parse error" } }); }
  }
  const batch = Array.isArray(body);
  const replies = (await Promise.all((batch ? body : [body]).map(handle))).filter(Boolean);
  if (!replies.length) return res.status(202).end();
  return res.status(200).json(batch ? replies : replies[0]);
}
