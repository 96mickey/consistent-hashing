/**
 * Ring controller — uses shared app context.
 */

const { nodeSelector } = require('../appContext');

async function getRingState(req, res) {
  res.json(nodeSelector.getRingState());
}

module.exports = {
  getRingState,
};
