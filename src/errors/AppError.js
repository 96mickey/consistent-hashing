/**
 * Application error with HTTP status and optional machine-readable code.
 */

class AppError extends Error {
  /**
   * @param {string} message
   * @param {{ code?: string, statusCode?: number, details?: unknown }} [options]
   */
  constructor(message, options = {}) {
    super(message);
    this.name = 'AppError';
    this.code = options.code;
    this.statusCode = options.statusCode ?? 500;
    this.details = options.details;
    Error.captureStackTrace?.(this, this.constructor);
  }
}

module.exports = { AppError };
