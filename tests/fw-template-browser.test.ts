import { afterAll, beforeAll, expect, test } from "bun:test";
import { chromium, type BrowserContext, type Page } from "playwright";
import { mkdtemp, copyFile, rm } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { pathToFileURL } from "node:url";

// The data-contract test (fw-template.test.ts) proves the JSON validates and quotes.
// This proves the delivered app actually RENDERS it: restore the template through the
// real "Restore JSON backup" path in a fresh offline profile, then read the DOM.
let context: BrowserContext;
let page: Page;
let url: string;
let temporaryRoot: string;
let socketRoot: string;
const errors: string[] = [];
const sandboxException = process.getuid?.() === 0;
const saved = async (p: Page = page) => { await p.getByTestId("storage-status").filter({ hasText: "Saved" }).waitFor(); };

beforeAll(async () => {
  if (Bun.semver.order(Bun.version, "1.4.0") < 0) throw new Error(`Browser tests need Bun 1.4.0 or later; found ${Bun.version}.`);
  const build = Bun.spawn(["bun", "scripts/build.ts"], { stdout: "pipe", stderr: "pipe" });
  const status = await build.exited; if (status !== 0) throw new Error(await new Response(build.stderr).text());
  temporaryRoot = await mkdtemp(join(process.cwd(), ".fieldboard-test-fwbr-"));
  socketRoot = await mkdtemp(join(tmpdir(), "fb-"));
  const isolated = await mkdtemp(join(temporaryRoot, "isolated-"));
  const profile = await mkdtemp(join(temporaryRoot, "profile-"));
  const file = join(isolated, "fieldboard.html"); await copyFile("dist/fieldboard.html", file);
  url = pathToFileURL(file).href;
  context = await chromium.launchPersistentContext(profile, { executablePath: process.env.CHROMIUM_PATH || "/usr/sbin/chromium", headless: true, env: { ...process.env, TMPDIR: socketRoot }, chromiumSandbox: !sandboxException, viewport: { width: 1440, height: 1000 }, acceptDownloads: true });
  context.setDefaultTimeout(8000);
  await context.setOffline(true);
  await context.route(/^https?:/, r => r.abort());
  page = context.pages()[0] ?? await context.newPage();
  page.on("pageerror", e => errors.push(e.message));
  await page.goto(url); await saved();
}, 60000);

afterAll(async () => {
  await context?.close().catch(() => {});
  if (temporaryRoot) await rm(temporaryRoot, { recursive: true, force: true });
  if (socketRoot) await rm(socketRoot, { recursive: true, force: true });
});

test("the FW template restores through the real path and renders both boards, epics and milestones", async () => {
  // Restore the shipped template through the app's own backup-restore input.
  await page.getByLabel("Restore JSON backup").setInputFiles("templates/fw-design-pipeline.json");
  await saved();

  // The single project auto-selects and its name shows in the sidebar.
  await page.locator(".project-name", { hasText: "FW design project (template)" }).first().waitFor();

  // Both boards are offered in the board selector.
  const boardNames = await page.locator("#board-select option").allTextContents();
  expect(boardNames).toEqual(["FW design pipeline", "Program overview (stakeholders)"]);

  // The engineering board (default) renders the nine-column stage ladder. It groups by
  // label, so column headers paint as .swimlane-col-head h2; the PM board (no swimlane)
  // uses plain .column-heading h2. Cover both render modes.
  const headings = await page.locator(".column-heading h2, .swimlane-col-head h2").allTextContents();
  const cols = ["Requirements & scoping", "Spec & architecture", "Design (RTL / FW)", "Verification (sim)", "Integration & synthesis", "Bring-up (bench)", "HW verification", "Release", "Done"];
  for (const c of cols) expect(headings.some(h => h.trim().startsWith(c)), `column ${c} not rendered (got: ${headings.join(" | ")})`).toBe(true);

  // Module cards render as card faces on the engineering board.
  expect(await page.getByRole("button", { name: "Open card: CSR block: hand-written register bank + decode" }).count()).toBe(1);
  expect(await page.getByRole("button", { name: "Open card: Board bring-up (soft-processor system with peripherals)" }).count()).toBe(1);

  // A milestone chip is painted on a card face (Spec freeze sits on the spec cards).
  expect(await page.locator(".milestone-chip", { hasText: "Spec freeze" }).count()).toBeGreaterThan(0);

  // Visual evidence for a human viewer.
  await page.screenshot({ path: "evidence/fw-template-engineering-board.png", fullPage: true });

  // Switch to the stakeholder board: the five block roll-ups render, in plain language.
  await page.selectOption("#board-select", { label: "Program overview (stakeholders)" });
  await saved();
  for (const t of ["Control software & settings registers", "Timing, clocks & internal connections", "Measurement & signal processing", "High-speed data link", "System assembly, hardware test & release"]) {
    expect(await page.getByRole("button", { name: `Open card: ${t}` }).count(), `PM card ${t} not rendered`).toBe(1);
  }
  await page.screenshot({ path: "evidence/fw-template-pm-board.png", fullPage: true });

  expect(errors, `page errors: ${errors.join("; ")}`).toEqual([]);
});