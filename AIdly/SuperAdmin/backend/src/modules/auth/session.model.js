const mongoose = require('mongoose');

// The document _id identifies the entire rotation family.
const sessionSchema = new mongoose.Schema({
  employeeId: { type: mongoose.Schema.Types.ObjectId, ref: 'Employee', required: true, index: true },
  authVersion: { type: Number, default: 0 },
  // The current digest is first. Older digests remain searchable until expiry.
  tokenHashes: {
    type: [{ type: String, match: /^[a-f0-9]{64}$/ }],
    required: true,
    validate: hashes => hashes.length > 0,
    select: false,
  },
  expiresAt: { type: Date, required: true },
  revokedAt: { type: Date, default: null },
}, {
  collection: 'sessions',
  timestamps: true,
});

sessionSchema.index({ tokenHashes: 1 }, { unique: true });
sessionSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

module.exports = mongoose.model('Session', sessionSchema);
