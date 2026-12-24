// Drag-to-place checks (layout D).   usage: node scripts/verify-3d/place.cjs <baseUrl>
// The one that matters: a pin must appear where the pointer let go, on every map, and stay there.
const os = require("node:os");
const path = require("node:path");
const kit = require("./kit.cjs");

const base = process.argv[2];
if (!base) throw new Error("usage: place.cjs <baseUrl>");
const out = process.env.VERIFY_OUT || os.tmpdir();
const results = [];
let page;
const shot = (name) => page.screenshot({ path: path.join(out, `verify-place-${name}.png`) });
const check = async (name, ok, detail = "") => {
  results.push(!!ok);
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? `  — ${detail}` : ""}`);
  if (!ok) await shot(`FAIL-${results.length}`);
};
const until = async (fn, maxMs = 20000) => {
  const t0 = Date.now();
  let v = await fn();
  while (!v && Date.now() - t0 < maxMs) { await page.waitForTimeout(200); v = await fn(); }
  return v;
};
const card = (name) => page.locator(".place-card", { hasText: name });
const middle = async (loc) => { const b = await loc.boundingBox(); return { x: b.x + b.width / 2, y: b.y + b.height / 2 }; };
const saved = () => page.evaluate(() => JSON.parse(localStorage.getItem("geo-hierarchy-flow.placements") || "{}"));
const notice = () => page.locator(".place-notice").innerText();
const gap = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
// a globe label is 120 wide and anchored 34 px above its marker
const marker = (name) => page.evaluate((n) => {
  const l = [...document.querySelectorAll(".globe-label")].find((x) => x.textContent === n);
  const r = l?.getBoundingClientRect();
  return r && { x: r.left + 60, y: r.top + 34 };
}, name);
// waits until the marker stops moving (a camera flight or the unfolding map)
const still = async (name) => {
  let prev = await marker(name);
  for (let i = 0; i < 40; i++) {
    await page.waitForTimeout(1500);
    const now = await marker(name);
    if (prev && now && gap(prev, now) < 0.5) return now;
    prev = now;
  }
  throw new Error(`${name} never came to rest`);
};
const drag = async (from, to, release = true) => {
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  for (let i = 1; i <= 10; i++) await page.mouse.move(from.x + ((to.x - from.x) * i) / 10, from.y + ((to.y - from.y) * i) / 10);
  if (release) await page.mouse.up();
};

(async () => {
  const browser = await kit.launch();
  page = await browser.newPage({ viewport: { width: 1500, height: 860 }, locale: "zh-TW" });
  const errs = [];
  const outside = [];
  page.on("pageerror", (e) => errs.push(e.message));
  page.on("console", (m) => m.type() === "error" && errs.push(m.text()));
  await page.route("**/*", (r) => {
    const u = new URL(r.request().url());
    if (u.protocol.startsWith("http") && u.origin !== new URL(base).origin) { outside.push(u.href); return r.abort(); }
    return r.continue();
  });
  await page.goto(`${base}?layout=D`);
  await page.waitForSelector(".place-card__hint"); // boundary files are in
  await still("東京機房");

  // —— list → flat map ——
  const map = await page.locator(".globe canvas").boundingBox();
  const spot = { x: map.x + map.width * 0.3, y: map.y + map.height * 0.45 };
  await drag(await middle(card("桃園機房").locator(".place-card__title")), spot, false);
  await check("[2D] a label under the pointer names the place while dragging", await until(async () => (await page.locator(".place-ghost").innerText()).includes("桃園機房")));
  await shot("dragging-2d");
  await page.mouse.up();
  await until(async () => (await saved()).TYN1);
  await page.waitForTimeout(1500);
  const landed = await marker("桃園機房");
  await check("[2D] the pin appears where the pointer let go", landed && gap(landed, spot) < 3, landed && `${gap(landed, spot).toFixed(1)} px off`);
  await check("[2D] the card moves to the placed list", await card("桃園機房").locator(".badge").isVisible());

  // —— a placed marker moves; the map does not ——
  const tokyo = await marker("東京機房");
  const next = { x: spot.x + 120, y: spot.y + 60 };
  await drag(landed, next);
  await page.waitForTimeout(1500);
  await check("[2D] dragging a marker moves it", gap(await marker("桃園機房"), next) < 3);
  await check("[2D] and leaves the map where it was", gap(await marker("東京機房"), tokyo) < 1);

  // —— undo, off the map, Escape ——
  const b4 = JSON.stringify(await saved());
  await page.getByRole("button", { name: "復原" }).click();
  await page.waitForTimeout(1000);
  await check("undo puts it back", gap(await marker("桃園機房"), spot) < 3);
  const now = JSON.stringify(await saved());
  await drag(await middle(card("慕尼黑機房").locator(".place-card__title")), { x: 700, y: 20 });
  await check("released off the map: nothing changes", JSON.stringify(await saved()) === now && now !== b4 && (await notice()).includes("沒有移動"));
  await drag(await middle(card("慕尼黑機房").locator(".place-card__title")), spot, false);
  await page.keyboard.press("Escape");
  await page.mouse.up();
  await check("Escape cancels a drag", JSON.stringify(await saved()) === now && !(await page.locator(".place-ghost").count()));

  // —— globe ——
  await page.getByText("3D 地球", { exact: true }).click();
  await still("東京機房");
  const onGlobe = { x: map.x + map.width * 0.5, y: map.y + map.height * 0.62 };
  await drag(await middle(card("慕尼黑機房").locator(".place-card__title")), onGlobe);
  await page.waitForTimeout(1500);
  await check("[globe] the pin appears where the pointer let go", gap(await marker("慕尼黑機房"), onGlobe) < 8, `${gap(await marker("慕尼黑機房"), onGlobe).toFixed(1)} px off`);

  // —— regions ——
  await page.getByText("行政區", { exact: true }).click();
  await page.waitForSelector(".region-label");
  await page.waitForTimeout(1500);
  const hualien = page.locator(".region-label", { hasText: /^花蓮縣$/ });
  const drop = await middle(hualien);
  await drag(await middle(card("桃園機房").locator(".place-card__title")), drop, false);
  await check("[regions] the region under the pointer is named", await until(async () => (await page.locator(".place-ghost").innerText()).includes("花蓮縣")), (await page.locator(".place-ghost").innerText()).replace(/\n/g, " "));
  await check("[regions] and raised", await until(async () => (await page.locator(".region-label.is-active").allInnerTexts()).join() === "花蓮縣"));
  await shot("dragging-region");
  await page.mouse.up();
  await check("[regions] it lands there", await until(async () => (await notice()).includes("花蓮縣")), await notice());
  const before = (await saved()).TYN1;

  const pin = page.locator(".region-pin", { hasText: "桃園機房" });
  await page.waitForTimeout(1000);
  const p0 = await middle(pin);
  const other = await middle(page.locator(".region-pin", { hasText: "高雄機房" }));
  await drag(p0, { x: p0.x - 60, y: p0.y + 30 });
  await page.waitForTimeout(1500);
  const after = (await saved()).TYN1;
  await check("[regions] dragging a pin moves it west and south", after.lng < before.lng && after.lat < before.lat);
// out and back again: the foot must end where it began, though the label was what got grabbed
  const p1 = await middle(pin);
  await page.mouse.move(p1.x, p1.y);
  await page.mouse.down();
  await page.mouse.move(p1.x + 40, p1.y + 40, { steps: 5 });
  await page.mouse.move(p1.x, p1.y, { steps: 5 });
  await page.mouse.up();
  await page.waitForTimeout(1000);
  const back = (await saved()).TYN1;
  await check("[regions] a pin put back where it was has not jumped", Math.hypot(back.lng - after.lng, back.lat - after.lat) < 0.01, `${Math.hypot(back.lng - after.lng, back.lat - after.lat).toFixed(4)}°`);
  await check("[regions] and does not orbit the camera", gap(await middle(page.locator(".region-pin", { hasText: "高雄機房" })), other) < 1);

  // —— a card is also a button ——
  await card("台北一號機房").locator(".place-card__main").click();
  await check("clicking a card opens its county", await until(async () => (await page.locator(".region-label").allInnerTexts()).includes("內湖區")));
  await page.waitForTimeout(1500);
  const neihu = await middle(page.locator(".region-label", { hasText: "內湖區" }));
  await drag(await middle(card("桃園機房").locator(".place-card__title")), neihu);
  await check("[districts] drops into a single district", await until(async () => (await notice()).includes("台北市・內湖區")), await notice());
  await page.waitForTimeout(1000);
  await shot("district");

  // —— saved ——
  const keep = JSON.stringify(await saved());
  await page.goto(`${base}?layout=D`);
  await page.waitForSelector(".place-card");
  await check("placements survive a reload", JSON.stringify(await saved()) === keep && (await card("桃園機房").locator(".badge").count()) === 1);

  // —— touch ——
  const ctx = await browser.newContext({ viewport: { width: 1200, height: 860 }, hasTouch: true, locale: "zh-TW" });
  const mouse = page;
  page = await ctx.newPage();
  await page.goto(`${base}?layout=D`);
  await page.waitForSelector(".place-card__hint");
  await still("東京機房");
  const cdp = await ctx.newCDPSession(page);
  const touch = (type, p) => cdp.send("Input.dispatchTouchEvent", { type, touchPoints: p ? [p] : [] });
  const m = await page.locator(".globe canvas").boundingBox();
  const a = await middle(card("桃園機房").locator(".place-card__title"));
  const b = { x: m.x + m.width * 0.4, y: a.y + 40 };
  await touch("touchStart", a);
  for (let i = 1; i <= 10; i++) await touch("touchMove", { x: a.x + ((b.x - a.x) * i) / 10, y: a.y + ((b.y - a.y) * i) / 10 });
  await touch("touchEnd");
  await check("[touch] a finger can drag a card onto the map", await until(async () => (await saved()).TYN1, 5000));
  page = mouse;

  await check("nothing was requested from outside", outside.length === 0, outside.join(" "));
  await check("no console errors", errs.length === 0, errs.slice(0, 3).join(" | "));
  await browser.close();
  const failed = results.filter((x) => !x).length;
  console.log(`\n${results.length - failed}/${results.length} placement checks passed`);
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(2); });
