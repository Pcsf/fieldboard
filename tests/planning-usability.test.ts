import { expect, test } from "bun:test";
import { createWorkspace, createProject, createCard, editCard, moveCard } from "../src/model";
import {
  factorPresets, matchFactorPreset, copyEffort, calibrationStats, applyMeasuredFactor,
  maturitySpecFactor, projectOfCard, bringupCardCount, estimateProject, defaultEffort,
  defaultPlanning, recordCalibration, effectiveCatalog, validateEffort, type FactorKey,
} from "../src/planning";
import { suggestedActualIED } from "../src/time-tracking";

function fixture() {
  const w = createWorkspace(); const p = createProject(w, "FPGA");
  const columnId = w.columns[0]!.id;
  const a = createCard(w, columnId, "A", "bottom");
  const b = createCard(w, columnId, "B", "bottom");
  return { w, p, a, b, columnId };
}

function csrEffort() {
  const e = defaultEffort();
  Object.assign(e, { category: "register-interface", subcategory: "hand-written-csr", subcategoryFactor: 1, baseline: "custom", rtl: [2, 2], verification: [1.5, 1.5], other: [0, 0] });
  return e;
}

test("every factor preset maps to a value the effort validator accepts and matches back by value", () => {
  const keys: FactorKey[] = ["spec", "clock", "utilization", "reuse", "verification", "lab"];
  for (const key of keys) {
    const presets = factorPresets[key];
    expect(presets.length).toBeGreaterThanOrEqual(2);
    for (const preset of presets) {
      expect(preset.value).toBeGreaterThanOrEqual(.01);
      expect(preset.value).toBeLessThanOrEqual(10);
      expect(matchFactorPreset(key, preset.value)?.id).toBe(preset.id);
      // A value that matches a preset must survive the effort validator untouched.
      const e = csrEffort(); e.factors[key] = preset.value;
      expect(() => validateEffort(e)).not.toThrow();
    }
    expect(matchFactorPreset(key, 1.234567)).toBeUndefined();
  }
});

test("copyEffort clones category, factors and sizes but clears scope, assumptions and sprint", () => {
  const { w, a, b } = fixture();
  const source = csrEffort();
  source.factors.spec = 1.25; source.factors.lab = 1.25; source.scope = "decode logic"; source.assumptions = "3.3V IO"; source.sprint = 2;
  editCard(w, a.id, { effort: source });
  editCard(w, b.id, { effort: defaultEffort() });
  const activitiesBefore = w.activities.length;
  copyEffort(w, b.id, a.id);
  expect(b.effort!.category).toBe("register-interface");
  expect(b.effort!.subcategory).toBe("hand-written-csr");
  expect(b.effort!.factors).toEqual(source.factors);
  expect(b.effort!.rtl).toEqual([2, 2]);
  expect(b.effort!.verification).toEqual([1.5, 1.5]);
  expect(b.effort!.scope).toBe("");
  expect(b.effort!.assumptions).toBe("");
  expect(b.effort!.sprint).toBeNull();
  expect(() => validateEffort(b.effort!)).not.toThrow();
  expect(w.activities.length).toBe(activitiesBefore + 1);
  expect(() => copyEffort(w, b.id, "no-such-card")).toThrow();
  const plain = createCard(w, w.columns[0]!.id, "plain", "bottom");
  expect(() => copyEffort(w, b.id, plain.id)).toThrow(/no IED estimate/i);
  expect(() => copyEffort(w, plain.id, a.id)).toThrow();
});

test("suggestedActualIED converts tracked time to IED at 6.5 hours per day", () => {
  expect(suggestedActualIED([])).toBeNull();
  const start = "2026-01-05T08:00:00.000Z";
  const end = (hours: number) => new Date(Date.parse(start) + hours * 3600_000).toISOString();
  expect(suggestedActualIED([{ id: "1", start, end: end(6.5) }])).toBe(1);
  expect(suggestedActualIED([{ id: "1", start, end: end(3.25) }])).toBe(0.5);
  // 1 h + 1.5 h tracked = 2.5 h; 2.5 / 6.5 = 0.3846... rounds to 0.38.
  expect(suggestedActualIED([{ id: "1", start, end: end(1) }, { id: "2", start: end(2), end: end(3.5) }])).toBe(0.38);
});

