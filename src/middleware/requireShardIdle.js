/**
 * Reject requests with 503 while a shard/cluster operation (redistribution) is in progress.
 */

const { AppError } = require('../errors/AppError');
const { isShardOperationActive } = require('../infra/shardOperationLock');

function requireShardIdle(req, res, next) {
  if (isShardOperationActive()) {
    return next(
      new AppError('Cluster operation in progress. Please retry shortly.', {
        statusCode: 503,
        code: 'SHARD_BUSY',
      })
    );
  }
  next();
}

module.exports = { requireShardIdle };
