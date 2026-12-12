// The agent's tools: plain functions that talk to the Notion API.
// The model never calls Notion itself. It asks for a tool by name, agent.js
// runs the matching function below, and the result goes back to the model.
// Both tools are read-only: nothing here can change your workspace.

import { Client, extractPageId, isFullPage } from "@notionhq/client";

const notion = new Client({ auth: process.env.NOTION_TOKEN });

const PAGE_CHUNK = 20_000; // characters of a page returned per read_page call

// 1) Tool definitions: what the model sees (name, when to use it, input schema).
//    The descriptions are prompts: they are how the model decides which tool to call.
export const toolDefs = [
  {
    name: "search_notes",
    description:
      "Search the user's Notion notes by page title. Returns matching pages with their id, " +
      "title, URL and last edit time. Notion matches titles, not page text, so try a few " +
      "short keyword variations (e.g. 'embeddings', 'RAG', 'vector') before concluding a " +
      "topic isn't in the notes. An empty query lists recently edited pages.",
    eager_input_streaming: true,
    input_schema: {
      type: "object",
      properties: {
        query: { type: "string", description: "A few keywords likely to appear in a page title." },
      },
      required: ["query"],
      additionalProperties: false,
    },
  },
  {
    name: "read_page",
    description:
      "Read the full content of one Notion page as markdown, by page id or URL from " +
      "search_notes. Sub-pages appear as <page url=...> tags; read them too when relevant. " +
      `Long pages come in ${PAGE_CHUNK}-character chunks: pass the returned next_offset to continue.`,
    eager_input_streaming: true,
    input_schema: {
      type: "object",
      properties: {
        page: { type: "string", description: "Notion page id or URL." },
        offset: { type: "integer", description: "Character offset to continue from. Default 0." },
      },
      required: ["page"],
      additionalProperties: false,
    },
  },
];

// 2) Tool implementations.

function pageTitle(page) {
  const titleProp = Object.values(page.properties).find((p) => p.type === "title");
  return titleProp?.title.map((t) => t.plain_text).join("") || "(untitled)";
}

async function searchNotes({ query }) {
  const res = await notion.search({
    query,
    filter: { property: "object", value: "page" },
    page_size: 15,
  });
  const pages = res.results.filter(isFullPage).map((p) => ({
    id: p.id,
    title: pageTitle(p),
    url: p.url,
    last_edited: p.last_edited_time.slice(0, 10),
  }));
  return pages.length ? pages : { results: [], note: "No page titles matched. Try other keywords." };
}

async function readPage({ page, offset = 0 }) {
  const pageId = extractPageId(page) ?? page;
  const res = await notion.pages.retrieveMarkdown({ page_id: pageId });
  const text = res.markdown;
  const end = offset + PAGE_CHUNK;
  return {
    id: res.id,
    content: text.slice(offset, end),
    // Never cut a page silently: tell the model there is more and how to get it.
    ...(end < text.length && { next_offset: end, remaining_chars: text.length - end }),
    ...(res.truncated && { warning: "Notion truncated this page; some blocks are missing." }),
  };
}

// 3) The dispatcher agent.js uses: tool name -> function, plus input checks.
//    Model output is untrusted, so check the input before running anything.
export async function runTool(name, input) {
  if (name === "search_notes") {
    if (typeof input?.query !== "string") throw new Error("query must be a string");
    return searchNotes(input);
  }
  if (name === "read_page") {
    if (typeof input?.page !== "string" || !input.page) throw new Error("page must be a page id or URL");
    if (input.offset !== undefined && !(Number.isInteger(input.offset) && input.offset >= 0)) {
      throw new Error("offset must be a non-negative integer");
    }
    return readPage(input);
  }
  throw new Error(`Unknown tool: ${name}`);
}
