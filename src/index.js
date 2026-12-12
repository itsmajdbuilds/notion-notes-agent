// Terminal chat: type a question about your notes, get an answer with sources.
//   npm start              -> interactive chat
//   npm start -- "question" -> answer one question and exit

import "dotenv/config";
import readline from "node:readline/promises";
import Anthropic from "@anthropic-ai/sdk";
import { ask } from "./agent.js";

if (!process.env.NOTION_TOKEN) {
  console.error("NOTION_TOKEN is missing. Copy .env.example to .env and fill it in (see README.md).");
  process.exit(1);
}

const dim = (s) => `\x1b[2m${s}\x1b[0m`;
const showDetails = process.argv.includes("--verbose");

function onEvent(e) {
  if (e.type === "text") process.stdout.write(e.delta);
  if (e.type === "tool") console.log(dim(`\n→ ${e.name}(${JSON.stringify(e.input)})`));
  if (e.type === "error") console.log(`\n[${e.message}]`);
  if (e.type === "usage" && showDetails) {
    const u = e.usage;
    console.log(dim(`\n  tokens: in ${u.input_tokens} · cached ${u.cache_read_input_tokens ?? 0} · out ${u.output_tokens}`));
  }
}

async function answer(messages, question) {
  messages.push({ role: "user", content: question });
  try {
    await ask(messages, onEvent);
  } catch (err) {
    if (err instanceof Anthropic.AuthenticationError) console.error("\nAnthropic auth failed: check ANTHROPIC_API_KEY.");
    else if (err instanceof Anthropic.RateLimitError) console.error("\nRate limited, try again in a moment.");
    else if (err instanceof Anthropic.APIError) console.error(`\nAnthropic API error ${err.status}: ${err.message}`);
    else if (err?.code === "unauthorized") console.error("\nNotion rejected the token: check NOTION_TOKEN.");
    else console.error("\nError:", err.message ?? err);
    messages.length = 0; // start fresh: a half-finished turn would make the next request invalid
  }
  console.log("\n");
}

const oneShot = process.argv.slice(2).filter((a) => a !== "--verbose").join(" ").trim();
const messages = [];

if (oneShot) {
  await answer(messages, oneShot);
} else {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  console.log('Ask about your Notion notes. "/new" starts a new conversation, "/exit" quits.\n');
  while (true) {
    const q = (await rl.question("> ")).trim();
    if (!q) continue;
    if (q === "/exit") break;
    if (q === "/new") { messages.length = 0; console.log("(new conversation)\n"); continue; }
    await answer(messages, q);
  }
  rl.close();
}
