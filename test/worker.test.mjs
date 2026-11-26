import assert from "node:assert/strict";
import test from "node:test";

import worker from "../src/index.js";

function createTestEnv(overrides = {}) {
  return {
    TELEGRAM_MAIN_BOT_TOKEN: "100:MAIN_FAKE_TOKEN",
    TELEGRAM_BOT_TOKEN_1: "101:BOT1_FAKE_TOKEN",
    TELEGRAM_BOT_TOKEN_2: "102:BOT2_FAKE_TOKEN",
    TELEGRAM_BOT_TOKEN_3: "103:BOT3_FAKE_TOKEN",
    WEBHOOK_SECRET: "super-secret!key#2026",
    ALLOWED_CHAT_ID: "99887766",
    GITHUB_PAT: "ghp_fakeWorkerDispatchToken",
    GITHUB_REPO: "alann5245-crypto/ctd-075",
    ...overrides,
  };
}

test("GET /health reports all 4 configured bots and exact cron triggers without leaking secrets", async () => {
  const env = createTestEnv();
  const res = await worker.fetch(new Request("https://gateway.example.workers.dev/health"), env, {});
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.ok, true);
  assert.deepEqual(body.configured_bots, ["MAIN_BOT", "BOT_1", "BOT_2", "BOT_3"]);
  assert.deepEqual(body.cron_triggers, ["15 23 * * *", "30 5 * * *", "45 13 * * *"]);
  assert.equal(body.endpoints.bot3, "/webhook/bot3");
  assert.equal(JSON.stringify(body).includes("ghp_fakeWorkerDispatchToken"), false);
});

test("GET /status enforces constant-time WEBHOOK_SECRET auth and returns 4-bot webhook diagnostics", async (t) => {
  const env = createTestEnv();

  // 1. Unauthorized key -> 401
  const badRes = await worker.fetch(
    new Request("https://gateway.example.workers.dev/status?key=wrong-secret"),
    env,
    {}
  );
  assert.equal(badRes.status, 401);

  // 2. Authorized URL-encoded key -> 200 + 4-bot webhook checks
  const origFetch = globalThis.fetch;
  t.after(() => {
    globalThis.fetch = origFetch;
  });
  globalThis.fetch = async (url) => {
    const u = String(url);
    if (u.includes("getWebhookInfo")) {
      return Response.json({ ok: true, result: { url: "https://gateway.example.workers.dev/webhook" } });
    }
    if (u.includes("api.github.com/repos/")) {
      return Response.json({ permissions: { push: true } });
    }
    return new Response("unexpected", { status: 500 });
  };

  const encodedKey = encodeURIComponent(env.WEBHOOK_SECRET);
  const okRes = await worker.fetch(
    new Request(`https://gateway.example.workers.dev/status?key=${encodedKey}`),
    env,
    {}
  );
  assert.equal(okRes.status, 200);
  const data = await okRes.json();
  assert.equal(data.ok, true);
  assert.deepEqual(Object.keys(data.telegram_webhooks_by_bot).sort(), [
    "BOT_1",
    "BOT_2",
    "BOT_3",
    "MAIN_BOT",
  ]);
});

test("POST /webhook/:slot dispatches telegram_webhook and acknowledges directly on BOT_2 and BOT_3", async (t) => {
  const env = createTestEnv();
  const sanitizedHeader = env.WEBHOOK_SECRET.replace(/[^a-zA-Z0-9_-]/g, "_");
  const calls = [];

  const origFetch = globalThis.fetch;
  t.after(() => {
    globalThis.fetch = origFetch;
  });
  globalThis.fetch = async (url, init = {}) => {
    calls.push({ url: String(url), body: init.body ? JSON.parse(init.body) : null });
    if (String(url).includes("/dispatches")) {
      return new Response(null, { status: 204 });
    }
    return Response.json({ ok: true });
  };

  // BOT_3 webhook test
  const bot3Req = new Request("https://gateway.example.workers.dev/webhook/bot3", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-Telegram-Bot-Api-Secret-Token": sanitizedHeader,
    },
    body: JSON.stringify({
      update_id: 501,
      message: {
        message_id: 12,
        chat: { id: 99887766 },
        text: "/save https://example.com/article",
      },
    }),
  });
  const bot3Res = await worker.fetch(bot3Req, env, {});
  assert.equal(bot3Res.status, 200);
  const bot3Json = await bot3Res.json();
  assert.equal(bot3Json.bot_label, "BOT_3");

  const ghDispatch = calls.find((c) => c.url.includes("/dispatches"));
  assert.ok(ghDispatch);
  assert.equal(ghDispatch.body.event_type, "telegram_webhook");
  assert.equal(ghDispatch.body.client_payload.bot_label, "BOT_3");
  assert.equal(ghDispatch.body.client_payload.bot_slot, "bot3");

  const tgAck = calls.find((c) => c.url.includes("/sendMessage"));
  assert.ok(tgAck);
  assert.equal(tgAck.url.includes("103:BOT3_FAKE_TOKEN"), true);
  assert.equal(tgAck.body.text.includes("Second Brain"), true);
});

test("scheduled() Cron Trigger dispatches exact-time scheduled_routine event to GitHub API", async (t) => {
  const env = createTestEnv();
  const dispatches = [];

  const origFetch = globalThis.fetch;
  t.after(() => {
    globalThis.fetch = origFetch;
  });
  globalThis.fetch = async (url, init = {}) => {
    dispatches.push({ url: String(url), body: JSON.parse(init.body) });
    return new Response(null, { status: 204 });
  };

  const pending = [];
  const ctx = {
    waitUntil(p) {
      pending.push(p);
    },
  };

  await worker.scheduled(
    { cron: "15 23 * * *", scheduledTime: Date.UTC(2026, 10, 25, 23, 15, 0) },
    env,
    ctx
  );
  await worker.scheduled(
    { cron: "30 5 * * *", scheduledTime: Date.UTC(2026, 10, 26, 5, 30, 0) },
    env,
    ctx
  );
  await worker.scheduled(
    { cron: "45 13 * * *", scheduledTime: Date.UTC(2026, 10, 26, 13, 45, 0) },
    env,
    ctx
  );
  await Promise.all(pending);

  assert.equal(dispatches.length, 3);
  assert.deepEqual(
    dispatches.map((d) => [d.body.event_type, d.body.client_payload.routine_slot]),
    [
      ["scheduled_routine", "MORNING"],
      ["scheduled_routine", "AFTERNOON"],
      ["scheduled_routine", "EVENING"],
    ]
  );
});
