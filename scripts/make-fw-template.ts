// Builds templates/fw-design-pipeline.json: a Fieldboard workspace with the FW design
// pipeline project, epics, milestones, dependencies, IED estimates from the built-in
// catalog, a board template and reusable card templates. Run: bun scripts/make-fw-template.ts
import { validateWorkspace, type Card, type Column, type Workspace } from "../src/model";
import { catalogEffort, defaultCatalog, defaultPlanning, estimateProject, type Effort } from "../src/planning";

const now = new Date();
const iso = now.toISOString();
const dateIn = (days: number) => new Date(now.getTime() + days * 86400_000).toISOString().slice(0, 10);

const MEMBER = "member-engineer";
const PROJECT = "project-fw-template";
const BOARD = "board-fw-pipeline";
const PM_BOARD = "board-pm-overview";

const label = (id: string, name: string, color: string) => ({ id, name, color });
const labels = [
  label("label-spec", "spec", "#b08a3e"),
  label("label-design", "design", "#4a7ebb"),
  label("label-verification", "verification", "#7a5fb5"),
  label("label-lab", "lab", "#b05555"),
  label("label-process", "process", "#6b7280"),
];

const columns: [string, string, number | null, boolean, number | null][] = [
  ["col-req", "Requirements & scoping", null, false, null],
  ["col-spec", "Spec & architecture", null, false, null],
  ["col-design", "Design (RTL / FW)", 4, false, 14],
  ["col-sim", "Verification (sim)", 3, false, null],
  ["col-int", "Integration & synthesis", null, false, null],
  ["col-bringup", "Bring-up (bench)", 2, false, null],
  ["col-hw", "HW verification", 3, false, null],
  ["col-release", "Release", 1, false, null],
  ["col-done", "Done", null, true, null],
];
// Stakeholder board: plain-language kanban over the same program. Its cards ARE the
// block roll-up epics (moved here, not duplicated), so project totals count each
// unit of work exactly once and the PM sees block progress, remaining effort and
// milestone chips without engineering vocabulary.
const pmColumns: [string, string, number | null, boolean, number | null][] = [
  ["pmb-plan", "Planned", null, false, null],
  ["pmb-doing", "In progress", null, false, null],
  ["pmb-blocked", "Needs your decision", null, false, null],
  ["pmb-done", "Delivered", null, true, null],
];

// Factors as named presets from the estimation model: spec "mostly clear" x1.25,
// 2-3 related clocks x1.15, directed verification TB x1, shared lab x1.25.
const F_DESIGN = { spec: 1.25, clock: 1.15, utilization: 1, reuse: 1, verification: 1, lab: 1 };
const F_PLAIN = { spec: 1, clock: 1, utilization: 1, reuse: 1, verification: 1, lab: 1 };
const F_LAB = { spec: 1, clock: 1, utilization: 1, reuse: 1, verification: 1, lab: 1.25 };

function catEffort(category: string, subcategory: string, factors: Effort["factors"], scope: string, assumptions = ""): Effort {
  return { ...catalogEffort(defaultCatalog, category, subcategory), factors, scope, assumptions, sprint: null };
}
function customEffort(rtl: [number, number], verification: [number, number], other: [number, number], factors: Effort["factors"], scope: string, assumptions = ""): Effort {
  return { baseline: "custom", rtl, verification, other, factors, scope, assumptions, sprint: null, category: "custom", subcategory: "custom" };
}

interface CardSpec {
  id: string; col: string; title: string; description: string;
  effort: Effort; labels: string[]; parentId?: string; blockedBy?: string[];
  milestoneId?: string; priority?: Card["priority"]; subtasks?: string[];
}

