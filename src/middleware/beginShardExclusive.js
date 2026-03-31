/**
 * Acquire the shard exclusive lock before the handler runs, release when the response ends.
 * Use after validation on POST/DELETE /nodes so invalid bodies do not hold the lock.
 */

const { AppError } = require('../errors/AppError');
const {
  tryAcquireExclusive,
  releaseExclusive,
} = require('../infra/shardOperationLock');

function beginShardExclusive(req, res, next) {
  if (!tryAcquireExclusive()) {
    return next(
      new AppError('Another cluster operation is already in progress.', {
        statusCode: 503,
        code: 'SHARD_BUSY',
      })
    );
  }

  let released = false;
  const releaseOnce = () => {
    if (released) return;
    released = true;
    releaseExclusive();
  };

  res.on('finish', releaseOnce);
  res.on('close', releaseOnce);

  next();
}

module.exports = { beginShardExclusive };
