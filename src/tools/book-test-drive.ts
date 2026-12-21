import type { RegisterTool } from "../contracts/tools.js";
import {
  BOOK_TEST_DRIVE_DESCRIPTION,
  BOOK_TEST_DRIVE_NAME,
  bookTestDriveInput,
  bookTestDriveOutput,
} from "./book-test-drive.schema.js";
import { toToolError } from "./errors.js";

export const registerBookTestDrive: RegisterTool = (server, _deps) => {
  server.registerTool(
    BOOK_TEST_DRIVE_NAME,
    {
      description: BOOK_TEST_DRIVE_DESCRIPTION,
      inputSchema: bookTestDriveInput,
      outputSchema: bookTestDriveOutput,
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true },
    },
    // Step 2, agent E.
    async () => toToolError(new Error("Not implemented")),
  );
};