const C: CardSpec[] = [
  // --- Requirements & scoping ---
  { id: "c-scope", col: "col-req", title: "Answer the six scoping questions; record the answers",
    description: "Done when every answer is written into the project planning assumptions and the whole-program band is chosen. The spec-maturity factor is worth more than any other factor; do not quote before this card is done.",
    effort: customEffort([0, 0], [0, 0], [1, 2], F_PLAIN, "Scoping pass before any module estimate exists.", "Process card; small deliberate reserve, not design work."),
    labels: ["label-process"], priority: "high",
    subtasks: ["Clock-domain picture: 1 domain or 3+ async?", "Bit-accurate reference exists, or must be built?", "Verification bar: directed sanity vs constrained-random + coverage?", "Device: new, familiar, or EOL migration?", "Who owns the spec, and is it frozen?", "Hardware available for bring-up, and is the lab shared?"] },
  { id: "c-bar", col: "col-req", title: "Define the verification bar and acceptance criteria",
    description: "Done when the sim verification depth and the on-hardware pass criteria are written down and agreed. This sets the verification factor on every module card.",
    effort: customEffort([0, 0], [0, 0], [1, 2], F_PLAIN, "Verification strategy decision for the whole program."),
    labels: ["label-process"],
    subtasks: ["Directed vs constrained-random decision per module class", "Coverage target (if any)", "On-hardware pass criteria per interface"] },

  // --- Spec & architecture ---
  { id: "c-prec", col: "col-spec", title: "Precision / error budget allocation",
    description: "Done when every datapath stage has an allocated error budget with measurable limits. Closing an open error budget converts the spec factor from concept back toward frozen -- the cheapest schedule improvement available.",
    effort: customEffort([0, 0], [0, 0], [2, 4], F_PLAIN, "Error budget allocation across the DSP datapath."),
    labels: ["label-spec"], parentId: "e-dsp", milestoneId: "ms-spec" },
  { id: "c-clk", col: "col-spec", title: "Clock and reset architecture (domain map)",
    description: "Done when the domain map, reset strategy and crossing inventory are frozen. Every CDC and interface estimate depends on this.",
    effort: customEffort([0, 0], [0, 0], [1, 2], F_PLAIN, "Domain map, reset plan, crossing inventory."),
    labels: ["label-spec"], parentId: "e-cdc", milestoneId: "ms-spec" },
  { id: "c-map", col: "col-spec", title: "Register map definition (memory map, fields, access rules)",
    description: "Done when addresses, fields, access rules and side effects are frozen and reviewed. The CSR block and its conformance TB build from this.",
    effort: customEffort([0, 0], [0, 0], [1, 2], F_PLAIN, "Memory map and access-rule specification."),
    labels: ["label-spec"], parentId: "e-ctrl", milestoneId: "ms-spec" },

  // --- Block roll-ups (live on the stakeholder board, in plain language; the
  // engineering children stay on the pipeline board and hang off them via parentId) ---
  { id: "e-ctrl", col: "pmb-plan", title: "Control software & settings registers",
    description: "Configuration, control and sequencing of the device. Covers the settings register list (CSR), the control logic (FSM), its simulation conformance test, and the on-hardware register test. Effort here is block integration and review only -- the design work is estimated on the child cards.",
    effort: customEffort([1, 2], [0.5, 1], [0, 0], F_DESIGN, "Block integration and review for control software."),
    labels: ["label-design"] },
  { id: "e-cdc", col: "pmb-plan", title: "Timing, clocks & internal connections",
    description: "How the device's internal clocks are distributed and how signals travel safely between them. Covers the timing plan, the crossing designs (CDC), their simulation test and the on-chip debug setup.",
    effort: customEffort([0.5, 1], [0.5, 1], [0, 0], F_DESIGN, "Block integration and review for clocking and crossings."),
    labels: ["label-design"] },
  { id: "e-dsp", col: "pmb-plan", title: "Measurement & signal processing",
    description: "The accuracy chain of the product. Covers the agreed error budget, the bit-exact reference model (golden model), the filter pipeline, and the converter measurements that prove accuracy on real hardware.",
    effort: customEffort([1, 2], [1, 2], [0, 0], F_DESIGN, "Block integration and review for the DSP datapath."),
    labels: ["label-design"] },
  { id: "e-hs", col: "pmb-plan", title: "High-speed data link",
    description: "The fast data connection to the outside world. Covers the interface design (vendor IP wrapper), its simulation and hardware verification, and the signal-quality scan.",
    effort: customEffort([1, 2], [0.5, 1], [0, 0], F_DESIGN, "Block integration and review for the high-speed interface."),
    labels: ["label-design"] },
  { id: "e-sys", col: "pmb-plan", title: "System assembly, hardware test & release",
    description: "Putting everything together and proving it works. Covers top-level assembly, timing sign-off, first power-on on a real board, safe field updates, environmental testing and the release itself.",
    effort: customEffort([1, 2], [1, 2], [0, 0], F_DESIGN, "Block integration and review for system integration."),
    labels: ["label-design"] },

  // --- Design: module cards (catalog categories) ---
  { id: "d-csr", col: "col-design", title: "CSR block: hand-written register bank + decode",
    description: "Done when the bank compiles, the directed TB exercises every field and access rule, and side effects match the register map spec.",
    effort: catEffort("register-interface", "hand-written-csr", F_DESIGN, "Register bank with decode logic, per the frozen map."),
    labels: ["label-design"], parentId: "e-ctrl", blockedBy: ["c-map"] },
  { id: "d-fsm", col: "col-design", title: "Main control FSM (sequencing and handshakes)",
    description: "Done when the FSM compiles and the directed TB covers every state and handshake edge.",
    effort: catEffort("control-fsm", "standard-fsm", F_DESIGN, "Standard sequencing controller."),
    labels: ["label-design"], parentId: "e-ctrl", blockedBy: ["c-clk"] },
  { id: "d-cdc", col: "col-design", title: "CDC crossings: async FIFO + handshakes",
    description: "Done when every crossing in the inventory is implemented with its constraints and the directed TB hammers the edges.",
    effort: catEffort("cdc", "async-fifo", F_DESIGN, "Async FIFO and handshake crossings per the domain map."),
    labels: ["label-design"], parentId: "e-cdc", blockedBy: ["c-clk"] },
  { id: "d-golden", col: "col-design", title: "Golden reference model (bit-accurate)",
    description: "Done when the model is bit-true against the fixed-point spec and dumps vectors the RTL TB compares against. The most-overlooked estimate in the model.",
    effort: catEffort("reference-models", "golden-model", F_DESIGN, "Python/MATLAB bit-accurate reference for the datapath."),
    labels: ["label-design"], parentId: "e-dsp" },
  { id: "d-dsp", col: "col-design", title: "Fixed-point filter pipeline (FIR/IIR)",
    description: "Done when the pipeline matches the golden model bit-for-bit on the vector dump and meets its allocated error budget.",
    effort: catEffort("dsp-datapath", "fir-iir", F_DESIGN, "Filter pipeline with standard coefficients."),
    labels: ["label-design"], parentId: "e-dsp", blockedBy: ["c-prec", "d-golden"] },
  { id: "d-ip", col: "col-design", title: "Vendor IP wrapper (high-speed interface)",
    description: "Done when the wrapper is integrated, the stub-parity TB passes, and a real-IP capture confirms fidelity.",
    effort: catEffort("high-speed-interface", "vendor-ip-wrapper", F_DESIGN, "Vendor IP wrapper with fidelity verification."),
    labels: ["label-design"], parentId: "e-hs", blockedBy: ["c-clk"] },
  { id: "d-top", col: "col-design", title: "Top-level structural RTL / block-design wiring",
    description: "Done when the top compiles clean with every child integrated and the address map resolves.",
    effort: catEffort("top-level-constraints", "structural-rtl", F_DESIGN, "Structural top level."),
    labels: ["label-design"], parentId: "e-sys", blockedBy: ["d-csr", "d-fsm", "d-cdc", "d-dsp", "d-ip"] },
  { id: "d-pin", col: "col-design", title: "Pinout, IO standards and primary clock constraints",
    description: "Done when the constraint file matches the board schematic and the primary clocks are declared.",
    effort: catEffort("top-level-constraints", "pinout-io", F_DESIGN, "Pinout and primary constraints."),
    labels: ["label-design"], parentId: "e-sys" },
  { id: "d-timing", col: "col-design", title: "Timing closure (beyond initial pass)",
    description: "Done when WNS >= 0 and WHS >= 0 after route on the release tree, in every configuration the project presents as usable.",
    effort: catEffort("timing-closure", "distinct-timing-task", F_DESIGN, "Timing closure as a distinct task, not a hope inside integration."),
    labels: ["label-design"], parentId: "e-sys", blockedBy: ["d-top"], milestoneId: "ms-timing", priority: "high" },

  // --- Verification (sim) ---
  { id: "v-reg", col: "col-sim", title: "Register map conformance TB (sim)",
    description: "Done when an automated TB walks every register against the frozen map: reset values, access rules, side effects.",
    effort: customEffort([0.5, 1], [1, 2], [0, 0], F_DESIGN, "Conformance testbench generated from the register map."),
    labels: ["label-verification"], parentId: "e-ctrl", blockedBy: ["d-csr", "c-map"] },
  { id: "v-cdc", col: "col-sim", title: "CDC directed TB (handshake and FIFO edges)",
    description: "Done when the directed TB covers full/empty edges, reset-during-crossing and back-pressure cases.",
    effort: customEffort([0.5, 1], [1, 2], [0, 0], F_DESIGN, "Directed testbench for the crossing inventory."),
    labels: ["label-verification"], parentId: "e-cdc", blockedBy: ["d-cdc"] },
  { id: "v-sys", col: "col-sim", title: "Full-system directed + coverage regression",
    description: "Done when the full-system regression passes at the agreed verification bar and its report is attached to this card.",
    effort: customEffort([1, 2], [2, 4], [0, 0], F_DESIGN, "System-level regression at the verification bar set in the scoping stage."),
    labels: ["label-verification"], parentId: "e-sys", blockedBy: ["d-dsp", "d-ip", "d-top"] },

  // --- Bring-up (bench) ---
  { id: "b-board", col: "col-bringup", title: "Board bring-up (soft-processor system with peripherals)",
    description: "Done when the board enumerates, the system boots, and the first interface responds. Needs a bitstream with closed timing; blocked until then.",
    effort: catEffort("board-bringup", "soft-processor-system", F_LAB, "First hardware bring-up of the element."),
    labels: ["label-lab"], parentId: "e-sys", blockedBy: ["d-top", "d-timing"], milestoneId: "ms-firstbit", priority: "high" },

  // --- HW verification ---
  { id: "h-regs", col: "col-hw", title: "Scripted register tests (JTAG-to-AXI)",
    description: "Done when the scripted suite reads/writes every register on hardware and the pass/fail log is attached.",
    effort: catEffort("hw-testbench", "scripted-register-tests", F_LAB, "Scripted register tests on target."),
    labels: ["label-lab"], parentId: "e-ctrl", blockedBy: ["b-board"] },
  { id: "h-adc", col: "col-hw", title: "ADC/DAC capture with SNR/ENOB analysis",
    description: "Done when measured SNR/ENOB meets the error budget's allocated limits; plots attached to this card.",
    effort: catEffort("interface-characterization", "adc-dac-capture", F_LAB, "Converter characterization against the error budget."),
    labels: ["label-lab"], parentId: "e-dsp", blockedBy: ["b-board"], milestoneId: "ms-hwsign" },
  { id: "h-ila", col: "col-hw", title: "Cross-domain ILA / multi-trigger capture",
    description: "Done when the capture setup is saved and reusable for the field, covering the crossings that matter.",
    effort: catEffort("onchip-debug", "cross-domain-capture", F_LAB, "On-chip debug instrumentation across domains."),
    labels: ["label-lab"], parentId: "e-cdc", blockedBy: ["b-board"] },
  { id: "h-eye", col: "col-hw", title: "SERDES eye scan / IBERT",
    description: "Done when the eye is open inside the spec mask at the system boundary and the scan report is attached.",
    effort: catEffort("interface-characterization", "serdes-eye-scan", F_LAB, "Boundary eye scan for the high-speed link."),
    labels: ["label-lab"], parentId: "e-hs", blockedBy: ["b-board"] },
  { id: "h-flash", col: "col-hw", title: "Field update image with fallback validation",
    description: "Done when a golden/update image pair updates the field and survives a power-cut mid-update with fallback.",
    effort: catEffort("config-field-update", "golden-update-image", F_LAB, "Field update path with fallback."),
    labels: ["label-lab"], parentId: "e-sys", blockedBy: ["b-board"] },
  { id: "h-env", col: "col-hw", title: "Environmental / temperature testing",
    description: "Done when the qualification sweep passes at the specified temperature corners; report attached.",
    effort: catEffort("qualification-compliance", "environmental-testing", F_LAB, "Qualification sweep on the qualified temperature range."),
    labels: ["label-lab"], parentId: "e-sys", blockedBy: ["h-regs"], milestoneId: "ms-hwsign" },

  // --- Release ---
  { id: "p-rel", col: "col-release", title: "Release: tag the tree, WNS/WHS table in README, workspace backup",
    description: "Done when the release tag exists, every offered configuration's measured timing is in the committed README, and a workspace JSON backup is taken.",
    effort: customEffort([0, 0], [0, 0], [1, 2], F_PLAIN, "Release mechanics for the element."),
    labels: ["label-process"], blockedBy: ["h-adc", "h-flash", "h-env"], milestoneId: "ms-release" },
];

