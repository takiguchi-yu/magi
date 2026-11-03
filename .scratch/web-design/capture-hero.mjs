// README のヒーローイメージを撮る。架空の決議を返す fetch に差し替えて、可決の画面を撮る（Gemini は呼ばない）。
// 使い方は .scratch/web-design/spec.md の「README の画像の撮り直し」にある。
import { writeFileSync } from "node:fs";

const [port, url, out] = process.argv.slice(2);
const targets = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
const page = targets.find((t) => t.type === "page");
const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((r) => ws.addEventListener("open", r, { once: true }));

let seq = 0;
const pending = new Map();
ws.addEventListener("message", (e) => {
  const msg = JSON.parse(e.data);
  if (msg.id !== undefined && pending.has(msg.id)) {
    pending.get(msg.id)(msg);
    pending.delete(msg.id);
  }
});
const send = (method, params = {}) =>
  new Promise((resolve) => {
    const id = ++seq;
    pending.set(id, resolve);
    ws.send(JSON.stringify({ id, method, params }));
  });
const evaluate = async (expression) => {
  const res = await send("Runtime.evaluate", {
    expression,
    awaitPromise: true,
    returnByValue: true,
  });
  if (res.result.exceptionDetails) throw new Error(JSON.stringify(res.result.exceptionDetails));
  return res.result.result.value;
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

await send("Page.enable");
await send("Runtime.enable");
await send("Emulation.setDeviceMetricsOverride", {
  width: 1200,
  height: 1100,
  deviceScaleFactor: 2,
  mobile: false,
});
await send("Page.navigate", { url });
await sleep(5000);

// README の議案の例と同じ議案で、劇中の画面と同じく CASPER-3 だけが否定する例
await evaluate(`
  window.fetch = async () => new Response(JSON.stringify({
    proposition: "週 1 回の在宅勤務を週 3 回に増やす",
    voting_rule: "MAJORITY",
    final_decision: "PASSED",
    user_conditions: ["週 1 回は対面で進捗を共有する"],
    units: [
      { id: "LOGIC", threshold: 1, score: 3, verdict: "APPROVE", reasoning: "通勤の時間が減り、作業に回せる時間が増える。", condition: null, model: "gemini-3.8-flash" },
      { id: "GUARDIAN", threshold: 1, score: 1, verdict: "APPROVE", reasoning: "戻すのは容易で、失敗しても損失は小さい。", condition: "週 1 回は対面で進捗を共有する", model: "gemini-3.8-flash" },
      { id: "VISIONARY", threshold: 1, score: -2, verdict: "DENY", reasoning: "偶然の会話から生まれる発想の機会が減る。", condition: null, model: "gemini-3.8-flash" }
    ]
  }), { status: 200, headers: { "content-type": "application/json" } });
  const ta = document.querySelector("#proposition");
  Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value").set.call(ta, "週 1 回の在宅勤務を週 3 回に増やす");
  ta.dispatchEvent(new Event("input", { bubbles: true }));
  "ok";
`);
await sleep(300);
await evaluate(`document.querySelector("button[type=submit]").click(); "ok"`);
// 離反の演出（spec.md の D11・D13）が終わって警告文が出るまで待つ
await sleep(3000);

// 開発サーバーの印（左下の N）を消し、入力欄のフォーカスを外す
await evaluate(
  `document.querySelectorAll("nextjs-portal").forEach((e) => e.remove()); document.activeElement?.blur(); "ok"`,
);
await sleep(300);

const clip = await evaluate(`(() => {
  const main = document.querySelector("main").getBoundingClientRect();
  const form = document.querySelector("form").getBoundingClientRect();
  return { x: main.left - 24, y: 0, width: main.width + 48, height: form.bottom + 24 + window.scrollY, scale: 1 };
})()`);
const state = await evaluate(
  `[...document.querySelectorAll("[role=img]")].map((e) => e.getAttribute("aria-label"))`,
);
const shot = await send("Page.captureScreenshot", {
  format: "png",
  clip,
  captureBeyondViewport: true,
});
writeFileSync(out, Buffer.from(shot.result.data, "base64"));
console.log(JSON.stringify({ clip, state }));
ws.close();
