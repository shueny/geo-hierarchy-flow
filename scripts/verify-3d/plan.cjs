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
  const chip = area("網通區").locator(".fp-chip", { hasText: "R-N01" });
  const c = await chip.boundingBox();
  const spot = await at(20.1, 3);
  await drag({ x: c.x + 8, y: c.y + 8 }, spot);
  await until(() => page.locator('[data-id="TPE1-N-N1"]').count());
  const n1 = await middle("TPE1-N-N1");
  await check("a rack dragged in stands where it was dropped", Math.hypot(n1.x - spot.x, n1.y - spot.y) < 6, `${Math.hypot(n1.x - spot.x, n1.y - spot.y).toFixed(1)} px off`);
  await area("網通區").locator(".fp-chip", { hasText: "R-N02" }).click();
  await check("clicking a chip takes the next free spot", await until(() => page.locator('[data-id="TPE1-N-N2"]').count()));
  await check("dropping does not place it twice", (await area("網通區").locator(".fp-chip").allInnerTexts()).join() === "R-N03");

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
  await check("taken off, it is back in the list", await until(async () => (await area("A 機房").locator(".fp-chip").allInnerTexts()).join() === "R-A01"));

  // —— box selection, elements ——
  await drag(await at(3, 12.6), await at(8.3, 14.2));
  await check("dragging a box selects exactly the row of four", await until(async () => (await page.locator(".fp-props").innerText()).includes("已選取 4 項")), (await page.locator(".fp-canvas .is-selected").allInnerTexts()).join(" ").replace(/\n/g, "/"));
  const pair = [await box("TPE1-B-R01"), await box("TPE1-B-R04")];
  await drag(await middle("TPE1-B-R01"), { x: pair[0].x + pair[0].width * 3.5, y: pair[0].y + pair[0].height / 2 });
  await page.waitForTimeout(400);
  await check("the selected row moves as one", Math.abs((await box("TPE1-B-R04")).x - pair[1].x - pair[0].width * 3) < 3);
  await drag(await middle("TPE1-B-R01"), { x: pair[0].x + pair[0].width / 2, y: pair[0].y + pair[0].height / 2 }); // and back
  await page.waitForTimeout(400);
  await page.locator('[data-id="TPE1-B-R02"]').click();
  await check("after a box selection, a click still picks one rack", await until(async () => (await page.locator(".fp-props h2").innerText()).includes("R-B02")));
  const block = await page.locator(".fp-parts button", { hasText: "區塊" }).boundingBox();
  await drag({ x: block.x + 20, y: block.y + 10 }, await at(21, 16));
  await page.locator(".fp-field", { hasText: "區塊名稱" }).locator("input").fill("備品區");
  await check("a block can be dragged in and named", await until(() => page.locator(".fp-part--block", { hasText: "備品區" }).count()));
  await page.locator(".fp-parts button", { hasText: "柱子" }).click();
  await check("clicking an element adds it to the plan", await until(() => page.locator(".fp-part--column").count()));
  const sized = page.locator(".fp-row", { hasText: "寬 m" }).locator("input");
  await sized.fill("0.9");
  await sized.press("Enter");
  await page.locator(".fp-row", { hasText: "深 m" }).locator("input").fill("0.45");
  await page.locator(".fp-row", { hasText: "深 m" }).locator("input").press("Enter");
  await check("a column takes the size typed in", await until(async () => { const c = await page.locator(".fp-part--column").boundingBox(); return Math.abs(c.width / c.height - 2) < 0.1; }));
  await page.locator(".fp-part--column").click();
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

  // —— groups and numbers, on a floor that starts empty ——
  const num = (id) => page.locator(`[data-id="${id}"] .fp-rack b`).innerText().catch(() => null);
  await check("racks in a group carry its numbers", (await num("TPE1-A-R06")) === "A6" && (await num("TPE1-A-R07")) === "A9");
  // —— inserting: the others make room to the right ——
  const rowB = async () => (await Promise.all(["06", "01", "02", "03", "04"].map((i) => num(`TPE1-B-R${i}`)))).join();
  const b1 = await middle("TPE1-B-R01");
  const chip6 = await area("B 機房").locator(".fp-chip", { hasText: "R-B06" }).boundingBox();
  await drag({ x: chip6.x + 8, y: chip6.y + 8 }, b1, false);
  const width = (await box("TPE1-B-R01")).width;
  await check("[insert] while carried, the row already opens up", await until(async () => Math.abs((await middle("TPE1-B-R01")).x - b1.x - width) < 2));
  await shot("insert");
  await page.keyboard.press("Escape");
  await page.mouse.up();
  await check("[insert] Escape closes it again", await until(async () => Math.abs((await middle("TPE1-B-R01")).x - b1.x) < 1) && !(await page.locator('[data-id="TPE1-B-R06"]').count()));
  await drag({ x: chip6.x + 8, y: chip6.y + 8 }, b1);
  await check("[insert] dropped on B1 it is B1, and the rest are B2–B5", await until(async () => (await rowB()) === "B1,B2,B3,B4,B5"), await rowB());
  await drag(await middle("TPE1-B-R04"), await middle("TPE1-B-R01"));
  await check("[insert] a rack from the same row goes in between", await until(async () => (await num("TPE1-B-R04")) === "B2" && (await num("TPE1-B-R01")) === "B3" && (await num("TPE1-B-R03")) === "B5"), await rowB());
  await page.locator('[data-id="TPE1-B-R01"]').click({ modifiers: ["Shift"] });
  await page.locator('[data-id="TPE1-B-R06"]').click({ modifiers: ["Shift"] });
  await page.getByRole("button", { name: "取消", exact: true }).click();
  await check("cancelled racks are no longer selected", await until(async () => !(await page.locator('[data-id="TPE1-B-R06"]').count())) && (await page.locator(".fp-props").innerText()).includes("2 項"), (await page.locator(".fp-props h2").innerText()));
  await page.locator(".fp-floors button", { hasText: "2F" }).click();
  await check("the other floor has its own areas", (await page.locator(".fp-area").count()) === 1 && (await page.locator(".fp-area").innerText()).includes("C 機房"));
  const field = (name) => page.locator(".fp-row", { hasText: name }).locator("input");
  await check("an empty floor is 6 × 6 m, 10 × 10 cells", (await page.locator(".fp-props").innerText()).includes("10 × 10 格"));
  await field("機房寬").fill("6.1");
  await field("機房寬").press("Enter");
  await check("a started cell counts: 6.1 m makes 11", await until(async () => (await page.locator(".fp-props").innerText()).includes("11 × 10 格")));
  await shot("partial");
  await field("機房寬").fill("12");
  await field("機房寬").press("Enter");
  await check("a wider room has more cells", await until(async () => (await page.locator(".fp-props").innerText()).includes("20 × 10 格")));
  await page.waitForTimeout(600);
  const cv = await page.locator(".fp-canvas").boundingBox();
  const fr = await page.locator(".fp-base").boundingBox();
  await check("and is centred again", Math.abs(fr.x + fr.width / 2 - cv.x - cv.width / 2) < 3);
  // room metres → screen on this floor
  const on = async (mx, my) => {
    const f = await page.locator(".fp-base").boundingBox();
    const k = f.width / (12 + 3.5);
    return { x: f.x + (mx + 1.75) * k, y: f.y + (my + 1.75) * k };
  };
  await area("C 機房").getByRole("button", { name: "劃定範圍" }).click();
  await drag(await on(0.6, 0.6), await on(11.4, 5.4));
  await until(async () => (await area("C 機房").innerText()).includes("已劃定"));
  await btn("建立群組").click();
  await drag(await on(1.2, 1.2), await on(6, 3.6), false);
  await shot("group");
  await page.mouse.up();
  await check("a drawn group gets the next letter and numbers 1–16", await until(async () => (await page.locator(".fp-props").innerText()).includes("A1 – A16")), (await page.locator(".fp-props h2").innerText()));
  const rack = area("C 機房").locator(".fp-chip", { hasText: "R-C01" });
  const rc = await rack.boundingBox();
  await drag({ x: rc.x + 8, y: rc.y + 8 }, await on(1.2 + 0.6 * 4 + 0.35, 1.2 + 0.5)); // roughly over cell 5
  await check("a rack dropped near a cell fills it and takes its number", await until(async () => (await num("TPE1-C-R01")) === "A5"), await num("TPE1-C-R01"));
  await area("C 機房").locator(".fp-chip", { hasText: "R-C02" }).click();
  const gb = await page.locator(".fp-group").boundingBox();
  const cb = await box("TPE1-C-R01");
  await check("cells and racks line up", Math.abs(cb.x - gb.x - cb.width * 4) < 1.5 && Math.abs(cb.y - gb.y) < 1.5 && Math.abs(gb.width - cb.width * 8) < 2, `${(cb.x - gb.x - cb.width * 4).toFixed(1)} px off`);
  await check("a clicked rack takes the lowest free number", await until(async () => (await num("TPE1-C-R02")) === "A1"));
  await drag(await middle("TPE1-C-R01"), await on(1.2 + 0.3, 3)); // first cell of row two
  await check("moved to the next row it becomes A9, and A1 stays A1", await until(async () => (await num("TPE1-C-R01")) === "A9") && (await num("TPE1-C-R02")) === "A1");
  await page.locator(".fp-group__name").click();
  await field("群組名稱").fill("K");
  await field("群組名稱").press("Enter");
  await check("renaming the group renames every number", await until(async () => (await num("TPE1-C-R01")) === "K9" && (await num("TPE1-C-R02")) === "K1"));
  const g0 = await middle("TPE1-C-R01");
  const tag = await page.locator(".fp-group__name").boundingBox();
  const grip = { x: tag.x + tag.width / 2, y: tag.y + tag.height / 2 };
  const far = await on(4.2, 0);
  const near = await on(3, 0);
  await drag(grip, { x: grip.x + (far.x - near.x), y: grip.y });
  await page.waitForTimeout(500);
  const g1 = await middle("TPE1-C-R01");
  await check("dragging the group's name moves its racks along", Math.abs(g1.x - g0.x - (far.x - near.x)) < 3 && (await num("TPE1-C-R01")) === "K9", `${(g1.x - g0.x).toFixed(0)} px`);
  await drag(await middle("TPE1-C-R02"), await on(10.5, 4.2));
  await check("outside a group a rack may stand on any cell, without a number", await until(async () => (await page.locator(".fp-props").innerText()).includes("無（不在群組內）")));
  await page.locator(".react-flow__pane").click({ position: { x: 5, y: 5 } });
  await page.locator(".fp-upload input").setInputFiles({ name: "plan.svg", mimeType: "image/svg+xml", buffer: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 60"><path d="M80 0V60" stroke="#557" stroke-width="2"/></svg>') });
  await check("a drawing can be uploaded", await until(() => page.locator(".fp-base image").count()));
  await shot("floor2");
  await field("機房寬").fill("6");
  await field("機房寬").press("Enter");
  await check("the room can't shrink under what stands in it", await until(async () => (await hint()).includes("放不下")));

  await check("no console errors", errs.length === 0, errs.slice(0, 3).join(" | "));
  await browser.close();
  const failed = results.filter((x) => !x).length;
  console.log(`\n${results.length - failed}/${results.length} floor plan checks passed`);
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(2); });
