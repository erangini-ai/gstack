# grok-mcp

Remote MCP server that lets Claude call xAI Grok. One Vercel function, no dependencies.

Tools: `ask_grok`, `grok_search` (live web + X search), `list_models`.

## Env vars (Vercel → Project → Settings → Environment Variables)
- `XAI_API_KEY` – from console.x.ai (required)
- `MCP_TOKEN` – random secret; it's the last path segment of the connector URL (required)
- `GROK_MODEL` – default model id (optional, default `grok-4`)

Connector URL: `https://<project>.vercel.app/mcp/<MCP_TOKEN>`
