import { expect, test } from "bun:test";
import { chromium, type Page } from "playwright";
import { mkdtemp, copyFile, rm } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { pathToFileURL } from "node:url";

const saved = async (p: Page) => { await p.getByTestId("storage-status").filter({ hasText: "Saved" }).waitFor(); };
const openAdvanced = async (p: Page) => { await p.locator("#effort-form > details#effort-advanced > summary").click(); };

test("daily-use planning: factor presets, maturity seeding, copy estimate, quote readiness, calibration stats and the bring-up offer", async () => {
  const build = Bun.spawn(["bun", "scripts/build.ts"], { stdout: "pipe", stderr: "pipe" }); expect(await build.exited).toBe(0);
  const root = await mkdtemp(join(process.cwd(), ".fieldboard-test-usability-"));
  const socketRoot = await mkdtemp(join(tmpdir(), "fb-"));
  const file = join(root, "fieldboard.html"); await copyFile("dist/fieldboard.html", file);
  const context = await chromium.launchPersistentContext(join(root, "profile"), { executablePath: process.env.CHROMIUM_PATH || "/usr/sbin/chromium", headless: true, chromiumSandbox: process.getuid?.() !== 0, env: { ...process.env, TMPDIR: socketRoot }, viewport: { width: 1440, height: 1100 } });
  context.setDefaultTimeout(6000); await context.setOffline(true);
  const errors: string[] = [];
  await context.route(/^https?:/, r => r.abort());
  const page = context.pages()[0]!; page.on("pageerror", e => errors.push(e.message));
  page.on("dialog", async d => { await d.accept(); });
  const addCard = async (title: string) => {
    await page.locator(".column").first().getByRole("button", { name: "Add card at bottom" }).click();
    await page.getByPlaceholder("Card title").fill(title); await page.getByPlaceholder("Card title").press("Enter"); await saved(page);
  };
  try {
    await page.goto(pathToFileURL(file).href); await saved(page);
    await page.getByRole("button", { name: "New project", exact: true }).click();
    await page.getByLabel("Project name", { exact: true }).fill("Usability");
    await page.getByRole("button", { name: "Create project", exact: true }).click(); await saved(page);
    await addCard("CSR card"); await addCard("FSM card"); await addCard("Board card");

    // --- Factor presets: advanced is collapsed on a fresh estimate; a named condition fills the numeric.
    await page.getByRole("button", { name: "Open card: CSR card", exact: true }).click();
    await page.getByRole("button", { name: "Start IED estimate", exact: true }).click();
    expect(await page.locator("#effort-form > details#effort-advanced").getAttribute("open")).toBeNull();
    expect(await page.getByLabel("Spec factor condition", { exact: true }).inputValue()).toBe("frozen");
    await page.getByLabel("Category", { exact: true }).selectOption({ label: "Register interface (design)" });
    await page.getByLabel("Subcategory", { exact: true }).selectOption({ label: "Hand-written CSR with decode logic" });
    await openAdvanced(page);
    await page.getByLabel("Spec factor condition", { exact: true }).selectOption({ label: "Minor gaps, evolving parameters (×1.25)" });
    expect(await page.getByLabel("Spec factor", { exact: true }).inputValue()).toBe("1.25");
    await saved(page);
    expect(await page.locator("#effort-result").textContent()).toContain("4.38 IED");
    // Typing a non-preset value flips the condition select to Custom and the form stays open on reload.
    await page.getByLabel("Spec factor", { exact: true }).fill("2"); await page.getByLabel("Spec factor", { exact: true }).press("Tab"); await saved(page);
    expect(await page.getByLabel("Spec factor condition", { exact: true }).inputValue()).toBe("custom");
    expect((await page.locator("#effort-form > details#effort-advanced").getAttribute("open"))).toBe("");
    await page.getByRole("button", { name: "Close card", exact: true }).click();

    // --- Project maturity seeds new estimates; copy estimate clones a sibling's sizing.
    await page.getByRole("button", { name: "Effort & planning", exact: true }).click();
    await page.getByRole("button", { name: "Enable project planning", exact: true }).click();
    await page.getByLabel("Top-level spec maturity", { exact: true }).selectOption({ label: "Mostly clear, parameters shifting" }); await saved(page);
    await page.getByRole("button", { name: "Close dialog", exact: true }).click();
    await page.getByRole("button", { name: "Open card: FSM card", exact: true }).click();
    await page.getByRole("button", { name: "Start IED estimate", exact: true }).click();
    expect(await page.getByLabel("Spec factor", { exact: true }).inputValue()).toBe("1.25");
    expect(await page.getByLabel("Spec factor condition", { exact: true }).inputValue()).toBe("gaps");
    await page.getByLabel("Category", { exact: true }).selectOption({ label: "Control logic / FSM (design)" });
    await page.getByLabel("Subcategory", { exact: true }).selectOption({ label: "Standard FSM (5–10 states)" }); await saved(page);
    await page.getByLabel("Copy estimate from card", { exact: true }).selectOption({ label: "CSR card" });
    await page.getByRole("button", { name: "Copy estimate", exact: true }).click(); await saved(page);
    expect(await page.getByLabel("Category", { exact: true }).inputValue()).toBe("register-interface");
    expect(await page.getByLabel("Spec factor", { exact: true }).inputValue()).toBe("2");
    expect(await page.getByLabel("Requested scope", { exact: true }).inputValue()).toBe("");
    await page.getByRole("button", { name: "Close card", exact: true }).click();

    // --- Board bring-up card, then the double-count offer in the planning summary.
    await page.getByRole("button", { name: "Open card: Board card", exact: true }).click();
    await page.getByRole("button", { name: "Start IED estimate", exact: true }).click();
    await page.getByLabel("Category", { exact: true }).selectOption({ label: "Board bring-up (lab)" });
    await page.getByLabel("Subcategory", { exact: true }).selectOption({ label: "Known board or reference design" }); await saved(page);
    await page.getByRole("button", { name: "Close card", exact: true }).click();
    await page.getByRole("button", { name: "Effort & planning", exact: true }).click();
    expect(await page.locator("#planning-results").textContent()).toContain("quote is ready");
    expect(await page.locator("#planning-results").textContent()).toContain("paid twice");
    await page.getByRole("button", { name: "Zero the bring-up overhead", exact: true }).click(); await saved(page);
    expect(await page.locator("#planning-results").textContent()).toContain("Bring-up overhead is zeroed because 1 card");

    // --- Calibration stats: log an actual on the CSR card, then apply the measured factor.
    await page.getByRole("button", { name: "Close dialog", exact: true }).click();
    await page.getByRole("button", { name: "Open card: CSR card", exact: true }).click();
    await page.getByLabel("Actual IED", { exact: true }).fill("8");
    await page.getByLabel("Missed factor / learning", { exact: true }).fill("reset behavior");
    await page.getByRole("button", { name: "Log calibration", exact: true }).click(); await saved(page);
    await page.getByRole("button", { name: "Close card", exact: true }).click();
    await page.getByRole("button", { name: "Effort & planning", exact: true }).click();
    expect(await page.locator("#planning-results").textContent()).toContain("Calibration by category");
    expect(await page.locator("#planning-results").textContent()).toContain("Hand-written CSR with decode logic");
    expect(await page.locator("#planning-results").textContent()).toContain("1.14");
    await page.getByRole("button", { name: "Use 1.14", exact: true }).click(); await saved(page);
    // The first catalog subcategory input is Register interface / Hand-written CSR: its factor is now measured.
    const catalogFactor = await page.evaluate(() => document.querySelector<HTMLInputElement>(".catalog-sub input[type=number]")?.value);
    expect(catalogFactor).toBe("1.14");

    // --- Tracked-time suggestion and the done-column nudge (U05).
    await page.getByRole("button", { name: "Close dialog", exact: true }).click();
    await page.getByRole("button", { name: "Open card: FSM card", exact: true }).click();
    await page.getByLabel("Entry date", { exact: true }).fill("2026-12-01");
    await page.getByLabel("Entry duration", { exact: true }).fill("390");
    await page.getByRole("button", { name: "Add entry", exact: true }).click(); await saved(page);
    // The effort section offers the suggestion when the card is (re)opened with tracked time on it.
    await page.getByRole("button", { name: "Close card", exact: true }).click();
    await page.getByRole("button", { name: "Open card: FSM card", exact: true }).click();
    const trackedButton = page.getByRole("button", { name: /Use tracked time/ });
    expect(await trackedButton.count()).toBe(1);
    expect(await trackedButton.textContent()).toContain("6h 30m");
    await trackedButton.click();
    expect(await page.getByLabel("Actual IED", { exact: true }).inputValue()).toBe("1");
    // Moving the card to a done column without logging turns the nudge on; logging clears it.
    await page.getByLabel("Move to column", { exact: true }).selectOption({ index: 4 });
    await saved(page);
    expect(await page.locator("#calibration-nudge").textContent()).toContain("Done but not calibrated");
    await page.getByLabel("Actual IED", { exact: true }).fill("3");
    await page.getByLabel("Missed factor / learning", { exact: true }).fill("nudge probe");
    await page.getByRole("button", { name: "Log calibration", exact: true }).click(); await saved(page);
    expect(await page.locator("#calibration-nudge").textContent()).toBe("");
    await page.getByRole("button", { name: "Close card", exact: true }).click();

    // --- Quote readiness drill-down: an unsized card is listed and opens on click.
    await addCard("Unscoped");
    await page.getByRole("button", { name: "Effort & planning", exact: true }).click();
    const results = page.locator("#planning-results");
    expect(await results.textContent()).toContain("has no IED estimate");
    await results.getByRole("button", { name: "Unscoped", exact: true }).click();
    expect(await page.locator("#detail").isVisible()).toBe(true);
    expect(await page.getByLabel("Title", { exact: true }).inputValue()).toBe("Unscoped");
    expect(errors).toEqual([]);
  } finally {
    await context.close(); await rm(root, { recursive: true, force: true }); await rm(socketRoot, { recursive: true, force: true });
  }
}, 120_000);