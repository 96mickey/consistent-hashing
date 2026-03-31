/**
 * Wraps async route/controller handlers and forwards errors to Express error middleware.
 * Do not send responses here — use errors/errorHandler.js.
 */

/**
 * @param {(...args: any[]) => Promise<any>} fn
 * @returns {import('express').RequestHandler}
 */
function asyncHandler(fn) {
  return (req, res, next) => {
    Promise.resolve(fn(req, res, next)).catch(next);
  };
}

module.exports = { asyncHandler };
