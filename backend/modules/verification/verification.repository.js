const Verification = require("./verification.model");
const { PROVIDER_TYPES, VERIFICATION_STATUS } = require("./verification.constants");

class VerificationRepository {
  create(data) {
    return Verification.create(data);
  }

  upsertMany(applications) {
    if (applications.length === 0) return Promise.resolve({ upsertedCount: 0 });

    return Verification.bulkWrite(
      applications.map((application) => ({
        updateOne: {
          filter: {
            providerType: application.providerType,
            applicantId: application.applicantId,
          },
          update: { $setOnInsert: application },
          upsert: true,
        },
      })),
      { ordered: false }
    );
  }

  findById(id) {
    return Verification.findById(id).lean();
  }

  async findList(filter, { page, limit }) {
    const [items, total] = await Promise.all([
      Verification.find(filter)
        .sort({ submittedAt: -1 })
        .skip((page - 1) * limit)
        .limit(limit)
        .select("-documents")
        .lean(),
      Verification.countDocuments(filter),
    ]);
    return { items, total };
  }

  async getOverview() {
    const [totalApplications, pending, verified, rejected, byType] = await Promise.all([
      Verification.countDocuments({}),
      Verification.countDocuments({ status: VERIFICATION_STATUS.PENDING }),
      Verification.countDocuments({ status: VERIFICATION_STATUS.VERIFIED }),
      Verification.countDocuments({ status: VERIFICATION_STATUS.REJECTED }),
      Verification.aggregate([
        {
          $group: {
            _id: { providerType: "$providerType", status: "$status" },
            count: { $sum: 1 },
          },
        },
      ]),
    ]);

    const counts = Object.fromEntries(
      PROVIDER_TYPES.map((providerType) => [
        providerType,
        {
          [VERIFICATION_STATUS.PENDING]: 0,
          [VERIFICATION_STATUS.VERIFIED]: 0,
          [VERIFICATION_STATUS.REJECTED]: 0,
        },
      ])
    );
    for (const row of byType) {
      if (counts[row._id.providerType]) {
        counts[row._id.providerType][row._id.status] = row.count;
      }
    }

    return {
      totalApplications,
      pending,
      verified,
      rejected,
      verifiedDoctors: counts.doctor.verified,
      byType: counts,
    };
  }

  // Atomic status transition prevents two admins from reviewing the same
  // pending request at the same time.
  reviewPending(id, update) {
    return Verification.findOneAndUpdate(
      { _id: id, status: VERIFICATION_STATUS.PENDING },
      { $set: update },
      { new: true, runValidators: true }
    ).lean();
  }
}

module.exports = new VerificationRepository();
