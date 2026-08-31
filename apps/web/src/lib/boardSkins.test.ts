import assert from "node:assert/strict";
import { test } from "node:test";

import type { SkillMetadataResponse } from "@thebingofi/protocol";

import { boardSkinsFrom } from "./boardSkins.ts";

function meta(name: string, featuredNumber?: number): SkillMetadataResponse {
  return {
    name,
    description: `${name} description`,
    image: `https://example.test/${name}.png`,
    attributes: featuredNumber === undefined ? [] : [{ trait_type: "Featured Number", value: featuredNumber }],
  };
}

test("boardSkinsFrom resolves an owned skill's Featured Number to a skin", () => {
  const metadata = new Map([[5, meta("Wild Daub", 13)]]);
  const balances = new Map([[5, 3n]]);
  const skins = boardSkinsFrom(metadata, balances);
  assert.deepEqual(skins.get(13), { imageUrl: "https://example.test/Wild Daub.png", skillName: "Wild Daub" });
  assert.equal(skins.size, 1);
});

test("boardSkinsFrom breaks a Featured Number tie deterministically in favor of the lowest skillId", () => {
  const metadata = new Map([
    [7, meta("Higher Id", 4)],
    [2, meta("Lower Id", 4)],
  ]);
  const balances = new Map([
    [7, 1n],
    [2, 1n],
  ]);
  const skins = boardSkinsFrom(metadata, balances);
  assert.equal(skins.get(4)?.skillName, "Lower Id");
  assert.equal(skins.size, 1);
});

test("boardSkinsFrom excludes a skill with a zero (or missing) balance", () => {
  const metadata = new Map([
    [1, meta("Zero Balance", 8)],
    [2, meta("No Balance Entry", 9)],
    [3, meta("Owned", 10)],
  ]);
  const balances = new Map([
    [1, 0n],
    [3, 1n],
  ]);
  const skins = boardSkinsFrom(metadata, balances);
  assert.equal(skins.has(8), false);
  assert.equal(skins.has(9), false);
  assert.equal(skins.get(10)?.skillName, "Owned");
  assert.equal(skins.size, 1);
});

test("boardSkinsFrom contributes no skin for an owned skill without a Featured Number attribute", () => {
  const metadata = new Map([[1, meta("No Featured Number")]]);
  const balances = new Map([[1, 1n]]);
  const skins = boardSkinsFrom(metadata, balances);
  assert.equal(skins.size, 0);
});
