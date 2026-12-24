// Network topology editor checks (settings, third tab).   usage: node scripts/verify-3d/topology.cjs <baseUrl>
const os = require("node:os");
const path = require("node:path");
const kit = require("./kit.cjs");

const base = process.argv[2];
if (!base) throw new Error("usage: topology.cjs <baseUrl>");
const out = process.env.VERIFY_OUT || os.tmpdir();
const results = [];
let page;
const shot = (name) => page.screenshot({ path: path.join(out, `verify-topology-${name}.png`) });
const check = async (name, ok, detail = "") => {
  results.push(!!ok);
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? `  — ${detail}` : ""}`);
  if (!ok) await shot(`FAIL-${results.length}`);
};
const until = async (fn, maxMs = 6000) => {
  const t0 = Date.now();
  let v = await fn();
  while (!v && Date.now() - t0 < maxMs) { await page.waitForTimeout(100); v = await fn(); }
  return v;
};
const node = (id) => page.locator(`.react-flow__node[data-id="${id}"]`);
const middle = async (loc) => { const b = await loc.boundingBox(); return { x: b.x + b.width / 2, y: b.y + b.height / 2 }; };
const drag = async (a, b) => {
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  await page.mouse.move((a.x + b.x) / 2, (a.y + b.y) / 2, { steps: 4 });
  await page.mouse.move(b.x, b.y, { steps: 4 });
  await page.mouse.up();
};
const todo = (name) => page.locator(".tp-todo li", { hasText: name });
const side = () => page.locator(".fp-props").innerText();
const btn = (name) => page.getByRole("button", { name, exact: true });

(async () => {
  const browser = await kit.launch();
  page = await browser.newPage({ viewport: { width: 1600, height: 1000 }, locale: "zh-TW" });
  const errs = [];
  page.on("pageerror", (e) => errs.push(e.message));
  page.on("console", (m) => ["error", "warning"].includes(m.type()) && !m.text().includes("GL Driver") && errs.push(m.text()));
  const open = async () => {
    await page.goto(`${base}?layout=D`);
    await page.getByRole("tab", { name: "網路拓樸設定" }).click();
    await page.waitForSelector(".tp-device");
    await page.waitForTimeout(700);
  };
  await open();
  await check("four things to do, no changes yet", (await page.locator(".tp-first").innerText()) === "待處理 4" && (await side()).includes("本次手動異動 0"));
  const cv = await page.locator(".fp-canvas").boundingBox();
  const inView = await page.locator(".tp-device").evaluateAll((l, c) => l.every((d) => { const r = d.getBoundingClientRect(); return r.left >= c.x && r.right <= c.x + c.width && r.top >= c.y && r.bottom <= c.y + c.height; }), cv);
  await check("the whole map is in view", inView && (await page.locator(".tp-device").count()) === 11);
  await check("every line has its ports", (await page.locator(".tp-port").count()) === 10);
  await shot("start");

  await todo("BACKUP-01").getByRole("button", { name: "加入網路拓樸圖" }).click();
  await check("a device the probe saw is added with its line", await until(async () => (await page.locator(".tp-port", { hasText: "Gi0/21" }).count()) === 1));
  await btn("採用偵測結果").click();
  await check("found ports replace the old ones", await until(async () => (await page.locator(".tp-port", { hasText: "Gi0/20" }).count()) === 1) && !(await page.locator(".tp-port--mismatch").count()));

  const c = await page.locator(".fp-canvas").boundingBox();
  const spot = { x: c.x + 130, y: c.y + 120 };
  await drag(await middle(todo("KVM-01").locator("b")), spot);
  await until(() => node("KVM-01").count());
  await page.waitForTimeout(300);
  const k = await middle(node("KVM-01"));
  await check("a device dragged in lands where it was dropped", Math.hypot(k.x - spot.x, k.y - spot.y) < 10, `${Math.hypot(k.x - spot.x, k.y - spot.y).toFixed(1)} px off`);
  await check("without a line it is marked as not connected", (await node("KVM-01").locator(".is-loose").count()) === 1);

  // —— a line by hand ——
  await node("KVM-01").hover();
  await drag(await middle(node("KVM-01").locator(".react-flow__handle-right")), await middle(node("FW-01").locator(".react-flow__handle-left")));
  await check("pulling from dot to dot connects two devices", await until(async () => (await page.locator(".tp-port--manual").count()) === 1));
  await page.locator(".tp-one input").first().fill("eth1");
  await page.locator(".tp-one input").nth(1).fill("Gi0/5");
  await check("its ports are typed in", await until(async () => (await page.locator(".tp-port--manual").innerText()) === "eth1 ↔ Gi0/5"));
  await node("VM-HOST-1").click();
  await page.locator(".tp-one select").selectOption("SW-CORE-2");
  await btn("新增連線").click();
  await check("a line can also be made without the mouse gesture", await until(async () => (await page.locator(".tp-port--manual").count()) === 2) && await until(async () => !(await page.locator(".is-loose").count())));
  await page.keyboard.press("Delete");
  await check("Delete removes the selected manual line", await until(async () => (await page.locator(".tp-port--manual").count()) === 1));
  await page.locator(".tp-port", { hasText: "Te1/1" }).click();
  await check("a probed line can't be edited or deleted", (await side()).includes("不能在這裡修改") && !(await btn("刪除連線").count()));

  // —— frames ——
  const web = await middle(node("WEB-02"));
  await drag(await middle(page.locator(".fp-parts button")), web);
  await page.locator(".tp-one input").fill("DMZ");
  await check("a zone is dropped around a device and named", await until(async () => (await page.locator(".tp-block__name").innerText()) === "DMZ") && !(await side()).includes("有 0 台"), (await side()).match(/區塊內有 \d+ 台/)?.[0]);
  await page.waitForTimeout(300);
  const before = await middle(node("WEB-02"));
  const fw = await middle(node("FW-01"));
  const tag = await middle(page.locator(".tp-block__name"));
  await drag(tag, { x: tag.x + 40, y: tag.y + 30 });
  await page.waitForTimeout(400);
  const after = await middle(node("WEB-02"));
  await check("dragging its name moves the devices inside", Math.abs(after.x - before.x - 40) < 10 && Math.abs(after.y - before.y - 30) < 10 && Math.abs((await middle(node("FW-01"))).x - fw.x) < 1);
  await shot("edited");
  const log = await page.locator(".tp-changes").innerText();
  await check("the change list names every edit", ["加入 BACKUP-01", "加入 KVM-01", "採用偵測結果", "新增連線 KVM-01", "新增區塊「DMZ」", "調整"].every((x) => log.includes(x)), log.replace(/\n/g, " / "));

  // —— save, arrange, cancel ——
  await btn("儲存").click();
  await check("saved, nothing left to save", (await page.locator(".settings__foot").innerText()).includes("已儲存") && (await side()).includes("本次手動異動 0"));
  await open();
  await check("it is all there after a reload", (await page.locator(".tp-block__name").innerText()) === "DMZ" && (await page.locator(".tp-port--manual").innerText()) === "eth1 ↔ Gi0/5");
  const kvm = await page.evaluate(() => JSON.parse(localStorage.getItem("geo-hierarchy-flow.topology")).topo.at["KVM-01"]);
  await btn("重新自動排列").click();
  await until(async () => (await side()).includes("台設備的位置"));
  await page.waitForTimeout(500);
  const boxes = await page.locator(".tp-device").evaluateAll((l) => l.map((d) => { const r = d.getBoundingClientRect(); return [r.left, r.top, r.right, r.bottom]; }));
  await check("arranging leaves no two devices on top of each other", !boxes.some((a, i) => boxes.slice(i + 1).some((b) => a[0] < b[2] && b[0] < a[2] && a[1] < b[3] && b[1] < a[3])));
  await shot("arranged");
  await btn("取消").click();
  await check("cancel brings the saved positions back", await until(async () => (await side()).includes("本次手動異動 0")) && !!kvm);
  await node("KVM-01").click();
  await btn("移出圖面").click();
  await check("taken off, a device is back in the list and its line is gone", await until(() => todo("KVM-01").count()) && !(await page.locator(".tp-port--manual").count()));
  await btn("立即探測").click();
  await check("the pretend probe says it is one", await until(async () => (await page.locator(".fp-hint").innerText()).includes("沒有真的探測")));

  await check("no console errors", errs.length === 0, errs.slice(0, 3).join(" | "));
  await browser.close();
  const failed = results.filter((x) => !x).length;
  console.log(`\n${results.length - failed}/${results.length} topology checks passed`);
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(2); });
