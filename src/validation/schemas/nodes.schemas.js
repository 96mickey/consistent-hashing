/**
 * Joi schemas for node routes.
 */

const Joi = require('joi');

const nodeAddBody = Joi.object({
  nodeId: Joi.string()
    .trim()
    .required()
    .min(1)
    .max(128)
    .pattern(/^[a-zA-Z][a-zA-Z0-9_]*$/)
    .messages({
      'string.pattern.base':
        'nodeId must start with a letter and contain only letters, numbers, and underscores',
    }),
});

const nodeIdParam = Joi.object({
  nodeId: Joi.string().required().min(1).max(128),
});

module.exports = {
  nodeAddBody,
  nodeIdParam,
};
