import { chromium } from "playwright";
import fs from "node:fs";

const BASE = process.env.BASE_URL || "http://127.0.0.1:3100";
const OUT = "/tmp/bussola_shots";
const errors = [];
const browser = await chromium.launch({ headless: true, args: ["--no-sandbox"] });
const ctx = await browser.newContext({ viewport: { width: 1440, height: 960 }, acceptDownloads: true });
const page = await ctx.newPage();
page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
page.on("pageerror", (e) => errors.push(e.message));

// ---------------- Screener ----------------
await page.goto(`${BASE}/screener`, { waitUntil: "networkidle" });
const h2 = () => page.locator("#resultado-title").innerText();
console.log("screener inicial:", await h2());
await page.getByLabel("P/L máx").fill("10");
await page.waitForTimeout(350);
console.log("screener P/L<=10:", await h2());
await page.getByLabel("DY mín (%)").fill("6");
await page.waitForTimeout(350);
console.log("screener P/L<=10 & DY>=6:", await h2());
await page.locator("button.chip", { hasText: "Value com dividendos" }).click();
await page.waitForTimeout(350);
console.log("preset Value:", await h2(), "| P/L máx =", await page.getByRole("textbox", { name: "P/L máx", exact: true }).inputValue(), "| P/VP máx =", await page.getByRole("textbox", { name: "P/VP máx", exact: true }).inputValue(), "| DY mín =", await page.getByRole("textbox", { name: "DY mín (%)", exact: true }).inputValue());
const nFiltered = Number((await h2()).split(" ")[0]);
const [download] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: /Exportar CSV/ }).click()]);
const csvPath = await download.path();
const csv = fs.readFileSync(csvPath, "utf8");
const lines = csv.replace(/^\uFEFF/, "").trim().split(/\r?\n/);
console.log("CSV:", download.suggestedFilename(), "linhas de dados =", lines.length - 1, "esperado =", nFiltered, "| BOM =", csv.charCodeAt(0) === 0xFEFF, "| header =", lines[0].slice(0, 70));
await page.getByRole("button", { name: "Limpar" }).first().click();
await page.waitForTimeout(300);
console.log("após limpar:", await h2());
await page.screenshot({ path: `${OUT}/10-screener-viewport.png`, fullPage: false });

// ---------------- Comparar ----------------
await page.goto(`${BASE}/comparar?t=PETR4,VALE3`, { waitUntil: "networkidle" });
console.log("comparar colunas iniciais:", await page.locator("table.data thead th").count() - 1);
await page.getByLabel("Adicionar ativo ao comparador").fill("BBAS3");
await page.getByRole("button", { name: "Adicionar", exact: true }).click();
await page.waitForTimeout(300);
console.log("comparar após add BBAS3:", await page.locator("table.data thead th").count() - 1, "| melhor tags:", await page.locator(".best-tag").count(), "| pior tags:", await page.locator(".worst-tag").count());
await page.getByRole("button", { name: "Remover BBAS3 da comparação" }).click();
await page.waitForTimeout(200);
console.log("comparar após remover:", await page.locator("table.data thead th").count() - 1);

// ---------------- Watchlist ----------------
await page.goto(`${BASE}/watchlist`, { waitUntil: "networkidle" });
const alertsBefore = await page.locator("#alertas-title").innerText();
console.log("watchlist:", await page.locator("#watchlist-title").innerText(), "|", alertsBefore);
// criar alerta via UI
await page.getByRole("textbox", { name: "Ticker", exact: true }).fill("VALE3");
await page.locator("select").selectOption("preco_abaixo");
await page.getByRole("textbox", { name: "limite", exact: true }).fill("10");
await page.getByRole("button", { name: /Criar alerta/ }).click();
await page.waitForTimeout(900);
console.log("msg criação:", (await page.locator(".callout").first().innerText()).slice(0, 120));
console.log("após criar:", await page.locator("#alertas-title").innerText(), "|", await page.locator("#watchlist-title").innerText());
// pausar primeiro alerta ativo
const pauseBtn = page.locator("#alertas-title").locator("xpath=ancestor::section").locator("button[title='Pausar alerta']").first();
if (await pauseBtn.count()) { await pauseBtn.click(); await page.waitForTimeout(700); console.log("pausados:", await page.locator("#alertas-title").locator("xpath=ancestor::section").locator(".badge", { hasText: "pausado" }).count()); }

// ---------------- Carteira ----------------
await page.goto(`${BASE}/carteira`, { waitUntil: "networkidle" });
await page.getByRole("button", { name: "Preencher exemplo" }).first().click();
await page.getByRole("button", { name: /Importar CSV/ }).click();
await page.waitForTimeout(900);
console.log("msg import CSV UI:", (await page.locator(".callout").first().innerText()).slice(0, 140));
console.log("posições:", await page.locator("table.data tbody tr").count());
await page.screenshot({ path: `${OUT}/11-carteira-viewport.png`, fullPage: false });

// ---------------- Tema claro ----------------
await page.goto(`${BASE}/ativo/PETR4`, { waitUntil: "networkidle" });
await page.getByRole("button", { name: "Ativar tema claro" }).click();
await page.waitForTimeout(800);
console.log("tema após toggle:", await page.evaluate(() => document.documentElement.dataset.theme));
await page.screenshot({ path: `${OUT}/12-ativo-light.png`, fullPage: false });
await page.getByRole("button", { name: "Ativar tema escuro" }).click();
await page.waitForTimeout(400);

// ---------------- Mobile screener ----------------
await ctx.clearCookies();
await page.setViewportSize({ width: 390, height: 844 });
await page.goto(`${BASE}/screener`, { waitUntil: "networkidle" });
await page.waitForTimeout(500);
const ov = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth }));
console.log("mobile screener:", ov, ov.sw > ov.cw + 2 ? "OVERFLOW" : "ok");
await page.screenshot({ path: `${OUT}/13-screener-mobile.png`, fullPage: false });

console.log("ERROS:", errors.length, errors.slice(0, 5));
await browser.close();
