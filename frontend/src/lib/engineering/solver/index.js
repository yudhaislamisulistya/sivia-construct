/**
 * Engineering solver abstraction.
 *
 * The application has NO backend numerical solver. This module defines a stable
 * interface so a real calculation service can be plugged in later, while making
 * the current "no solver" state explicit and honest in the UI.
 *
 * EngineeringSolver:
 *   validateModel(input) -> Promise<SolverValidationResult>
 *   runAnalysis(input)   -> Promise<SolverRunResult>
 *   cancelAnalysis(runId)-> Promise<void>
 *
 * SolverValidationResult: { ok: boolean, messages: Array<{severity, code, message}> }
 * SolverRunResult: { status, watermark?: "DEMO", results?: object, messages: [] }
 */
import { ENV } from "../../../app/environment.js";

export const SOLVER_KIND = {
  UNAVAILABLE: "unavailable",
  DEMO: "demo",
  REMOTE: "remote",
};

/** Default: no solver configured. Input is saved; numerical analysis is not run. */
export class UnavailableSolverAdapter {
  kind = SOLVER_KIND.UNAVAILABLE;
  available = false;

  async validateModel() {
    return {
      ok: false,
      messages: [
        {
          severity: "info",
          code: "SOLVER_UNAVAILABLE",
          message:
            "Solver belum dikonfigurasi. Model dan input dapat disimpan, tetapi analisis numerik membutuhkan calculation service.",
        },
      ],
    };
  }

  async runAnalysis() {
    return {
      status: "unavailable",
      messages: [
        {
          severity: "warning",
          code: "SOLVER_UNAVAILABLE",
          message: "Solver belum dikonfigurasi. Tidak ada hasil numerik yang dihasilkan.",
        },
      ],
    };
  }

  async cancelAnalysis() {}
}

/**
 * Demonstration solver. Produces DETERMINISTIC, clearly-watermarked DEMO output
 * for UI flow demonstration only. It never writes to the database and is never
 * presented as verified engineering output.
 */
export class DemoSolverAdapter {
  kind = SOLVER_KIND.DEMO;
  available = true;

  async validateModel(input) {
    const nodeCount = input?.nodes?.length ?? 0;
    const elementCount = input?.elements?.length ?? 0;
    const messages = [
      {
        severity: "info",
        code: "DEMO_MODE",
        message: "DEMO mode — hasil tidak untuk penggunaan profesional.",
      },
    ];
    if (nodeCount < 2)
      messages.push({ severity: "error", code: "DEMO_NODES", message: "Minimal dua node diperlukan." });
    if (elementCount < 1)
      messages.push({ severity: "error", code: "DEMO_ELEMENTS", message: "Minimal satu elemen diperlukan." });
    return { ok: messages.every((m) => m.severity !== "error"), messages };
  }

  async runAnalysis(input) {
    // Deterministic fixture derived from input size — NOT a real analysis.
    const n = (input?.elements?.length ?? 1) || 1;
    return {
      status: "completed",
      watermark: "DEMO",
      messages: [
        { severity: "warning", code: "DEMO_RESULT", message: "DEMO RESULT — Tidak untuk penggunaan profesional." },
      ],
      results: {
        maxDisplacement: Number((1.25 * n).toFixed(3)),
        maxAxial: Number((42.5 * n).toFixed(2)),
        note: "Deterministic demonstration values.",
      },
    };
  }

  async cancelAnalysis() {}
}

/** Placeholder for a future remote calculation service. */
export class RemoteSolverAdapter {
  kind = SOLVER_KIND.REMOTE;
  constructor(config = {}) {
    this.config = config;
    this.available = Boolean(config.url);
  }
  async validateModel() {
    throw new Error("Remote solver is not yet configured.");
  }
  async runAnalysis() {
    throw new Error("Remote solver is not yet configured.");
  }
  async cancelAnalysis() {}
}

let _solver = null;
/** Resolve the active solver based on environment. Defaults to Unavailable. */
export function getSolver() {
  if (_solver) return _solver;
  if (ENV.enableDemoSolver) _solver = new DemoSolverAdapter();
  else _solver = new UnavailableSolverAdapter();
  return _solver;
}

export function isSolverAvailable() {
  return getSolver().available === true;
}
