// 離反の直前のちらつき（spec.md の D11）で、閃光の大きさで変わる画素が 10 度の視野の何 % になるかを測る。
// ちらつきの間は背景が --idle → --shimmer（相対輝度の差 0.056、閃光に当たらない）、文字がオレンジ → --text（差 0.18、当たる）に変わる。
// 文字の閃光は回数では上限を超えうるので、WCAG 2.3.1 の面積の条項（同時に光る面積が視野の 25% 以下）で基準を下回ることを確かめる。
// 実際にちらつくのは CASPER-3 の 1 枚だけだが、一番厳しい場合として 3 枚とも同じ色にした画面と、3 枚とも暗い画面を撮り、
// 画素ごとの相対輝度の差が 0.1 以上の画素を数える。
// 使い方（画面と Chrome の起動は spec.md の「README の画像の撮り直し」の 1・2 と同じ）:
//   node .scratch/web-design/text-flash-area.mjs <DevTools の port> <画面の URL>
import { inflateSync } from "node:zlib";

const [port, url] = process.argv.slice(2);
const page = (await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()).find(
  (t) => t.type === "page",
);
const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((r) => ws.addEventListener("open", r, { once: true }));
let seq = 0;
const pending = new Map();
ws.addEventListener("message", (e) => {
  const m = JSON.parse(e.data);
  if (pending.has(m.id)) {
    pending.get(m.id)(m);
    pending.delete(m.id);
  }
});
const send = (method, params = {}) =>
  new Promise((res) => {
    const id = ++seq;
    pending.set(id, res);
    ws.send(JSON.stringify({ id, method, params }));
  });
const ev = async (expression) =>
  (await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true })).result
    .result.value;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// PNG（8 ビットの RGB か RGBA、インターレースなし）を画素の配列にする
function decodePng(buf) {
  let pos = 8,
    w = 0,
    h = 0,
    ct = 0;
  const idat = [];
  while (pos < buf.length) {
    const len = buf.readUInt32BE(pos),
      type = buf.toString("ascii", pos + 4, pos + 8),
      body = buf.subarray(pos + 8, pos + 8 + len);
    if (type === "IHDR") {
      w = body.readUInt32BE(0);
      h = body.readUInt32BE(4);
      ct = body[9];
    }
    if (type === "IDAT") idat.push(body);
    pos += 12 + len;
  }
  const raw = inflateSync(Buffer.concat(idat)),
    bpp = ct === 6 ? 4 : 3,
    stride = w * bpp;
  const out = new Uint8Array(w * h * 3);
  let prev = new Uint8Array(stride),
    i = 0;
  for (let y = 0; y < h; y++) {
    const f = raw[i++],
      line = new Uint8Array(raw.subarray(i, i + stride));
    i += stride;
    for (let x = 0; x < stride; x++) {
      const a = x >= bpp ? line[x - bpp] : 0,
        b = prev[x],
        c = x >= bpp ? prev[x - bpp] : 0;
      if (f === 1) line[x] = (line[x] + a) & 255;
      else if (f === 2) line[x] = (line[x] + b) & 255;
      else if (f === 3) line[x] = (line[x] + ((a + b) >> 1)) & 255;
      else if (f === 4) {
        const p = a + b - c,
          pa = Math.abs(p - a),
          pb = Math.abs(p - b),
          pc = Math.abs(p - c);
        line[x] = (line[x] + (pa <= pb && pa <= pc ? a : pb <= pc ? b : c)) & 255;
      }
    }
    for (let x = 0; x < w; x++)
      for (let k = 0; k < 3; k++) out[(y * w + x) * 3 + k] = line[x * bpp + k];
    prev = line;
  }
  return { w, h, px: out };
}
const lin = (v) => {
  v /= 255;
  return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
};
const lum = (px, i) =>
  0.2126 * lin(px[i * 3]) + 0.7152 * lin(px[i * 3 + 1]) + 0.0722 * lin(px[i * 3 + 2]);

await send("Page.enable");
await send("Runtime.enable");
for (const width of [390, 1024, 1280, 1600]) {
  await send("Emulation.setDeviceMetricsOverride", {
    width,
    height: 1000,
    deviceScaleFactor: 1,
    mobile: false,
  });
  await send("Page.navigate", { url });
  await sleep(4000);
  await ev(`
    window.fetch = () => new Promise(() => {});
    const ta = document.querySelector("#proposition");
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value").set.call(ta, "x");
    ta.dispatchEvent(new Event("input", { bubbles: true }));
    document.querySelectorAll("nextjs-portal").forEach((e) => e.remove());
    "ok"`);
  await sleep(200);
  await ev(`document.querySelector("button[type=submit]").click(); "ok"`);
  await sleep(300);
  // 点滅を止め、3 枚の色を手で決めて撮る
  const shot = async (bg, fg) => {
    await ev(`document.getAnimations().forEach((a) => a.cancel());
      document.querySelectorAll("[role=img]").forEach((p) => { p.style.animation = "none"; p.style.background = "${bg}"; p.style.color = "${fg}"; }); "ok"`);
    await sleep(200);
    const r = await send("Page.captureScreenshot", { format: "png" });
    return decodePng(Buffer.from(r.result.data, "base64"));
  };
  const dark = await shot("var(--idle)", "var(--orange)");
  const shimmer = await shot("var(--shimmer)", "var(--text)");
  const { w, h } = dark;
  // 差 0.1 以上の画素の累積和を作り、341×256 の窓をずらして最大の割合を探す
  const sum = new Uint32Array((w + 1) * (h + 1));
  let total = 0;
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const i = y * w + x,
        f = Math.abs(lum(shimmer.px, i) - lum(dark.px, i)) >= 0.1 ? 1 : 0;
      total += f;
      sum[(y + 1) * (w + 1) + x + 1] =
        f + sum[y * (w + 1) + x + 1] + sum[(y + 1) * (w + 1) + x] - sum[y * (w + 1) + x];
    }
  const WW = 341,
    WH = 256;
  let best = 0,
    at = null;
  for (let y = 0; y + WH <= h; y += 2)
    for (let x = 0; x + WW <= w; x += 2) {
      const n =
        sum[(y + WH) * (w + 1) + x + WW] -
        sum[y * (w + 1) + x + WW] -
        sum[(y + WH) * (w + 1) + x] +
        sum[y * (w + 1) + x];
      if (n > best) {
        best = n;
        at = [x, y];
      }
    }
  console.log(
    `画面の幅 ${width}px: 差 0.1 以上の画素は全部で ${total} 個。341×256 の窓に入る最大は ${best} 個（${((100 * best) / (WW * WH)).toFixed(1)}%、窓の左上 ${at === null ? "—" : at.join(",")}）`,
  );
}
ws.close();
