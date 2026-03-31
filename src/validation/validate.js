/**
 * Validation middleware factories — run Joi and pass errors to the central error handler.
 */

const Joi = require('joi');
const { AppError } = require('../errors/AppError');

/**
 * @param {Joi.ObjectSchema} schema
 * @returns {import('express').RequestHandler}
 */
function validateBody(schema) {
  return (req, res, next) => {
    const { error, value } = schema.validate(req.body, {
      abortEarly: false,
      stripUnknown: true,
    });
    if (error) return next(error);
    req.body = value;
    next();
  };
}

/**
 * @param {Joi.ObjectSchema} schema
 * @returns {import('express').RequestHandler}
 */
function validateParams(schema) {
  return (req, res, next) => {
    const params = { ...req.params };
    if (params.key != null) {
      try {
        params.key = decodeURIComponent(params.key);
      } catch {
        return next(new AppError('Invalid key encoding', { statusCode: 400 }));
      }
    }
    const { error, value } = schema.validate(params, {
      abortEarly: false,
      stripUnknown: true,
    });
    if (error) return next(error);
    Object.assign(req.params, value);
    next();
  };
}

module.exports = {
  validateBody,
  validateParams,
};