test("calibrationStats aggregates actual/estimate ratios per category and subcategory", () => {
  const { w, p, a, b, columnId } = fixture();
  const other = createCard(w, columnId, "C", "bottom");
  const e1 = csrEffort(); editCard(w, a.id, { effort: e1 }); recordCalibration(w, a.id, 7, "reset behavior");
  const e2 = csrEffort(); editCard(w, b.id, { effort: e2 }); recordCalibration(w, b.id, 3.5, "");
  const e3 = defaultEffort(); Object.assign(e3, { category: "control-fsm", subcategory: "standard-fsm", subcategoryFactor: 1, rtl: [2, 2], verification: [2, 2] });
  editCard(w, other.id, { effort: e3 }); recordCalibration(w, other.id, 8, "");
  const stats = calibrationStats(w, p.id);
  const csr = stats.find(s => s.categoryId === "register-interface" && s.subcategoryId === "hand-written-csr")!;
  expect(csr.count).toBe(2);
  expect(csr.medianRatio).toBe(1.5);
  expect(csr.minRatio).toBe(1);
  expect(csr.maxRatio).toBe(2);
  expect(csr.categoryName).toBe("Register interface");
  expect(csr.subcategoryName).toBe("Hand-written CSR with decode logic");
  const fsm = stats.find(s => s.categoryId === "control-fsm")!;
  expect(fsm.count).toBe(1);
  expect(fsm.medianRatio).toBe(2);
  expect(stats.length).toBe(2);
});

test("applyMeasuredFactor scales the workspace catalog factor inside validator bounds", () => {
  const { w } = fixture();
  applyMeasuredFactor(w, "register-interface", "hand-written-csr", 1.5);
  const cat = effectiveCatalog(w).find(c => c.id === "register-interface")!;
  expect(cat.subcategories.find(s => s.id === "hand-written-csr")!.factor).toBe(1.5);
  // The built-in defaults are never edited in place: a second workspace keeps factor 1.
  const other = fixture();
  expect(effectiveCatalog(other.w).find(c => c.id === "register-interface")!.subcategories[0]!.factor).toBe(1);
  expect(() => applyMeasuredFactor(w, "register-interface", "hand-written-csr", 100)).toThrow(/0.01/);
  expect(() => applyMeasuredFactor(w, "no-such", "hand-written-csr", 1)).toThrow();
  expect(() => applyMeasuredFactor(w, "register-interface", "no-such", 1)).toThrow();
});

test("estimateProject lists one blocker per card that withholds the calendar quote", () => {
  const { w, p, a, b, columnId } = fixture();
  p.planning = defaultPlanning();
  const zero = createCard(w, columnId, "zero", "bottom");
  editCard(w, zero.id, { effort: defaultEffort() });
  const gap = createCard(w, columnId, "gap", "bottom");
  const gapEffort = csrEffort(); gapEffort.factors.spec = 5; editCard(w, gap.id, { effort: gapEffort });
  const sized = createCard(w, columnId, "sized", "bottom");
  editCard(w, sized.id, { effort: csrEffort() });
  const result = estimateProject(w, p.id);
  const kinds = Object.fromEntries(result.blockers.map(x => [x.title, x.kind]));
  expect(kinds["A"]).toBe("no-effort");
  expect(kinds["B"]).toBe("no-effort");
  expect(kinds["zero"]).toBe("zero");
  expect(kinds["gap"]).toBe("gap");
  expect(kinds["sized"]).toBeUndefined();
  expect(result.blockers.every(x => !x.archived)).toBe(true);
  expect(result.unestimated).toBe(3);
  expect(result.architectureGaps).toBe(1);
  editCard(w, a.id, { effort: csrEffort() }); editCard(w, b.id, { effort: csrEffort() });
  expect(estimateProject(w, p.id).blockers.length).toBe(2);
  // Archived cards still scope the project, so their blockers stay listed and flagged.
  const archived = createCard(w, columnId, "arch", "bottom");
  editCard(w, archived.id, { effort: defaultEffort() });
  w.cards.find(c => c.id === archived.id)!.archived = true;
  const blocker = estimateProject(w, p.id).blockers.find(x => x.title === "arch")!;
  expect(blocker.archived).toBe(true);
});

test("maturitySpecFactor seeds the per-card spec factor and projectOfCard resolves a card's project", () => {
  expect(maturitySpecFactor("frozen")).toBe(1);
  expect(maturitySpecFactor("clear")).toBe(1.25);
  expect(maturitySpecFactor("concept")).toBe(1.6);
  expect(maturitySpecFactor("unknown")).toBe(1);
  expect(maturitySpecFactor(undefined)).toBe(1);
  const { w, p, a } = fixture();
  expect(projectOfCard(w, a.id)?.id).toBe(p.id);
  expect(projectOfCard(w, "no-such-card")).toBeUndefined();
});

test("bringupCardCount counts cards estimated with the Board bring-up category", () => {
  const { w, p, a, b } = fixture();
  p.planning = defaultPlanning();
  const bringup = defaultEffort();
  Object.assign(bringup, { category: "board-bringup", subcategory: "known-board", subcategoryFactor: .6, other: [2.4, 6] });
  editCard(w, a.id, { effort: bringup });
  editCard(w, b.id, { effort: csrEffort() });
  expect(bringupCardCount(w, p.id)).toBe(1);
});