/**
 * Minimal dense linear algebra for the in-browser structural solver.
 * Plain arrays; no dependencies.
 */

export function zeros(rows, cols) {
  return Array.from({ length: rows }, () => new Array(cols).fill(0));
}
export function zerosVec(n) {
  return new Array(n).fill(0);
}

/** C = A (m×k) · B (k×n) */
export function matMul(A, B) {
  const m = A.length, k = B.length, n = B[0].length;
  const C = zeros(m, n);
  for (let i = 0; i < m; i++) {
    for (let p = 0; p < k; p++) {
      const a = A[i][p];
      if (a === 0) continue;
      const Bp = B[p];
      const Ci = C[i];
      for (let j = 0; j < n; j++) Ci[j] += a * Bp[j];
    }
  }
  return C;
}

/** y = A (m×n) · x (n) */
export function matVec(A, x) {
  const m = A.length, n = x.length;
  const y = new Array(m).fill(0);
  for (let i = 0; i < m; i++) {
    let s = 0;
    const Ai = A[i];
    for (let j = 0; j < n; j++) s += Ai[j] * x[j];
    y[i] = s;
  }
  return y;
}

export function transpose(A) {
  const m = A.length, n = A[0].length;
  const T = zeros(n, m);
  for (let i = 0; i < m; i++) for (let j = 0; j < n; j++) T[j][i] = A[i][j];
  return T;
}

/**
 * Solve A·x = b for a symmetric (or general) dense system using Gaussian
 * elimination with partial pivoting. Returns x, or throws if singular.
 */
export function solveLinearSystem(Ain, bin) {
  const n = bin.length;
  // augmented copy
  const A = Ain.map((row) => row.slice());
  const b = bin.slice();

  for (let col = 0; col < n; col++) {
    // partial pivot
    let pivot = col;
    let maxv = Math.abs(A[col][col]);
    for (let r = col + 1; r < n; r++) {
      const v = Math.abs(A[r][col]);
      if (v > maxv) { maxv = v; pivot = r; }
    }
    if (maxv < 1e-12) {
      throw new Error("Singular system — model may be unstable or under-restrained (mechanism). Check supports.");
    }
    if (pivot !== col) {
      [A[col], A[pivot]] = [A[pivot], A[col]];
      [b[col], b[pivot]] = [b[pivot], b[col]];
    }
    // eliminate
    const Acol = A[col];
    const piv = Acol[col];
    for (let r = col + 1; r < n; r++) {
      const factor = A[r][col] / piv;
      if (factor === 0) continue;
      const Ar = A[r];
      for (let c = col; c < n; c++) Ar[c] -= factor * Acol[c];
      b[r] -= factor * b[col];
    }
  }
  // back-substitution
  const x = new Array(n).fill(0);
  for (let r = n - 1; r >= 0; r--) {
    let s = b[r];
    const Ar = A[r];
    for (let c = r + 1; c < n; c++) s -= Ar[c] * x[c];
    x[r] = s / Ar[r];
  }
  return x;
}
