const mongoose = require('mongoose');

const permissionSchema = new mongoose.Schema({
  name: { type: String, required: true, trim: true },
  key: { type: String, required: true, trim: true, unique: true },
  module: { type: String, required: true, trim: true },
  description: { type: String, trim: true },
}, {
  collection: 'permissions',
  timestamps: true,
});

module.exports = mongoose.model('Permission', permissionSchema);
