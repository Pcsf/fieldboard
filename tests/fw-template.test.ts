import { expect, test } from "bun:test";
import { validateWorkspace } from "../src/model";
import { estimateProject } from "../src/planning";

// The shipped FW design pipeline template must load through the app's own validator,
// quote cleanly (every card sized, no architecture gaps), and carry the structure the
// guidance promises: stage columns, epics with children, dependencies, milestones,
// a board template and reusable card templates.
const file = Bun.file("templates/fw-design-pipeline.json");

test("fw template: file exists and validates as a workspace", async () => {
  expect(await file.exists()).toBe(true);
  const w = validateWorkspace(await file.json());
  expect(w.projects).toHaveLength(1);
});

test("fw template: quote is quotable with every card sized", async () => {
  const w = validateWorkspace(await file.json());
  const project = w.projects[0]!;
  expect(project.planning).toBeDefined();
  // estimateProject() does not return a `quotable` flag; a non-null weeks/sprints quote
  // is computed only when the quote is quotable, and blockers names every withholding card.
  const quote = estimateProject(w, project.id);
  expect(quote.blockers).toEqual([]);
  expect(quote.unestimated).toBe(0);
  expect(quote.architectureGaps).toBe(0);
  expect(quote.weeks).not.toBeNull();
  expect(quote.sprints).not.toBeNull();
  expect(quote.cardCount).toBeGreaterThan(20);
  // Every card carries a non-zero effort upper bound.
  for (const c of w.cards) {
    expect(c.effort, `card ${c.id} has no effort`).toBeDefined();
    expect(c.effort!.verification[1]! + c.effort!.rtl[1]! + c.effort!.other[1]!, `card ${c.id} sized at zero`).toBeGreaterThan(0);
  }
});

test("fw template: stage ladder columns with WIP limits and a done column", async () => {
  const w = validateWorkspace(await file.json());
  const board = w.boards[0]!;
  const cols = w.columns.filter(c => c.boardId === board.id).sort((a, b) => a.position - b.position);
  expect(cols.map(c => c.name)).toEqual([
    "Requirements & scoping", "Spec & architecture", "Design (RTL / FW)", "Verification (sim)",
    "Integration & synthesis", "Bring-up (bench)", "HW verification", "Release", "Done",
  ]);
  expect(cols[cols.length - 1]!.done).toBe(true);
  expect(cols.some(c => c.wipLimit !== null)).toBe(true);
  // Epic parents live on the PM board; a same-board-only epic swimlane would drop
  // cross-board-parented cards (lanesFor builds lanes from the board's own cards),
  // so the engineering board groups by label instead.
  expect(board.swimlane).toBe("label");
});

test("fw template: PM board carries the block roll-ups in plain language, once only", async () => {
  const w = validateWorkspace(await file.json());
  expect(w.boards).toHaveLength(2);
  const pm = w.boards.find(b => b.id === "board-pm-overview")!;
  expect(pm).toBeDefined();
  expect(pm.swimlane).toBe("none");
  const cols = w.columns.filter(c => c.boardId === pm.id).sort((a, b) => a.position - b.position);
  expect(cols.map(c => c.name)).toEqual(["Planned", "In progress", "Needs your decision", "Delivered"]);
  expect(cols[cols.length - 1]!.done).toBe(true);
  const pmCards = w.cards.filter(c => cols.some(col => col.id === c.columnId));
  // The five block roll-ups are the PM board's cards -- and they exist exactly once,
  // on this board, so project totals never count the same work twice.
  expect(pmCards).toHaveLength(5);
  for (const c of pmCards) {
    expect(c.effort).toBeDefined();
    expect(w.cards.some(k => k.parentId === c.id), `roll-up ${c.id} has no children`).toBe(true);
    // Children stay on the engineering board.
    for (const k of w.cards.filter(k => k.parentId === c.id)) {
      expect(cols.some(col => col.id === k.columnId), `child ${k.id} must not sit on the PM board`).toBe(false);
    }
  }
});

test("fw template: epics carry children across stages and dependencies", async () => {
  const w = validateWorkspace(await file.json());
  const parents = w.cards.filter(c => w.cards.some(k => k.parentId === c.id));
  expect(parents.length).toBeGreaterThanOrEqual(5);
  for (const p of parents) {
    const kids = w.cards.filter(k => k.parentId === p.id);
    expect(kids.length).toBeGreaterThanOrEqual(2);
    // Epic spans more than one stage column.
    const cols = new Set(kids.map(k => w.columns.find(c => c.id === k.columnId)!.name));
    expect(cols.size).toBeGreaterThanOrEqual(2);
  }
  // Physical ordering is expressed: at least the bring-up chain is wired.
  const withBlockers = w.cards.filter(c => (c.blockedBy ?? []).length > 0);
  expect(withBlockers.length).toBeGreaterThanOrEqual(8);
});

test("fw template: milestones cover the program spine and are referenced", async () => {
  const w = validateWorkspace(await file.json());
  const project = w.projects[0]!;
  const names = (project.milestones ?? []).map(m => m.name);
  expect(names).toEqual(["Spec freeze", "Timing closed", "First bit on the board", "HW verification sign-off", "Release"]);
  for (const m of project.milestones ?? []) {
    expect(w.cards.some(c => c.milestoneId === m.id), `milestone ${m.name} has no card`).toBe(true);
  }
});

test("fw template: board template and card templates ship with the workspace", async () => {
  const w = validateWorkspace(await file.json());
  const bt = (w.boardTemplates ?? []).find(t => t.name === "FW design pipeline");
  expect(bt).toBeDefined();
  expect(bt!.columns).toHaveLength(9);
  expect(bt!.columns.filter(c => c.done)).toHaveLength(1);
  const pmt = (w.boardTemplates ?? []).find(t => t.name === "Program overview (stakeholders)");
  expect(pmt).toBeDefined();
  expect(pmt!.columns).toHaveLength(4);
  expect(pmt!.columns.filter(c => c.done)).toHaveLength(1);
  expect((w.cardTemplates ?? []).length).toBeGreaterThanOrEqual(6);
  for (const t of w.cardTemplates ?? []) expect(t.subtasks.length).toBeGreaterThan(0);
});