const milestones = [
  { id: "ms-spec", name: "Spec freeze", date: dateIn(21), description: "Error budget, domain map and register map frozen with measurable limits; spec factor back toward 1.0." },
  { id: "ms-timing", name: "Timing closed", date: dateIn(56), description: "WNS >= 0 and WHS >= 0 after route, on the release tree, every offered configuration." },
  { id: "ms-firstbit", name: "First bit on the board", date: dateIn(70), description: "Board enumerates, system boots, first interface responds." },
  { id: "ms-hwsign", name: "HW verification sign-off", date: dateIn(98), description: "Characterization, field update and qualification all pass against the spec limits." },
  { id: "ms-release", name: "Release", date: dateIn(112), description: "Tagged tree, timing table in README, workspace backup taken." },
];

const positions = new Map<string, number>();
const cards: Card[] = C.map(spec => {
  const position = positions.get(spec.col) ?? 0;
  positions.set(spec.col, position + 1);
  return {
    id: spec.id, columnId: spec.col, position, title: spec.title, description: spec.description,
    priority: spec.priority ?? "none", dueDate: null, estimate: null,
    labels: spec.labels, assignees: [], effort: spec.effort,
    milestoneId: spec.milestoneId, blockedBy: spec.blockedBy, parentId: spec.parentId,
    subtasks: (spec.subtasks ?? []).map((t, i) => ({ id: `${spec.id}-st${i}`, title: t, done: false, position: i })),
    comments: [], attachments: [], links: [],
    createdAt: iso, updatedAt: iso, completedAt: null, archived: false,
  };
});

