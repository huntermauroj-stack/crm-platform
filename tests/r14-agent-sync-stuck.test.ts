import "./setup";
import assert from "node:assert/strict";
import { test } from "node:test";
import { syncAgentFeed } from "@/lib/agent-feed";
import { readConfig, writeConfig } from "@/lib/config";

const url = "https://example.com/feed";

test("syncAgentFeed starts after a missing or blank feed URL is configured", async (t) => {
  const request = t.mock.method(globalThis, "fetch", async () => Response.json({}));
  for (const agentFeedUrl of [undefined, "   "]) {
    writeConfig({ agentFeedUrl });
    await syncAgentFeed();
  }
  assert.equal(request.mock.callCount(), 0);

  writeConfig({ agentFeedUrl: url });
  const first = syncAgentFeed();
  assert.equal(syncAgentFeed(), first);
  await first;
  assert.equal(request.mock.callCount(), 2);
  assert.equal(readConfig().agentFeedLastSync?.error, undefined);

  await syncAgentFeed();
  assert.equal(request.mock.callCount(), 4);
});

test("syncAgentFeed can retry when fetch throws synchronously", async (t) => {
  writeConfig({ agentFeedUrl: url });
  const request = t.mock.method(globalThis, "fetch", async () => Response.json({}));
  request.mock.mockImplementationOnce(() => {
    throw new Error("Feed unavailable");
  });

  await syncAgentFeed();
  assert.equal(readConfig().agentFeedLastSync?.error, "Feed unavailable");
  await syncAgentFeed();
  assert.equal(request.mock.callCount(), 3);
  assert.equal(readConfig().agentFeedLastSync?.error, undefined);
});
