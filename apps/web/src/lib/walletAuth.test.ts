import assert from "node:assert/strict";
import { describe, it } from "node:test";

import type { AppSocket } from "./socket.ts";
import { proveWallet } from "./walletAuth.ts";

const ADDRESS = "0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
const SIWE =
  "localhost:3000 wants you to sign in with your Ethereum account:\n0xAaAaAAAAaAAAAAAAAAaaAAAAAaaAAaaaAAAAAAAa\n\nSign in to TheBingoFi with this wallet.\n\nURI: http://localhost:3000\nVersion: 1\nChain ID: 91342\nNonce: abc123def456\nIssued At: 2026-10-04T12:00:00.000Z";

/** A socket whose wallet:nonce ack is `reply`; records every emit. */
function fakeSocket(reply: unknown): { socket: Pick<AppSocket, "emit">; sent: { event: string; payload: unknown }[] } {
  const sent: { event: string; payload: unknown }[] = [];
  const socket = {
    emit(event: string, payload: unknown, ack: (res: unknown) => void) {
      sent.push({ event, payload });
      ack(reply);
      return socket;
    },
  };
  return { socket: socket as unknown as Pick<AppSocket, "emit">, sent };
}

describe("proveWallet", () => {
  it("asks for a challenge for the address and purpose, then signs the server's message verbatim", async () => {
    const { socket, sent } = fakeSocket({ ok: true, nonce: "abc123def456", message: SIWE });
    const signed: string[] = [];
    const proof = await proveWallet(socket, ADDRESS, "login", async (message) => {
      signed.push(message);
      return "0xsig";
    });

    assert.deepEqual(sent, [{ event: "wallet:nonce", payload: { address: ADDRESS, purpose: "login" } }]);
    assert.deepEqual(signed, [SIWE]);
    assert.deepEqual(proof, { ok: true, message: SIWE, signature: "0xsig" });
  });

  it("a refused challenge carries the server's code and never prompts the wallet", async () => {
    const { socket } = fakeSocket({ ok: false, error: "Origin not allowed", code: "ORIGIN_NOT_ALLOWED" });
    let prompted = false;
    const proof = await proveWallet(socket, ADDRESS, "link", async () => {
      prompted = true;
      return "0xsig";
    });

    assert.equal(prompted, false);
    assert.deepEqual(proof, { ok: false, stage: "challenge", error: "Origin not allowed", code: "ORIGIN_NOT_ALLOWED" });
  });

  it("a rejected signature resolves (never throws) with stage 'sign'", async () => {
    const { socket } = fakeSocket({ ok: true, nonce: "n", message: SIWE });
    const rejected = await proveWallet(socket, ADDRESS, "link", () => Promise.reject(new Error("User rejected")));
    assert.deepEqual(rejected, { ok: false, stage: "sign", error: "User rejected" });

    const opaque = await proveWallet(socket, ADDRESS, "link", () => Promise.reject("nope"));
    assert.deepEqual(opaque, { ok: false, stage: "sign", error: "Wallet signature failed" });
  });
});
