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
// placements are a draft until saved: press Save if there is anything to save, then read
const press = async () => { const b = page.getByRole("button", { name: "儲存", exact: true }); if (await b.count() && await b.isEnabled()) await b.click(); };
const saved = async () => (await press(), page.evaluate(() => JSON.parse(localStorage.getItem("geo-hierarchy-flow.placements") || "{}")));
const notice = () => page.locator(".place-notice").innerText();
const gap = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
// ring centre of a marker that stands for exactly this site
const marker = (id) => page.evaluate((key) => {
  // the world map stays mounted, hidden, behind a country: its rings have no size
  const r = [...document.querySelectorAll(`.marker[data-sites="${key}"] .ring`)].map((x) => x.getBoundingClientRect()).find((x) => x.width);
  return r && { x: r.left + r.width / 2, y: r.top + r.height / 2 };
}, id);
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
  await page.waitForSelector(".place-card__pin:enabled"); // boundary files are in
  await still("SYD1");

  const cards = await page.locator(".place-card").evaluateAll((l) => l.map((c) => c.classList.contains("is-unplaced")));
  await check("[list] as drawn: plain headings, no toolbar", (await page.locator(".place-list h3").allInnerTexts()).join() === "未放置機房 2,全部的機房 11" && !(await page.getByText("3D 地球").count()));
  await check("[list] unmarked sites come first, each with a pin; then the marked ones", cards.join() === [true, true, ...Array(11).fill(false)].join() && (await page.locator(".place-card__pin").count()) === 2);

  // —— list → flat map ——
  const map = await page.locator(".globe canvas").boundingBox();
  const spot = { x: map.x + map.width * 0.3, y: map.y + map.height * 0.45 };
  await drag(await middle(card("桃園機房").locator(".place-card__title")), spot, false);
  await check("[2D] a label under the pointer names the place while dragging", await until(async () => (await page.locator(".place-ghost").innerText()).includes("桃園機房")));
  await shot("dragging-2d");
  await page.mouse.up();
  await until(async () => (await saved()).TYN1);
  await page.waitForTimeout(1500);
  const landed = await marker("TYN1");
  await check("[2D] the pin appears where the pointer let go", landed && gap(landed, spot) < 3, landed && `${gap(landed, spot).toFixed(1)} px off`);
  await check("[2D] the card moves to the placed list", await card("桃園機房").locator(".badge").isVisible());

  // —— a placed marker moves; the map does not ——
  const sydney = await marker("SYD1");
  const next = { x: spot.x + 120, y: spot.y + 60 };
  await drag(landed, next);
  await page.waitForTimeout(1500);
  await check("[2D] dragging a marker moves it", gap(await marker("TYN1"), next) < 3);
  await check("[2D] and leaves the map where it was", gap(await marker("SYD1"), sydney) < 1);

  // —— undo, off the map, Escape ——
  const b4 = JSON.stringify(await saved());
  await page.getByRole("button", { name: "復原" }).click();
  await page.waitForTimeout(1000);
  await check("undo puts it back", gap(await marker("TYN1"), spot) < 3);
  const now = JSON.stringify(await saved());
  await drag(await middle(card("慕尼黑機房").locator(".place-card__title")), { x: 700, y: 20 });
  await check("released off the map: nothing changes", JSON.stringify(await saved()) === now && now !== b4 && (await notice()).includes("沒有移動"));
  await drag(await middle(card("慕尼黑機房").locator(".place-card__title")), spot, false);
  await page.keyboard.press("Escape");
  await page.mouse.up();
  await check("Escape cancels a drag", JSON.stringify(await saved()) === now && !(await page.locator(".place-ghost").count()));

  // —— the pin itself, then Cancel ——
  const icon = await card("慕尼黑機房").locator(".pushpin").boundingBox();
  const hold = { x: icon.x + 20, y: icon.y + 12 };
  const goal = { x: map.x + map.width * 0.5, y: map.y + map.height * 0.6 };
  await drag(hold, { x: goal.x + hold.x - icon.x - 3, y: goal.y + hold.y - icon.y - 29 });
  await until(() => marker("MUC1"));
  await check("[2D] taken by its pin, the needle marks the spot", gap(await marker("MUC1"), goal) < 3, `${gap(await marker("MUC1"), goal).toFixed(1)} px off`);
  await check("[draft] one unsaved change", (await page.locator(".settings__foot").innerText()).includes("變更 1 項"));
  await page.getByRole("tab", { name: "平面圖設定" }).click();
  await page.getByRole("tab", { name: "地區與據點" }).click();
  await check("[draft] it survives another tab", !(await card("慕尼黑機房").locator(".place-card__pin").count()));
  await page.getByRole("button", { name: "取消", exact: true }).click();
  await check("[draft] Cancel takes it back", await until(() => card("慕尼黑機房").locator(".place-card__pin").count()) && JSON.stringify(await saved()) === now);

  // —— regions ——
  await page.locator(".region__bar select").selectOption("TW");
  await page.waitForSelector(".region-label");
  await page.waitForTimeout(1500);
  const hualien = page.locator(".region-label", { hasText: /^花蓮縣$/ });
  const drop = await middle(hualien);
  await drag(await middle(card("桃園機房").locator(".place-card__title")), drop, false);
  await check("[regions] the region under the pointer is named", await until(async () => (await page.locator(".place-ghost").innerText()).includes("花蓮縣")), (await page.locator(".place-ghost").innerText()).replace(/\n/g, " "));
  await check("[regions] and tinted", await until(async () => (await page.locator(".region-label.is-active").allInnerTexts()).join() === "花蓮縣"));
  await shot("dragging-region");
  await page.mouse.up();
  await check("[regions] it lands there", await until(async () => (await notice()).includes("花蓮縣")), await notice());
  const before = (await saved()).TYN1;

  await page.waitForTimeout(1000);
  const p0 = await marker("TYN1");
  const other = await marker("KHH1");
  await drag(p0, { x: p0.x - 60, y: p0.y + 30 });
  await page.waitForTimeout(1500);
  const after = (await saved()).TYN1;
  const p1 = await marker("TYN1");
  await check("[regions] dragging a marker moves it west and south", after.lng < before.lng && after.lat < before.lat);
  await check("[regions] by exactly as much as the pointer moved", gap(p1, { x: p0.x - 60, y: p0.y + 30 }) < 2, `${gap(p1, { x: p0.x - 60, y: p0.y + 30 }).toFixed(1)} px off`);
  // grabbed off-centre and put back: it must not jump to the pointer
  await page.mouse.move(p1.x + 12, p1.y + 8);
  await page.mouse.down();
  await page.mouse.move(p1.x + 52, p1.y + 48, { steps: 5 });
  await page.mouse.move(p1.x + 12, p1.y + 8, { steps: 5 });
  await page.mouse.up();
  await page.waitForTimeout(1000);
  const back = (await saved()).TYN1;
  await check("[regions] a marker put back where it was has not jumped", Math.hypot(back.lng - after.lng, back.lat - after.lat) < 0.005, `${Math.hypot(back.lng - after.lng, back.lat - after.lat).toFixed(4)}°`);
  await check("[regions] and the map stayed still", gap(await marker("KHH1"), other) < 1);

  // —— a card is also a button ——
  await card("台北一號機房").locator(".place-card__main").click();
  await check("clicking a card shows its country", await until(async () => (await page.locator(".region-label").allInnerTexts()).includes("花蓮縣")));
  await page.waitForTimeout(500);
  const yilan = await middle(page.locator(".region-label", { hasText: "宜蘭縣" }));
  await drag(await middle(card("桃園機房").locator(".place-card__title")), yilan);
  await check("[regions] Taiwan is named down to the county, no further", await until(async () => /台灣・宜蘭縣(\s|$)/.test(await notice())), (await notice()).replace(/\n/g, " "));
  await page.waitForTimeout(1000);
  await shot("district");

  // —— without dragging: pressing the pin uses the address ——
  const keepAll = await saved();
  await page.evaluate(() => localStorage.removeItem("geo-hierarchy-flow.placements"));
  await page.goto(`${base}?layout=D`);
  await page.locator(".place-card", { hasText: "桃園機房" }).locator(".place-card__pin:enabled").press("Enter");
  await check("[keyboard] Enter on a pin marks the county in the address", await until(async () => (await notice()).includes("台灣・桃園市")));
  await page.evaluate((v) => localStorage.setItem("geo-hierarchy-flow.placements", JSON.stringify(v)), keepAll);
  await page.goto(`${base}?layout=D`);
  await page.waitForSelector(".place-card");

  // —— saved ——
  const keep = JSON.stringify(await saved());
  await page.goto(`${base}?layout=D`);
  await page.waitForSelector(".place-card");
  await check("placements survive a reload", JSON.stringify(await saved()) === keep && (await card("桃園機房").locator(".badge").count()) === 1);

  // —— start screen: world → Taiwan → site → 3D hall ——
  await page.goto(base);
  await page.waitForSelector(".marker__hit");
  const nav = page.locator(".region__bar");
  await check("[start] the world map asks for a country", (await nav.innerText()).includes("全球") && (await nav.locator("select option:checked").innerText()) === "請選擇國家");
  await nav.locator("select").selectOption("DE");
  await check("[start] choosing one opens it", await until(async () => (await marker("FRA1")) && (await nav.locator("select").inputValue()) === "DE"));
  await nav.getByRole("button", { name: "全球" }).click();
  await check("[start] and the world link leads back", await until(async () => (await nav.locator("select option:checked").innerText()) === "請選擇國家"));
  const group = page.locator(".marker", { hasText: "台灣｜4 機房" });
  await check("[start] Taiwan's four sites share one ring", await until(() => group.locator(".marker__hit").isVisible()));
  await shot("start");
  await group.locator(".marker__hit").click();
  await check("[start] clicking it opens Taiwan", await until(async () => (await marker("KHH1")) && (await marker("TXG1"))));
  await shot("taiwan");
  await page.locator('.marker[data-sites="TPE1,TPE2"] .marker__hit').click();
  await page.locator(".marker__menu button", { hasText: "台北一號機房" }).click();
  await check("[start] two sites in one spot are picked from a list", await until(() => page.locator(".world-panel h2", { hasText: "台北一號機房" }).isVisible()));
  await page.locator(".world-row", { hasText: "A 機房" }).click();
  await check("[start] a hall opens in 3D", await until(() => page.locator(".hall-scene canvas").isVisible()));

  // —— touch ——
  const ctx = await browser.newContext({ viewport: { width: 1200, height: 860 }, hasTouch: true, locale: "zh-TW" });
  const mouse = page;
  page = await ctx.newPage();
  await page.goto(`${base}?layout=D`);
  await page.waitForSelector(".place-card__pin:enabled");
  await still("SYD1");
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
