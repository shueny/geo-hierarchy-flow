// Floor plan editor checks (settings, second tab).   usage: node scripts/verify-3d/plan.cjs <baseUrl>
const os = require("node:os");
const path = require("node:path");
const kit = require("./kit.cjs");

const base = process.argv[2];
if (!base) throw new Error("usage: plan.cjs <baseUrl>");
const out = process.env.VERIFY_OUT || os.tmpdir();
const results = [];
let page;
const shot = (name) => page.screenshot({ path: path.join(out, `verify-plan-${name}.png`) });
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
const box = (id) => page.locator(`.react-flow__node[data-id="${id}"]`).boundingBox();
const middle = async (id) => { const b = await box(id); return { x: b.x + b.width / 2, y: b.y + b.height / 2 }; };
// building metres → screen, read off the wall itself
const at = async (mx, my) => {
  const b = await page.locator(".fp-base").boundingBox();
  const k = b.width / (33.6 + 3.5); // the base node is the building plus 1.75 m on each side
  return { x: b.x + (mx + 1.75) * k, y: b.y + (my + 1.75) * k };
};
const drag = async (a, b, release = true) => {
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  await page.mouse.move((a.x + b.x) / 2, (a.y + b.y) / 2, { steps: 4 });
  await page.mouse.move(b.x, b.y, { steps: 4 });
  if (release) await page.mouse.up();
};
const hint = () => page.locator(".fp-hint").innerText();
const foot = () => page.locator(".settings__foot").innerText();
const area = (name) => page.locator(".fp-area", { hasText: name });
const btn = (name) => page.locator(".fp-tools").getByRole("button", { name, exact: true });

