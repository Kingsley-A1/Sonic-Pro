import assert from "node:assert/strict";
import { createServer, type RequestListener } from "node:http";
import type { AddressInfo } from "node:net";
import { test } from "node:test";
import { Patience, choosePlan, download } from "../lib/loader.ts";

async function served(handler: RequestListener, run: (url: string) => Promise<void>) {
  const server = createServer(handler).listen(0);
  try {
    await run(`http://localhost:${(server.address() as AddressInfo).port}/`);
  } finally {
    server.closeAllConnections();
    server.close();
  }
}

test("mobile data never pays for the full set", () => {
  assert.deepEqual(choosePlan(true, 8, { type: "cellular", effectiveType: "4g" }).layers, [1, 3]);
  assert.deepEqual(choosePlan(true, 8, { type: "wifi", effectiveType: "4g" }).layers, [0, 1, 2, 3]);
  assert.deepEqual(choosePlan(true, 2, { type: "wifi", effectiveType: "4g" }).layers, [1, 3]);
  assert.deepEqual(choosePlan(true, undefined).layers, [1, 3]); // iPhone
  assert.deepEqual(choosePlan(false, 8).layers, [0, 1, 2, 3]);
  assert.deepEqual(choosePlan(false, 8, { saveData: true }).layers, [2]);
  assert.deepEqual(choosePlan(true, 4, { effectiveType: "slow-2g" }).layers, [2]);
});

test("a download that stops arriving is abandoned", () =>
  served(
    (_, res) => void res.writeHead(200).write("half of it"),
    async (url) => {
      await assert.rejects(download(url, 150));
    },
  ));

test("a download that is slow but moving is left alone", () =>
  served(
    (_, res) => {
      let n = 0;
      const id = setInterval(() => (n++ < 6 ? res.write("x") : (clearInterval(id), res.end())), 80);
    },
    async (url) => assert.equal((await download(url, 250)).byteLength, 6), // 480 ms in all, longer than the limit
  ));

test("a failure is retried, and the player is told when it clears", async () => {
  let asked = 0;
  await served(
    (_, res) => void res.writeHead(++asked < 2 ? 503 : 200).end("ok"),
    async (url) => {
      const said: boolean[] = [];
      const patience = new Patience((stuck) => said.push(stuck));
      const got = patience.until(() => download(url));
      setTimeout(() => patience.hurry(), 100); // as "Try again" does
      assert.equal((await got).byteLength, 2);
      assert.deepEqual(said, [true, false]);
    },
  );
});

test("a refusal from the host's bot check is retried, not taken as final", async () => {
  let asked = 0;
  await served(
    (_, res) => void res.writeHead(++asked < 2 ? 403 : 200).end("ok"),
    async (url) => {
      const patience = new Patience(() => {});
      const got = patience.until(() => download(url));
      setTimeout(() => patience.hurry(), 100);
      assert.equal((await got).byteLength, 2);
    },
  );
});

test("a file that doesn't exist is not asked for again", async () => {
  let asked = 0;
  await served(
    (_, res) => void (asked++, res.writeHead(404).end()),
    async (url) => {
      await assert.rejects(new Patience(() => {}).until(() => download(url)));
      assert.equal(asked, 1);
    },
  );
});
