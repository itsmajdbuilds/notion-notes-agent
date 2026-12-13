// Web UI: a small local server around the same agent loop the CLI uses.
//   npm run ui  -> open http://localhost:3000
//
// The browser POSTs a question to /api/chat and reads the answer back as a
// stream of JSON lines (one agent event per line): text deltas, tool calls,
// token usage, errors. No framework, no extra dependencies.

import "dotenv/config";
import http from "node:http";
import { readFile } from "node:fs/promises";
import Anthropic from "@anthropic-ai/sdk";
import { ask } from "./agent.js";

if (!process.env.NOTION_TOKEN) {
  console.error("NOTION_TOKEN is missing. Copy .env.example to .env and fill it in (see README.md).");
  process.exit(1);
}

const PORT = Number(process.env.PORT) || 3000;
const HOST = "127.0.0.1"; // local only: this server spends your API credits and reads your notes
const PAGE = new URL("../public/index.html", import.meta.url);

// One conversation per browser tab, kept in memory. Each holds the full message
// history so follow-up questions have context, exactly like the CLI.
const sessions = new Map();
const MAX_SESSIONS = 50;

function getSession(id) {
  if (!sessions.has(id)) {
    if (sessions.size >= MAX_SESSIONS) sessions.delete(sessions.keys().next().value); // drop the oldest
    sessions.set(id, { messages: [], busy: false });
  }
  return sessions.get(id);
}

function friendlyError(err) {
  if (err instanceof Anthropic.AuthenticationError) return "Anthropic auth failed: check ANTHROPIC_API_KEY.";
  if (err instanceof Anthropic.RateLimitError) return "Rate limited, try again in a moment.";
  if (err instanceof Anthropic.APIError) return `Anthropic API error ${err.status}: ${err.message}`;
  if (err?.code === "unauthorized") return "Notion rejected the token: check NOTION_TOKEN.";
  return `Error: ${err?.message ?? err}`;
}

// Only accept requests from this page, so another website open in the same
// browser can't make the server spend credits or read notes.
function sameOrigin(req) {
  const origin = req.headers.origin;
  const allowed = [`http://localhost:${PORT}`, `http://127.0.0.1:${PORT}`];
  return !origin || allowed.includes(origin);
}

async function readJson(req, limit = 20_000) {
  let body = "";
  for await (const chunk of req) {
    body += chunk;
    if (body.length > limit) throw new Error("Request too large");
  }
  return JSON.parse(body);
}

async function handleChat(req, res) {
  let input;
  try {
    input = await readJson(req);
  } catch {
    res.writeHead(400).end("Bad request");
    return;
  }
  const question = typeof input?.question === "string" ? input.question.trim() : "";
  const sessionId = typeof input?.session === "string" ? input.session.slice(0, 100) : "";
  if (!question || !sessionId) {
    res.writeHead(400).end("question and session are required");
    return;
  }

  const session = getSession(sessionId);
  if (session.busy) {
    res.writeHead(409).end("Still answering the previous question");
    return;
  }
  session.busy = true;

  res.writeHead(200, { "Content-Type": "application/x-ndjson; charset=utf-8", "Cache-Control": "no-store" });
  const send = (event) => {
    if (!res.writableEnded) res.write(JSON.stringify(event) + "\n");
  };

  session.messages.push({ role: "user", content: question });
  try {
    await ask(session.messages, send);
  } catch (err) {
    send({ type: "error", message: friendlyError(err) });
    session.messages.length = 0; // a half-finished turn would make the next request invalid
    send({ type: "reset" });
  } finally {
    session.busy = false;
    send({ type: "done" });
    res.end();
  }
}

const server = http.createServer(async (req, res) => {
  const { pathname } = new URL(req.url, "http://localhost");
  try {
    if (req.method === "GET" && pathname === "/") {
      res.writeHead(200, { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" });
      res.end(await readFile(PAGE));
      return;
    }
    if (!sameOrigin(req)) {
      res.writeHead(403).end("Forbidden");
      return;
    }
    if (req.method === "POST" && pathname === "/api/chat") return await handleChat(req, res);
    if (req.method === "POST" && pathname === "/api/new") {
      const { session } = await readJson(req);
      if (typeof session === "string") sessions.delete(session);
      res.writeHead(204).end();
      return;
    }
    res.writeHead(404).end("Not found");
  } catch (err) {
    console.error(err);
    if (!res.headersSent) res.writeHead(500).end("Server error");
  }
});

server.listen(PORT, HOST, () => {
  console.log(`Notion Notes Agent UI: http://localhost:${PORT}`);
});
