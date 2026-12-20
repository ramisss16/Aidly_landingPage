const AuditLog = require('./audit-log.model');
const { parseEvent } = require('./audit-log.validation');
const ApiError = require('../../utils/ApiError');

const projection = 'actorId actorRole action module targetType targetId outcome metadata requestId timestamp';
let windowStarted = 0;
let attempts = 0;
let pending = 0;

async function recordAudit(event, { session, logger } = {}) {
  try {
    const actorRole = /^[A-Z][A-Z0-9_]{0,63}$/.test(event.actorRole ?? '') ? event.actorRole : null;
    await new AuditLog(parseEvent({ ...event, actorRole })).save({ session });
  } catch (error) {
    logger?.warn('Audit write failed');
    // Keep MongoDB error labels intact so the transaction driver can retry.
    throw error;
  }
}

function observeAudit(event, logger) {
  const now = Date.now();
  if (now - windowStarted >= 60000) {
    windowStarted = now;
    attempts = 0;
  }
  if (pending >= 4 || (event.outcome !== 'success' && attempts >= 60)) return;
  if (event.outcome !== 'success') attempts++;
  pending++;
  void recordAudit(event, { logger }).catch(() => {}).finally(() => { pending--; });
}

function requestAudit(req, event) {
  observeAudit({
    actorId: req.auth?.employee.id,
    actorRole: req.auth?.role,
    requestId: req.id,
    ...event,
  }, req.log);
}

async function listAudit({ page, limit, from, to, ...filter }) {
  for (const key of Object.keys(filter)) {
    if (filter[key] === undefined) delete filter[key];
  }
  if (from || to) {
    filter.timestamp = {};
    if (from) filter.timestamp.$gte = new Date(from);
    if (to) filter.timestamp.$lte = new Date(to);
  }
  const [records, total] = await Promise.all([
    AuditLog.find(filter).select(projection).sort({ timestamp: -1, _id: -1 })
      .skip((page - 1) * limit).limit(limit).maxTimeMS(3000).lean(),
    AuditLog.countDocuments(filter).maxTimeMS(3000),
  ]);
  return { records, pagination: { page, limit, total, totalPages: Math.ceil(total / limit) } };
}

async function getAudit(id) {
  const record = await AuditLog.findById(id).select(projection).maxTimeMS(3000).lean();
  if (!record) throw new ApiError(404, 'Audit record not found');
  return record;
}

module.exports = { recordAudit, requestAudit, listAudit, getAudit };
