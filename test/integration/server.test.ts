import { expect, test } from "vitest";
import { connectTestClient } from "../helpers/client.js";

test("lists both tools, and every tool and input field has a description", async () => {
  const client = await connectTestClient();
  const { tools } = await client.listTools();

  expect(tools.map((tool) => tool.name).sort()).toEqual(["book_test_drive", "search_inventory"]);
  for (const tool of tools) {
    expect(tool.description).toBeTruthy();
    for (const [field, schema] of Object.entries(tool.inputSchema.properties ?? {})) {
      expect(schema, `${tool.name}.${field}`).toHaveProperty("description");
    }
  }
});
