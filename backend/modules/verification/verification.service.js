const repository = require("./verification.repository");
const { PROVIDER_TYPES, VERIFICATION_STATUS } = require("./verification.constants");
const { buildVerificationApplication } = require("./verification.applicant");

const applicantModels = {
  doctor: require("../../models/Doctor"),
  "online-doctor": require("../../models/OnlineDoctor"),
  hospital: require("../../models/Hospital"),
  clinic: require("../../models/Clinic"),
  "medical-store": require("../../models/MedicalStore"),
  "private-ambulance": require("../../models/PrivateAmbulance"),
  "hospital-ambulance": require("../../models/HospitalAmbulance"),
  ambulance: require("../../models/Ambulance"),
  patient: require("../../models/Patient"),
  manager: require("../../models/Manager"),
  receptionist: require("../../models/Receptionist"),
};

class VerificationService {
  async createForApplicant(providerType, applicant) {
    try {
      return await repository.create(
        buildVerificationApplication(providerType, applicant)
      );
    } catch (error) {
      if (typeof applicant?.deleteOne === "function") {
        try {
          await applicant.deleteOne();
        } catch (cleanupError) {
          console.error("Could not roll back profile after verification submission failed:", {
            applicantId: String(applicant._id),
            providerType,
            message: cleanupError.message,
          });
        }
      }
      throw error;
    }
  }

  async syncExistingApplicants() {
    let scanned = 0;
    let created = 0;

    for (const providerType of PROVIDER_TYPES) {
      const applicants = await applicantModels[providerType].find().lean();
      const applications = applicants.map((applicant) =>
        buildVerificationApplication(providerType, applicant)
      );
      const result = await repository.upsertMany(applications);
      scanned += applicants.length;
      created += result.upsertedCount;
    }

    return { scanned, created };
  }

  getOverview() {
    return repository.getOverview();
  }

  async listApplications(query) {
    const filter = {};
    if (query.providerType) filter.providerType = query.providerType;
    if (query.status) filter.status = query.status;

    if (query.search) {
      const escaped = query.search.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      const regex = new RegExp(escaped, "i");
      filter.$or = [
        { applicantName: regex },
        { applicantId: regex },
        { email: regex },
        { organization: regex },
        { specialty: regex },
        { registrationNumber: regex },
      ];
    }

    if (query.fromDate || query.toDate) {
      filter.submittedAt = {};
      if (query.fromDate) {
        const from = new Date(query.fromDate);
        if (Number.isNaN(from.getTime())) throw new Error("Invalid fromDate.");
        from.setHours(0, 0, 0, 0);
        filter.submittedAt.$gte = from;
      }
      if (query.toDate) {
        const to = new Date(query.toDate);
        if (Number.isNaN(to.getTime())) throw new Error("Invalid toDate.");
        to.setHours(23, 59, 59, 999);
        filter.submittedAt.$lte = to;
      }
    }

    const result = await repository.findList(filter, query);
    return {
      ...result,
      page: query.page,
      limit: query.limit,
      totalPages: Math.ceil(result.total / query.limit),
    };
  }

  async getApplication(id) {
    const item = await repository.findById(id);
    if (!item) {
      const error = new Error("Verification application not found.");
      error.statusCode = 404;
      throw error;
    }
    return item;
  }

  async reviewApplication(id, decision, adminId) {
    const update = {
      status: decision.status,
      reviewedAt: new Date(),
      reviewedBy: adminId || null,
      reviewNote: decision.reviewNote,
      rejectionReason:
        decision.status === VERIFICATION_STATUS.REJECTED
          ? decision.rejectionReason
          : "",
    };

    const updated = await repository.reviewPending(id, update);
    if (!updated) {
      const existing = await repository.findById(id);
      if (!existing) {
        const error = new Error("Verification application not found.");
        error.statusCode = 404;
        throw error;
      }
      const error = new Error(
        `This application has already been ${existing.status}; only pending applications can be reviewed.`
      );
      error.statusCode = 409;
      throw error;
    }
    return updated;
  }
}

module.exports = new VerificationService();
