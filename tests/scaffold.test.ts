import { describe, expect, it } from "vitest";
import { sameview } from "../packages/core/src/index.js";

describe("SameView scaffold", () => {
  it("exports the package identity", () => expect(sameview).toBe("SameView"));
});
