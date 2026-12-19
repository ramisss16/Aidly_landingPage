const {
  PROVIDER_TYPES,
  VERIFICATION_STATUS,
  DEFAULT_PAGE,
  DEFAULT_LIMIT,
  MAX_LIMIT,
} = require("./verification.constants");

const isNonEmptyString = (value) =>
  typeof value === "string" && value.trim().length > 0;

function validateListQuery(query) {
  query = query && typeof query === "object" ? query : {};
  const errors = [];
  const page = Number(query.page ?? DEFAULT_PAGE);
  const limit = Number(query.limit ?? DEFAULT_LIMIT);

  if (!Number.isInteger(page) || page < 1) errors.push("page must be a positive integer.");
  if (!Number.isInteger(limit) || limit < 1 || limit > MAX_LIMIT) {
    errors.push(`limit must be an integer between 1 and ${MAX_LIMIT}.`);
  }

  const providerType = query.providerType
    ? String(query.providerType).toLowerCase()
    : undefined;
  const status = query.status ? String(query.status).toLowerCase() : undefined;

  if (providerType && !PROVIDER_TYPES.includes(providerType)) {
    errors.push(`providerType must be one of: ${PROVIDER_TYPES.join(", ")}.`);
  }
  if (status && !Object.values(VERIFICATION_STATUS).includes(status)) {
    errors.push("status must be pending, verified, or rejected.");
  }

  const fromDate = typeof query.fromDate === "string" ? query.fromDate : undefined;
  const toDate = typeof query.toDate === "string" ? query.toDate : undefined;
  if (fromDate && Number.isNaN(new Date(fromDate).getTime())) {
    errors.push("fromDate must be a valid date.");
  }
  if (toDate && Number.isNaN(new Date(toDate).getTime())) {
    errors.push("toDate must be a valid date.");
  }

  return {
    errors,
    value: {
      page,
      limit,
      providerType,
      status,
      search: typeof query.search === "string" ? query.search.trim() : "",
      fromDate,
      toDate,
    },
  };
}

function validateReviewBody(body) {
  body = body && typeof body === "object" ? body : {};
  const errors = [];
  const status = typeof body.status === "string" ? body.status.toLowerCase() : "";
  if (![VERIFICATION_STATUS.VERIFIED, VERIFICATION_STATUS.REJECTED].includes(status)) {
    errors.push("status must be either verified or rejected.");
  }
  if (status === VERIFICATION_STATUS.REJECTED && !isNonEmptyString(body.rejectionReason)) {
    errors.push("rejectionReason is required when rejecting an application.");
  }
  if (body.reviewNote !== undefined && typeof body.reviewNote !== "string") {
    errors.push("reviewNote must be a string.");
  }
  if (body.rejectionReason !== undefined && typeof body.rejectionReason !== "string") {
    errors.push("rejectionReason must be a string.");
  }
  return { errors, value: { status, reviewNote: body.reviewNote || "", rejectionReason: body.rejectionReason || "" } };
}

module.exports = { validateListQuery, validateReviewBody };
