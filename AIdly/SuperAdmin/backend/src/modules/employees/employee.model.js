const mongoose = require('mongoose');
const { z } = require('zod');

const emailSchema = z.email();

function removePasswordHash(_document, result) {
  delete result.passwordHash;
  return result;
}

const employeeSchema = new mongoose.Schema({
  name: { type: String, required: true, trim: true },
  email: {
    type: String,
    required: true,
    trim: true,
    lowercase: true,
    unique: true,
    validate: {
      validator: value => emailSchema.safeParse(value).success,
      message: 'Email must be valid',
    },
  },
  passwordHash: {
    type: String,
    required: true,
    select: false,
    validate: {
      validator: value => /^\$2[ab]\$(0[4-9]|[12][0-9]|3[01])\$[./A-Za-z0-9]{53}$/.test(value),
      message: 'Password hash must be a bcrypt hash',
    },
  },
  roleId: { type: mongoose.Schema.Types.ObjectId, ref: 'Role', required: true },
  status: { type: String, enum: ['ACTIVE', 'SUSPENDED'], default: 'ACTIVE', required: true },
  lastLoginAt: Date,
  createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'Employee' },
  authVersion: { type: Number, default: 0 },
}, {
  collection: 'employees',
  timestamps: true,
  toJSON: { transform: removePasswordHash },
  toObject: { transform: removePasswordHash },
});

module.exports = mongoose.model('Employee', employeeSchema);