(async () => {
  const browser = await kit.launch();
  page = await browser.newPage({ viewport: { width: 1600, height: 900 }, locale: "zh-TW" });
  const errs = [];
  page.on("pageerror", (e) => errs.push(e.message));
  page.on("console", (m) => m.type() === "error" && errs.push(m.text()));
  await page.goto(`${base}?layout=D`);
  await check("three tabs, sites first", (await page.getByRole("tab").allInnerTexts()).join() === "地區與據點,平面圖設定,網路拓樸設定" && (await page.locator(".place-card").count()) > 0);
  await page.getByRole("tab", { name: "平面圖設定" }).click();
  await page.waitForSelector('.react-flow__node[data-id="TPE1-A-R01"]');
  await page.waitForTimeout(500);
  const canvas = await page.locator(".fp-canvas").boundingBox();
  const wall = await page.locator(".fp-base").boundingBox();
  await check("the whole drawing fits", wall.x >= canvas.x && wall.y >= canvas.y && wall.x + wall.width <= canvas.x + canvas.width && wall.y + wall.height <= canvas.y + canvas.height);
  await check("nothing to save yet", await page.getByRole("button", { name: "儲存" }).isDisabled());

  // —— marking a range ——
  await check("racks can't be placed before their area has a range", await area("網通區").locator(".fp-chip").first().isDisabled());
  await area("網通區").getByRole("button", { name: "劃定範圍" }).click();
  await check("the hint says what to draw", (await hint()).includes("網通區"));
  await drag(await at(15, 1.2), await at(20, 5));
  await check("a range over another area is refused", (await hint()).includes("重疊") && (await area("網通區").innerText()).includes("未劃定"));
  await drag(await at(18, 1.2), await at(25.2, 10.2), false);
  await shot("drawing");
  await page.mouse.up();
  await check("the range is marked, and snaps to the grid", await until(async () => (await area("網通區").innerText()).includes("已劃定")) && (await page.locator(".fp-props").innerText()).includes("7.2 × 9 m"), (await page.locator(".fp-props dd").allInnerTexts()).join(" / "));
  await check("one unsaved change", (await foot()).includes("變更 1 項"));

  // —— placing racks ——
  const chip = area("網通區").locator(".fp-chip", { hasText: "N1" });
  const c = await chip.boundingBox();
  const spot = await at(20.1, 3);
  await drag({ x: c.x + 8, y: c.y + 8 }, spot);
  await until(() => page.locator('[data-id="TPE1-N-N1"]').count());
  const n1 = await middle("TPE1-N-N1");
  await check("a rack dragged in stands where it was dropped", Math.hypot(n1.x - spot.x, n1.y - spot.y) < 6, `${Math.hypot(n1.x - spot.x, n1.y - spot.y).toFixed(1)} px off`);
  await area("網通區").locator(".fp-chip", { hasText: "N2" }).click();
  await check("clicking a chip takes the next free spot", await until(() => page.locator('[data-id="TPE1-N-N2"]').count()));
  await check("dropping does not place it twice", (await area("網通區").locator(".fp-chip").allInnerTexts()).join() === "N3");

  const before = await box("TPE1-A-R01");
  await drag(await middle("TPE1-A-R01"), await at(21, 6));
  await page.waitForTimeout(400);
  const after = await box("TPE1-A-R01");
  await check("a rack can't leave its area: it goes back", Math.abs(after.x - before.x) < 1 && Math.abs(after.y - before.y) < 1 && (await hint()).includes("自己的區域"));
  await drag(await middle("TPE1-A-R01"), await at(12, 7.5));
  await page.waitForTimeout(400);
  await check("inside its area it moves", (await box("TPE1-A-R01")).x > before.x + 50);
  const kx = await box("TPE1-A-R01");
  await page.locator('.react-flow__node[data-id="TPE1-A-R01"]').focus();
  await page.keyboard.press("ArrowRight");
  await page.waitForTimeout(300);
  await check("arrow keys move it one step", (await box("TPE1-A-R01")).x > kx.x + 2);

  // —— align, turn, take off ——
  await page.locator('[data-id="TPE1-A-R01"]').click();
  await page.locator('[data-id="TPE1-A-R06"]').click({ modifiers: ["Shift"] });
  await check("shift-click selects two", (await page.locator(".fp-props").innerText()).includes("2 項"));
  await btn("水平對齊").click();
  await page.waitForTimeout(300);
  await check("align puts them on one line", Math.abs((await box("TPE1-A-R01")).y - (await box("TPE1-A-R06")).y) < 1);
  await page.locator('[data-id="TPE1-A-R01"]').click();
  await page.locator(".fp-props").getByRole("button", { name: "旋轉 90°" }).click();
  await page.waitForTimeout(300);
  await check("a rack turns", (await box("TPE1-A-R01")).width > (await box("TPE1-A-R01")).height);
  await btn("移出圖面").click();
  await check("taken off, it is back in the list", await until(async () => (await area("A 機房").locator(".fp-chip").allInnerTexts()).join() === "A1"));

  // —— box selection, elements ——
  await drag(await at(3, 12.6), await at(8.3, 14.2));
  await check("dragging a box selects exactly the row of four", await until(async () => (await page.locator(".fp-props").innerText()).includes("已選取 4 項")), (await page.locator(".fp-props").innerText()).trim());
  const block = await page.locator(".fp-parts button", { hasText: "區塊" }).boundingBox();
  await drag({ x: block.x + 20, y: block.y + 10 }, await at(21, 16));
  await page.locator(".fp-props input").fill("備品區");
  await check("a block can be dragged in and named", await until(() => page.locator(".fp-part--block", { hasText: "備品區" }).count()));
  await page.locator(".fp-parts button", { hasText: "柱子" }).click();
  await check("clicking an element adds it to the plan", await until(() => page.locator(".fp-part--column").count()));
  await page.keyboard.press("Delete");
  await check("Delete removes the selected element", await until(async () => !(await page.locator(".fp-part--column").count())));
  await shot("edited");

  // —— the draft survives, cancel and save ——
  await page.getByRole("tab", { name: "地區與據點" }).click();
  await page.getByRole("tab", { name: "平面圖設定" }).click();
  await check("switching tabs keeps the draft", await until(() => page.locator(".fp-part--block", { hasText: "備品區" }).count()));
  await page.getByRole("button", { name: "儲存" }).click();
  await check("saved", (await foot()).includes("已儲存") && (await foot()).includes("最後更新"));
  await page.reload();
  await page.getByRole("tab", { name: "平面圖設定" }).click();
  await check("and still there after a reload", await until(() => page.locator('[data-id="TPE1-N-N1"]').count()));
  await area("網通區").getByRole("button", { name: "重新劃定" }).click();
  await drag(await at(21, 1.2), await at(25.2, 10.2));
  await check("a smaller range sends racks outside it back", (await hint()).includes("移回清單"), await hint());
  await page.getByRole("button", { name: "取消", exact: true }).click();
  await check("cancel returns to the saved plan", await until(() => page.locator('[data-id="TPE1-N-N1"]').count()) && (await foot()).includes("已取消"));

  await page.locator(".fp-floors button", { hasText: "2F" }).click();
  await check("the other floor has its own areas", (await page.locator(".fp-area").count()) === 1 && (await page.locator(".fp-area").innerText()).includes("C 機房"));
  await page.getByRole("tab", { name: "網路拓樸設定" }).click();
  await check("the third tab says it is empty", (await page.getByRole("tabpanel").innerText()).includes("還沒有設計稿"));

  await check("no console errors", errs.length === 0, errs.slice(0, 3).join(" | "));
  await browser.close();
  const failed = results.filter((x) => !x).length;
  console.log(`\n${results.length - failed}/${results.length} floor plan checks passed`);
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(2); });
