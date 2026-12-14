import assert from "node:assert/strict";
import { test } from "node:test";

import { clientNetwork, ipGroup } from "./clientIp.ts";

test("ipGroup: IPv4 stays whole, IPv6 groups by /64 however it is written", () => {
  assert.equal(ipGroup("198.51.100.7"), "198.51.100.7");
  assert.equal(ipGroup("::ffff:198.51.100.7"), "198.51.100.7");
  const net = "2001:db8:abcd:12::/64";
  for (const ip of [
    "2001:db8:abcd:12::1",
    "2001:db8:abcd:12::2",
    "2001:0DB8:abcd:0012:ffff:1:2:3",
    "2001:db8:abcd:12:a::b%eth0",
  ]) {
    assert.equal(ipGroup(ip), net, ip);
  }
  assert.notEqual(ipGroup("2001:db8:abcd:13::1"), net);
  assert.equal(ipGroup("2001:db8::1"), "2001:db8:0:0::/64");
});

test("clientNetwork: the proxy's last X-Forwarded-For hop, else the peer; loopback is never limited", () => {
  assert.equal(clientNetwork("203.0.113.1, 198.51.100.7", "10.0.0.2"), "198.51.100.7");
  assert.equal(clientNetwork("198.51.100.7", "10.0.0.2"), "198.51.100.7"); // X-Real-IP style
  assert.equal(clientNetwork(undefined, "2001:db8:1:2::9"), "2001:db8:1:2::/64");
  assert.equal(clientNetwork(undefined, "127.0.0.1"), undefined);
  assert.equal(clientNetwork(undefined, "::1"), undefined);
  assert.equal(clientNetwork(undefined, "::ffff:127.0.0.1"), undefined);
});
