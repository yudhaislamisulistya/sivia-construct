/**
 * Normalised error for every PostgREST / network failure.
 */
export class PostgrestError extends Error {
  /**
   * @param {string} message
   * @param {object} [opts]
   * @param {number} [opts.status]
   * @param {string} [opts.code]
   * @param {string} [opts.details]
   * @param {string} [opts.hint]
   * @param {string} [opts.kind]  network | timeout | http | parse | aborted
   */
  constructor(message, opts = {}) {
    super(message);
    this.name = "PostgrestError";
    this.status = opts.status ?? 0;
    this.code = opts.code;
    this.details = opts.details;
    this.hint = opts.hint;
    this.kind = opts.kind ?? "http";
  }

  get isNetwork() {
    return this.kind === "network" || this.kind === "timeout";
  }
  get isAuth() {
    return this.status === 401;
  }
  get isForbidden() {
    return this.status === 403;
  }
  /** RLS / permission related (401 or 403). */
  get isPermission() {
    return this.status === 401 || this.status === 403;
  }
  get isConflict() {
    return this.status === 409;
  }
  get isValidation() {
    return this.status === 422 || this.status === 400;
  }
  get isNotFound() {
    return this.status === 404 || this.status === 406;
  }

  /** A short, human-friendly summary suitable for toasts. */
  get friendlyMessage() {
    if (this.kind === "timeout") return "The request timed out. The API may be unreachable.";
    if (this.kind === "network") return "Cannot reach the Sivia Construct API. Check the connection.";
    if (this.status === 401) return "Authentication required to access this data.";
    if (this.status === 403) return "You do not have permission to access this data.";
    if (this.status === 409) return this.details || this.message || "Data conflict (duplicate or revision conflict).";
    if (this.isValidation) return this.details || this.message || "The submitted data is invalid.";
    return this.message || "An unexpected error occurred.";
  }
}
