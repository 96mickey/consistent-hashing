/**
 * Central Express error handler — Joi, AppError, service err.code, generic 500.
 */

const Joi = require('joi');
const { AppError } = require('./AppError');

/** Service-layer error codes → HTTP status (when not using AppError). */
const CODE_TO_STATUS = {
  NOT_FOUND: 404,
  NO_NODES: 503,
  NODE_EXISTS: 409,
  NODE_NOT_FOUND: 404,
  LAST_NODE: 400,
  REMAP_PARTIAL_FAILURE: 500,
};

function formatJoiDetails(details) {
  return details.map((d) => ({
    path: d.path.join('.'),
    message: d.message,
  }));
}

/**
 * Express 4-arg error-handling middleware.
 */
function errorHandler(err, req, res, next) {
  if (res.headersSent) return next(err);

  if (err instanceof Joi.ValidationError) {
    return res.status(400).json({
      error: 'Validation failed',
      details: formatJoiDetails(err.details),
    });
  }

  if (err instanceof AppError) {
    return res.status(err.statusCode).json({
      error: err.message,
      ...(err.code != null ? { code: err.code } : {}),
      ...(err.details != null ? { details: err.details } : {}),
    });
  }

  if (err.code && CODE_TO_STATUS[err.code] != null) {
    return res.status(CODE_TO_STATUS[err.code]).json({
      error: err.message,
      ...(err.details != null ? { details: err.details } : {}),
    });
  }

  console.error(err);
  return res.status(500).json({ error: 'Internal server error' });
}

module.exports = { errorHandler, CODE_TO_STATUS };
