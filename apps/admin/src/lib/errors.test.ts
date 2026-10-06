import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { AdminApiError } from "./api.ts";
import { errorMessage } from "./errors.ts";

describe("errorMessage", () => {
  it("uses a hint for known codes and keeps the code visible", () => {
    assert.equal(
      errorMessage(new AdminApiError("FORBIDDEN", "role owner required", 403)),
      "Your role does not allow this. [FORBIDDEN]",
    );
  });

  it("falls back to the server diagnostic", () => {
    assert.equal(
      errorMessage(new AdminApiError("INVALID_NICKNAME", "nickname too long", 400)),
      "nickname too long [INVALID_NICKNAME]",
    );
  });

  it("names an unreachable server", () => {
    assert.equal(errorMessage(new AdminApiError("INTERNAL", "fetch failed", 0)), "Server unreachable: fetch failed");
  });

  it("recognizes wallet rejections", () => {
    const rejected = new Error("User rejected the request.\n\nDetails: ...");
    assert.equal(errorMessage(rejected), "The request was rejected in the wallet.");
    const named = new Error("x");
    named.name = "UserRejectedRequestError";
    assert.equal(errorMessage(named), "The request was rejected in the wallet.");
  });

  it("keeps the first line of other errors", () => {
    assert.equal(errorMessage(new Error("boom\nstack-ish detail")), "boom");
    assert.equal(errorMessage("weird"), "Unknown error.");
  });
});