const workspace: Workspace = {
  schemaVersion: 2, revision: 0, id: "fw-design-pipeline-template", name: "FW design pipeline (template)",
  members: [{ id: MEMBER, name: "Engineer", color: "#5169bc" }],
  settings: { actorId: MEMBER },
  projects: [{
    id: PROJECT, name: "FW design project (template)", color: "#4a7ebb", status: "active",
    description: "Starter workspace for an FPGA/FW element program: requirements through hardware verification. Two boards, one program: 'FW design pipeline' is the engineering board (stage ladder, epics as children of the roll-ups); 'Program overview (stakeholders)' is the plain-language view whose cards ARE the five block roll-ups -- never duplicate a roll-up on the engineering board, project totals count every board and would double the estimate. Rename, resize estimates to your scope, and assign sprints once scoping is confirmed (Sprints view flags overloads). Restore replaces the whole workspace: download a backup first, or use a fresh browser profile.",
    labels,
    planning: {
      ...defaultPlanning(), program: "standard", maturity: "clear",
      bringup: [0, 0], // the Board bring-up card carries it; zeroed here to avoid double counting
      assumptions: "Top-level band: new element, standard interfaces (35-70 IED) x spec maturity 'mostly clear' (1.25-1.5). Project bring-up overhead zeroed because the Board bring-up card estimates it -- do not re-add. Factors follow the presets: spec x1.25 (mostly clear), clock x1.15 (2-3 related domains), directed verification TB x1, shared lab x1.25. Sprints intentionally unassigned until the scoping card is answered.",
    },
    milestones,
  }],
  boards: [
    { id: BOARD, projectId: PROJECT, name: "FW design pipeline", swimlane: "label" },
    { id: PM_BOARD, projectId: PROJECT, name: "Program overview (stakeholders)", swimlane: "none" },
  ],
  columns: [...columns, ...pmColumns].map(([id, name, wipLimit, done, agingDays], position) =>
    ({ id, boardId: position < columns.length ? BOARD : PM_BOARD, name, position: position < columns.length ? position : position - columns.length, wipLimit, done, agingDays }) satisfies Column),
  cards, activities: [],
  boardTemplates: [
    {
      id: "bt-fw-pipeline", name: "FW design pipeline",
      columns: columns.map(([id, name, wipLimit, done, agingDays]) => {
        const col = { id, name, wipLimit, done, agingDays };
        return { name: col.name, wipLimit: col.wipLimit, done: col.done, agingDays: col.agingDays };
      }),
    },
    {
      id: "bt-pm-overview", name: "Program overview (stakeholders)",
      columns: pmColumns.map(([id, name, wipLimit, done, agingDays]) => {
        const col = { id, name, wipLimit, done, agingDays };
        return { name: col.name, wipLimit: col.wipLimit, done: col.done, agingDays: col.agingDays };
      }),
    },
  ],
  cardTemplates: [
    { id: "ct-scope", name: "Scoping questionnaire (six questions)", priority: "high", labelNames: ["process"],
      description: "Run before any number is quoted. Record every answer in the project planning assumptions.",
      subtasks: ["Clock-domain picture: 1 domain or 3+ async?", "Bit-accurate reference exists, or must be built?", "Verification bar: directed sanity vs constrained-random + coverage?", "Device: new, familiar, or EOL migration?", "Who owns the spec, and is it frozen?", "Hardware available for bring-up, and is the lab shared?"].map((title, position) => ({ title, position })) },
    { id: "ct-csr", name: "CSR block (design + directed TB)", labelNames: ["design"],
      description: "Hand-written register bank from a frozen register map. Estimate via Register interface / Hand-written CSR.",
      subtasks: ["Decode logic per frozen map", "Access rules and side effects implemented", "Directed TB exercises every field", "Conformance TB wired in sim"].map((title, position) => ({ title, position })) },
    { id: "ct-golden", name: "Golden reference model", labelNames: ["design"],
      description: "Bit-accurate Python/MATLAB reference for a fixed-point datapath. Estimate via Reference models / Golden model.",
      subtasks: ["Language and tooling chosen", "Bit-true against the fixed-point spec", "Vector dump for TB comparison"].map((title, position) => ({ title, position })) },
    { id: "ct-bringup", name: "Board bring-up checklist", priority: "high", labelNames: ["lab"],
      description: "First hardware bring-up. Estimate via Board bring-up category; zero the project-level bring-up overhead when this card exists.",
      subtasks: ["Power rails and clocks verified", "JTAG enumerates", "Boot log clean", "First interface responds", "Findings and bitstream version recorded on the card"].map((title, position) => ({ title, position })) },
    { id: "ct-regs", name: "Scripted register tests", labelNames: ["lab"],
      description: "On-hardware register suite. Estimate via Hardware testbench verification / Scripted register tests.",
      subtasks: ["JTAG-to-AXI (or equivalent) script", "Every register read/written on target", "Error paths exercised", "Pass/fail log attached to the card"].map((title, position) => ({ title, position })) },
    { id: "ct-char", name: "ADC/DAC characterization", labelNames: ["lab"],
      description: "Converter characterization against the error budget. Estimate via Interface characterization / ADC-DAC capture.",
      subtasks: ["Capture setup documented", "SNR/ENOB analysis run", "Plots attached and compared against budget"].map((title, position) => ({ title, position })) },
    { id: "ct-flash", name: "Field update image with fallback", labelNames: ["lab"],
      description: "Golden/update image pair with fallback. Estimate via Configuration and field update / Golden-update image.",
      subtasks: ["Golden and update images built", "Update path validated on hardware", "Power-cut mid-update survives with fallback"].map((title, position) => ({ title, position })) },
    { id: "ct-timing", name: "Timing closure task", priority: "high", labelNames: ["design"],
      description: "Timing closure as a distinct task. Estimate via Timing closure beyond first pass; never ship a failing configuration.",
      subtasks: ["Route on the release tree", "WNS/WHS report captured", "Critical paths fixed and re-verified", "Every offered configuration closes or is declared unsupported"].map((title, position) => ({ title, position })) },
  ],
};

const validated = validateWorkspace(workspace);
const quote = estimateProject(validated, PROJECT);
// estimateProject() computes quotability internally but does not return it; weeks is
// non-null exactly when the quote is quotable, and blockers names every withholding card.
if (quote.blockers.length || quote.weeks === null) {
  console.error("Template is not quotable:", JSON.stringify({ blockers: quote.blockers, unestimated: quote.unestimated, gaps: quote.architectureGaps, band: quote.band, cardCount: quote.cardCount }));
  process.exit(1);
}
await Bun.write("templates/fw-design-pipeline.json", JSON.stringify(validated, null, 2) + "\n");
console.log(`cards: ${quote.cardCount}, module IED: ${quote.modules.map(n => n.toFixed(1)).join("..")}, total IED: ${quote.total.map(n => n.toFixed(1)).join("..")}, weeks @ derived capacity: ${quote.weeks!.map(n => Math.round(n)).join("..")}`);