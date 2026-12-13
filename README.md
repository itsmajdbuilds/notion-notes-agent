# Notion Notes Agent

**An AI agent that answers questions from your Notion notes and cites the pages it used.**

Built with a hand-written agent loop on the Claude API (no agent framework), using two read-only Notion tools. Use it from a **web UI** or the terminal.

```
> what's the difference between a workflow and an agent?
→ search_notes({"query":"agents"})
→ read_page({"page":"https://app.notion.com/p/4328..."})
In your notes, a workflow is when *you* decide the steps in code ...
Sources: [10. Agents (preview)](https://app.notion.com/p/...)
```

## What it does

- **Searches, then reads.** Claude decides which pages to look for and open, the way a person would skim titles and then read the relevant ones.
- **Answers from your notes.** It says clearly when something isn't in the notes instead of making it up.
- **Cites its sources.** Every answer ends with links to the Notion pages it used.
- **Remembers the conversation.** You can ask follow-up questions.

## How it works

```
 You ──question──▶ agent loop ──messages + tool definitions──▶ Claude
                       ▲                                         │
                       │◀────── "call search_notes / read_page" ─┘
                       │
                  runs the tool ──▶ Notion API (read-only)
                       │
                       └── sends results back ... until Claude answers
```

| File | Role |
|---|---|
| [`src/agent.js`](src/agent.js) | The **agent loop**: call Claude → run the tools it asks for → send the results back → repeat until it answers, capped at 15 steps. |
| [`src/notion-tools.js`](src/notion-tools.js) | Tool **definitions** (what the model sees) and **implementations** (Notion API calls). Inputs are validated because model output is untrusted. |
| [`src/server.js`](src/server.js) | Local web server: streams agent events to the browser as JSON lines. No extra dependencies. |
| [`public/index.html`](public/index.html) | The chat UI: streaming answers, live tool steps ("Searching notes for …"), cited sources, token usage. |
| [`src/index.js`](src/index.js) | The terminal chat, with streaming output. |

**Model plans, code acts.** The model never touches Notion directly. It only *asks* for a tool. The code checks the input, runs the function and returns the result.

### Notable details

- **Streaming:** the answer appears as it is written.
- **Prompt caching:** repeated conversation history is about 10x cheaper. Run with `--verbose` to see cached tokens per step.
- **Chunked page reads:** long pages are returned in 20k-character chunks with a `next_offset`, so nothing is cut off silently.
- **Error recovery:** tool errors go back to the model as `is_error` results, so it can retry with a different search instead of crashing.
- **Prompt-injection guard:** the system prompt treats page content as data, not instructions.

## Run it yourself

You need Node 20+, a Notion workspace and a Claude API key.

1. Create an **internal integration** at https://www.notion.so/profile/integrations with **Read content** only, and copy its secret.
2. Share your notes pages with it: on a page, open **••• → Connections**, then add the integration. Sub-pages are included.
3. Copy `.env.example` to `.env` and fill in `NOTION_TOKEN` and `ANTHROPIC_API_KEY`.
4. Install and start it:
   ```
   npm install
   npm run ui                                   # web UI at http://localhost:3000
   npm start                                    # terminal chat
   npm start -- "summarize my embeddings notes" # one question
   npm start -- --verbose                       # show token usage per step
   ```

The agent only sees pages you share with the integration, and it can't change anything in your workspace.

## Ideas for next steps

- **Semantic search:** Notion search only matches titles. Embedding every page would let "how do I get my money back?" find "Refund policy".
- **Evals:** score the agent automatically against a set of questions with known answers.
- **Write access:** add a `create_note` tool that asks for confirmation before writing.

## License

[MIT](LICENSE)
