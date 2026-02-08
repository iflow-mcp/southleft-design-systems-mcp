#!/usr/bin/env node

/**
 * stdio-server.ts - MCP stdio server wrapper for design-systems-mcp
 * 
 * This wrapper allows the Cloudflare Workers-based MCP server to run
 * via stdio transport for local development and testing.
 */

import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import {
  loadEntries,
  getEntriesByCategory,
  getAllTags,
  SAMPLE_ENTRIES
} from "./lib/content-manager.js";
import { searchEntries as searchEntriesLocal } from "./lib/content-manager.js";
import { type Category } from "../types/content";

// Load content
async function loadActualContent() {
  try {
    loadEntries(SAMPLE_ENTRIES);
    console.error('✅ Loaded sample entries for stdio mode');
    return true;
  } catch (error) {
    console.error('❌ Failed to load sample entries:', error);
    return false;
  }
}

let contentLoaded = false;

async function ensureContentLoaded() {
  if (!contentLoaded) {
    await loadActualContent();
    contentLoaded = true;
  }
}

// Create MCP server instance
const server = new McpServer({
  name: "Design Systems Knowledge Base",
  version: "1.0.0",
});

// Tool: Search design knowledge
server.tool(
  "search_design_knowledge",
  {
    query: z.string().describe("Search query for design system knowledge. Results include source reliability indicators (Gold Standard, Authoritative, Reference, Example, Community) to help assess content quality."),
    category: z.enum(["components", "tokens", "patterns", "workflows", "guidelines", "general"])
      .optional()
      .describe("Filter by category"),
    tags: z.array(z.string()).optional().describe("Filter by tags"),
    limit: z.number().min(1).max(50).default(15).describe("Maximum number of results"),
  },
  async ({ query, category, tags, limit }) => {
    await ensureContentLoaded();

    // Use local search for testing
    const results = searchEntriesLocal({
      query,
      category: category as Category | undefined,
      tags,
      limit,
    });

    if (results.length === 0) {
      return {
        content: [{
          type: "text",
          text: "No design system knowledge found matching your search criteria."
        }],
      };
    }

    const formattedResults = results.map((entry, index) =>
      `<strong>🔍 ${index + 1}. ${entry.title}</strong>

<em>📂 Category:</em> ${entry.metadata.category}
<em>🏷️ System:</em> ${entry.metadata.system || "N/A"}
<em>🔖 Tags:</em> ${entry.metadata.tags.join(", ")}
<em>⭐ Confidence:</em> ${entry.metadata.confidence}
<em>🔗 Source:</em> <a href="${entry.source?.location || entry.metadata?.source_url || "#"}" target="_blank">${entry.source?.location || entry.metadata?.source_url || "N/A"}</a>

${entry.content.slice(0, 1000)}${entry.content.length > 1000 ? "..." : ""}

<hr style="border: none; border-top: 1px solid #373a40; margin: 16px 0;">`
    ).join("\n\n");

    return {
      content: [{
        type: "text",
        text: `<strong>🔍 FOUND ${results.length} RESULT${results.length === 1 ? "" : "S"}</strong>

${formattedResults}`
      }],
    };
  }
);

// Tool: Search chunks
server.tool(
  "search_chunks",
  {
    query: z.string().describe("Search query for specific information"),
    limit: z.number().min(1).max(20).default(8).describe("Maximum number of chunks"),
  },
  async ({ query, limit }) => {
    await ensureContentLoaded();

    const entries = searchEntriesLocal({ query, limit });

    const results: Array<{ entry: any; chunk: any; score: number }> = [];
    for (const entry of entries) {
      if (entry.content) {
        results.push({
          entry,
          chunk: {
            id: 'content-0',
            text: entry.content.substring(0, 1000),
            metadata: { section: 'Content', chunkIndex: 0 }
          },
          score: 1.0
        });
      }
    }

    if (results.length === 0) {
      return {
        content: [{
          type: "text",
          text: "No specific information found matching your query."
        }],
      };
    }

    const formattedChunks = results.map((result, index) => {
      const sourceLink = result.entry.source?.location || result.entry.metadata?.source_url || "N/A";

      const cleanText = result.chunk.text
        .replace(/^[-*•]\s*/gm, '')
        .replace(/\n{3,}/g, '\n\n')
        .replace(/^\s+|\s+$/gm, '')
        .trim();

      return `<div style="margin-bottom: 20px; padding: 16px; background: #2c2e33; border-radius: 8px; border-left: 3px solid #339af0;">
<strong style="color: #339af0; font-size: 14px; text-transform: uppercase; letter-spacing: 0.5px;">${result.chunk.metadata?.section || "Insight"}</strong> <span style="color: #909296; font-size: 14px;">from ${sourceLink}</span>

<div style="margin-top: 12px; line-height: 1.6; color: #c1c2c5;">${cleanText}</div>
</div>`;
    }).join("\n");

    return {
      content: [{
        type: "text",
        text: `<strong>🎯 FOUND ${results.length} RELEVANT CHUNK${results.length === 1 ? "" : "S"}</strong>

${formattedChunks}`
      }],
    };
  }
);

// Tool: Browse by category
server.tool(
  "browse_by_category",
  {
    category: z.enum(["components", "tokens", "patterns", "workflows", "guidelines", "general"])
      .describe("Category to browse"),
  },
  async ({ category }) => {
    await ensureContentLoaded();

    const categoryEntries = getEntriesByCategory(category);

    if (categoryEntries.length === 0) {
      return {
        content: [{
          type: "text",
          text: `No entries found in category: ${category}`
        }],
      };
    }

    const formattedEntries = categoryEntries.map(entry =>
      `**${entry.title}**\nTags: ${entry.metadata.tags.join(", ")}\nSystem: ${entry.metadata.system || "N/A"}`
    ).join("\n\n");

    return {
      content: [{
        type: "text",
        text: `${categoryEntries.length} ENTR${categoryEntries.length === 1 ? "Y" : "IES"} IN "${category.toUpperCase()}":\n\n${formattedEntries}`
      }],
    };
  }
);

// Tool: Get all tags
server.tool(
  "get_all_tags",
  {},
  async () => {
    await ensureContentLoaded();

    const tags = getAllTags();
    return {
      content: [{
        type: "text",
        text: `AVAILABLE TAGS (${tags.length}): ${tags.join(", ")}`
      }],
    };
  }
);

// Start stdio server
async function main() {
  console.error('🚀 Starting Design Systems MCP Server (stdio mode)...');
  const transport = new StdioServerTransport();
  await server.connect(transport);
  console.error('✅ MCP Server running on stdio');
}

main().catch((error) => {
  console.error('❌ Fatal error starting server:', error);
  process.exit(1);
});
