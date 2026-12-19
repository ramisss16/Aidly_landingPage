const mongoose = require("mongoose");
const service = require("./verification.service");
const { validateListQuery, validateReviewBody } = require("./verification.validation");

const sendError = (res, error) =>
  res.status(error.statusCode || 500).json({
    success: false,
    message: error.message || "Internal server error.",
  });

exports.getOverview = async (req, res) => {
  try {
    const data = await service.getOverview();
    return res.status(200).json({ success: true, data });
  } catch (error) {
    return sendError(res, error);
  }
};

exports.syncApplications = async (req, res) => {
  try {
    const data = await service.syncExistingApplicants();
    return res.status(200).json({ success: true, data });
  } catch (error) {
    return sendError(res, error);
  }
};

exports.listApplications = async (req, res) => {
  try {
    const { errors, value } = validateListQuery(req.query);
    if (errors.length) {
      return res.status(400).json({ success: false, message: "Invalid query.", errors });
    }
    const data = await service.listApplications(value);
    return res.status(200).json({ success: true, data });
  } catch (error) {
    return sendError(res, error);
  }
};

exports.getApplication = async (req, res) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
      return res.status(400).json({
        success: false,
        message: "Invalid verification application ID.",
      });
    }
    const data = await service.getApplication(req.params.id);
    return res.status(200).json({ success: true, data });
  } catch (error) {
    return sendError(res, error);
  }
};

exports.reviewApplication = async (req, res) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
      return res.status(400).json({
        success: false,
        message: "Invalid verification application ID.",
      });
    }
    const { errors, value } = validateReviewBody(req.body);
    if (errors.length) {
      return res.status(400).json({ success: false, message: "Invalid review data.", errors });
    }

    const adminId = req.admin?.id;
    const data = await service.reviewApplication(req.params.id, value, adminId);
    return res.status(200).json({
      success: true,
      message: `Application ${value.status} successfully.`,
      data,
    });
  } catch (error) {
    return sendError(res, error);
  }
};
