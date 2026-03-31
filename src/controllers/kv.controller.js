/**
 * KV controller — uses shared app context (no injected factories).
 */

const { kvService } = require('../appContext');

async function create(req, res) {
  const { key, value } = req.body;
  const result = await kvService.put(key, value);
  res.status(201).json(result);
}

async function getByKey(req, res) {
  const payload = await kvService.getByKey(req.params.key);
  res.json(payload);
}

async function deleteByKey(req, res) {
  const result = await kvService.deleteByKey(req.params.key);
  res.json(result);
}

async function list(req, res) {
  const data = await kvService.listAll();
  res.json(data);
}

module.exports = {
  create,
  getByKey,
  deleteByKey,
  list,
};
