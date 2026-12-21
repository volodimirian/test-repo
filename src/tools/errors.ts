import type { CallToolResult } from "@modelcontextprotocol/server";

/** Turns any thrown error into the tool result the LLM reads: `CODE: message`. */
export function toToolError(_error: unknown): CallToolResult {
  // Step 1, agent C: one message per business error code.
  return {
    isError: true,
    content: [{ type: "text", text: "INTERNAL_ERROR: Not implemented yet." }],
  };
}
