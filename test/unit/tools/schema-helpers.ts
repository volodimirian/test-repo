import type { z } from "zod";

/** The fields that a schema's error names, in order. Empty when the input is valid. */
export function invalidFields(schema: z.ZodType, input: unknown): string[] {
  const issues = schema.safeParse(input).error?.issues ?? [];
  const fields = issues.flatMap((issue) =>
    issue.code === "unrecognized_keys" ? issue.keys : [issue.path.join(".")],
  );
  return [...new Set(fields)];
}
