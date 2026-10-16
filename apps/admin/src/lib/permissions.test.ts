import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { can, isAdminRole, type AdminAction } from "./permissions.ts";

const ADMIN_ACTIONS: readonly AdminAction[] = [
  "player.ban",
  "player.points",
  "player.rename",
  "flag.resolve",
  "plaza.delete",
  "club.moderate",
  "announcement.edit",
  "metrics.exclude",
];
const OWNER_ACTIONS: readonly AdminAction[] = ["admins.manage", "season.create"];

describe("can", () => {
  it("viewer is read only", () => {
    for (const action of [...ADMIN_ACTIONS, ...OWNER_ACTIONS]) assert.equal(can("viewer", action), false, action);
  });

  it("admin moderates but can't manage admins or seasons", () => {
    for (const action of ADMIN_ACTIONS) assert.equal(can("admin", action), true, action);
    for (const action of OWNER_ACTIONS) assert.equal(can("admin", action), false, action);
  });

  it("owner can do everything", () => {
    for (const action of [...ADMIN_ACTIONS, ...OWNER_ACTIONS]) assert.equal(can("owner", action), true, action);
  });

  it("no role can do nothing", () => {
    assert.equal(can(null, "player.ban"), false);
    assert.equal(can(undefined, "season.create"), false);
  });
});

describe("isAdminRole", () => {
  it("accepts only the three roles", () => {
    assert.equal(isAdminRole("owner"), true);
    assert.equal(isAdminRole("admin"), true);
    assert.equal(isAdminRole("viewer"), true);
    assert.equal(isAdminRole("root"), false);
    assert.equal(isAdminRole(undefined), false);
  });
});
