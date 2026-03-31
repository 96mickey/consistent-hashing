/**
 * Joi schemas for KV routes.
 */

const Joi = require('joi');

const kvCreateBody = Joi.object({
  key: Joi.string().trim().required().max(4096).messages({
    'string.empty': 'key cannot be empty',
    'any.required': 'key is required',
  }),
  value: Joi.string().allow('').required().max(1_000_000).messages({
    'any.required': 'value is required',
  }),
});

/** URL param :key (decoded in middleware if needed). */
const kvKeyParam = Joi.object({
  key: Joi.string().required().min(1).max(4096),
});

module.exports = {
  kvCreateBody,
  kvKeyParam,
};
