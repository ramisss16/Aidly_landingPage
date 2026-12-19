const mongoose = require("mongoose");
const {
  PROVIDER_TYPES,
  VERIFICATION_STATUS,
} = require("./verification.constants");

const verificationDocumentSchema = new mongoose.Schema(
  {
    type: { type: String, trim: true },
    url: { type: String, required: true, trim: true },
    publicId: { type: String, trim: true },
    originalName: { type: String, trim: true },
  },
  { _id: false }
);

const verificationSchema = new mongoose.Schema(
  {
    // String ID from the profile collection selected by providerType.
    applicantId: { type: String, required: true, trim: true, index: true },
    providerType: {
      type: String,
      required: true,
      lowercase: true,
      enum: PROVIDER_TYPES,
      index: true,
    },
    applicantName: { type: String, required: true, trim: true, index: true },
    email: { type: String, lowercase: true, trim: true, default: "", index: true },
    phone: { type: String, trim: true, default: "" },
    organization: { type: String, trim: true, default: "" },
    specialty: { type: String, trim: true, default: "" },
    registrationNumber: { type: String, trim: true, default: "" },
    documents: { type: [verificationDocumentSchema], default: [] },
    status: {
      type: String,
      enum: Object.values(VERIFICATION_STATUS),
      default: VERIFICATION_STATUS.PENDING,
      index: true,
    },
    submittedAt: { type: Date, default: Date.now, index: true },
    reviewedAt: { type: Date, default: null },
    reviewedBy: { type: mongoose.Schema.Types.ObjectId, ref: "Admin", default: null },
    rejectionReason: { type: String, trim: true, default: "" },
    reviewNote: { type: String, trim: true, default: "" },
  },
  { timestamps: true }
);

verificationSchema.index({ providerType: 1, applicantId: 1 }, { unique: true });
verificationSchema.index({ status: 1, providerType: 1, submittedAt: -1 });
verificationSchema.index({
  applicantName: "text",
  email: "text",
  organization: "text",
  specialty: "text",
  registrationNumber: "text",
});

module.exports =
  mongoose.models.Verification ||
  mongoose.model("Verification", verificationSchema);
