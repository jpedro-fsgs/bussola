import { chromium } from "playwright";
import AxeBuilder from "@axe-core/playwright";
import fs from "node:fs";

const BASE = process.env.BASE_URL || "http://127.0.0.1:3100";
const OUT = process.env.OUT_DIR || "/tmp/bussola_shots";
fs.mkdirSync(OUT, { recursive: true });

const errors = [];
const browser = await chromium.launch({ headless: true, args: ["--no-sandbox"] });
const ctx = await browser.newContext({ viewport: { width: 1440, height: 980 }, deviceScaleFactor: 1 });
const page = await ctx.newPage();
page.on("console", (m) => { if (m.type() === "error") errors.push(`console: ${m.text()}`); });
page.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));

async function shot(name) {
  await page.screenshot({ path: `${OUT}/${name}.png`, fullPage: true });
}

async function axe(name) {
  const res = await new AxeBuilder({ page }).analyze();
  const bad = res.violations.filter((v) => ["critical", "serious"].includes(v.impact ?? ""));
  console.log(`AXE ${name}: ${bad.length} critical/serious de ${res.violations.length} violações (${res.passes.length} passes)`);
  for (const v of bad.slice(0, 6)) console.log(`  - [${v.impact}] ${v.id}: ${v.help} (${v.nodes.length} nó(s)) ex.: ${v.nodes[0]?.target?.join(" ")}`);
  return bad.length;
}

// 1. Home
await page.goto(`${BASE}/`, { waitUntil: "networkidle" });
await page.waitForSelector("h1");
await shot("01-home-desktop");
await axe("home");

// Search interact
const search = page.locator(".hero-search input");
await search.fill("PETR");
await page.waitForSelector(".hero-search .search-result", { timeout: 6000 });
const hits = await page.locator(".hero-search .search-result").count();
console.log("Busca PETR:", hits, "resultado(s)");
await search.press("Enter");
await page.waitForURL("**/ativo/**", { timeout: 10000 });
await page.waitForSelector(".asset-title");
await page.waitForTimeout(1200);
console.log("Navegou para:", page.url());
await shot("02-ativo-visao");

// 2. Tabs on PETR4
const tabs = ["valuation", "fundamentos", "proventos", "tecnica", "fluxo", "documentos"];
for (const tab of tabs) {
  await page.locator(`#tab-${tab}`).click();
  await page.waitForTimeout(tab === "tecnica" ? 2400 : 900);
  await shot(`03-ativo-${tab}`);
  const panel = await page.locator(`#panel-${tab}`).innerText();
  console.log(`aba ${tab}: ${panel.length} chars, N/A=${(panel.match(/N\/A/g) ?? []).length}, canvas=${await page.locator(`#panel-${tab} canvas`).count()}`);
  if (tab === "tecnica") console.log("  svg painéis:", await page.locator("#panel-tecnica .panel-mini svg").count());
}
await axe("ativo-documentos");
await page.locator("#tab-visao").click();
await page.waitForTimeout(800);
await axe("ativo-visao");

// 3. Other pages desktop
for (const [name, path] of [["screener", "/screener"], ["comparar", "/comparar?t=PETR4,VALE3,ITUB4,WEGE3"], ["carteira", "/carteira"], ["watchlist", "/watchlist"], ["metodologia", "/como-calculamos"], ["status", "/status"]]) {
  await page.goto(`${BASE}${path}`, { waitUntil: "networkidle" });
  await page.waitForTimeout(500);
  await shot(`04-${name}`);
  await axe(name);
  console.log(`${name}: h1="${await page.locator("h1").first().innerText()}"`);
}

// 4. FII / ETF pages
for (const sym of ["BOVA11", "HGLG11", "MGLU3", "BBAS3", "TAEE11"]) {
  await page.goto(`${BASE}/ativo/${sym}`, { waitUntil: "networkidle" });
  await page.waitForTimeout(900);
  const h1 = await page.locator("h1").first().innerText();
  const kpi = await page.locator(".kpi-strip").innerText();
  console.log(`ativo ${sym}: h1="${h1.replace(/\s+/g, " ").trim()}" | N/A nos KPIs=${(kpi.match(/N\/A/g) ?? []).length}`);
  if (sym === "BOVA11" || sym === "BBAS3") {
    await shot(`05-${sym}-visao`);
    await page.locator("#tab-valuation").click();
    await page.waitForTimeout(600);
    await shot(`05-${sym}-valuation`);
    await page.locator("#tab-fundamentos").click();
    await page.waitForTimeout(600);
    await page.locator("#tab-proventos").click();
    await page.waitForTimeout(600);
    await page.locator("#tab-fluxo").click();
    await page.waitForTimeout(600);
  }
}

// 5. Mobile
await page.setViewportSize({ width: 390, height: 844 });
for (const [name, path] of [["home-mobile", "/"], ["ativo-mobile", "/ativo/PETR4"], ["screener-mobile", "/screener"], ["comparar-mobile", "/comparar?t=PETR4,VALE3,ITUB4"], ["carteira-mobile", "/carteira"], ["watchlist-mobile", "/watchlist"]]) {
  await page.goto(`${BASE}${path}`, { waitUntil: "networkidle" });
  await page.waitForTimeout(700);
  const overflow = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth }));
  console.log(`mobile ${name}: scrollWidth=${overflow.sw} clientWidth=${overflow.cw} ${overflow.sw > overflow.cw + 2 ? "⚠️ OVERFLOW HORIZONTAL" : "ok"}`);
  await page.screenshot({ path: `${OUT}/${name}.png`, fullPage: false });
}
await page.setViewportSize({ width: 320, height: 720 });
await page.goto(`${BASE}/ativo/PETR4`, { waitUntil: "networkidle" });
await page.waitForTimeout(600);
const ov320 = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth }));
console.log(`320px ativo: scrollWidth=${ov320.sw} clientWidth=${ov320.cw} ${ov320.sw > ov320.cw + 2 ? "⚠️ OVERFLOW" : "ok"}`);

console.log("ERROS DE CONSOLE/PAGE:", errors.length);
for (const e of errors.slice(0, 20)) console.log(" -", e);
await browser.close();
