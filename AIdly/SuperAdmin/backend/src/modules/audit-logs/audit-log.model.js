const { Schema, model } = require('mongoose');

const schema = new Schema({
  actorId: { type: Schema.Types.ObjectId, ref: 'Employee', default: null },
  actorRole: { type: String, maxlength: 64, default: null },
  action: { type: String, required: true, maxlength: 80 },
  module: { type: String, required: true, maxlength: 80 },
  targetType: { type: String, enum: ['employee', 'session', null], default: null },
  targetId: { type: Schema.Types.ObjectId, default: null },
  outcome: { type: String, required: true, enum: ['success', 'failure', 'denied'] },
  metadata: { type: Schema.Types.Mixed, required: true, validate: value => Buffer.byteLength(JSON.stringify(value)) <= 512 },
  requestId: { type: String, maxlength: 36, default: null },
  timestamp: { type: Date, required: true, default: Date.now },
}, { collection: 'audit_logs', versionKey: false, minimize: false, bufferCommands: false });

schema.index({ timestamp: -1, _id: -1 });
for (const field of ['module', 'action', 'outcome', 'actorId', 'targetId']) {
  schema.index({ [field]: 1, timestamp: -1, _id: -1 });
}

module.exports = model('AuditLog', schema);
