const PROVIDER_TYPES = Object.freeze([
  "doctor",
  "online-doctor",
  "hospital",
  "clinic",
  "medical-store",
  "private-ambulance",
  "hospital-ambulance",
  "ambulance",
  "patient",
  "manager",
  "receptionist",
]);
const VERIFICATION_STATUS = Object.freeze({
  PENDING: "pending",
  VERIFIED: "verified",
  REJECTED: "rejected",
});

const DEFAULT_PAGE = 1;
const DEFAULT_LIMIT = 10;
const MAX_LIMIT = 100;

module.exports = {
  PROVIDER_TYPES,
  VERIFICATION_STATUS,
  DEFAULT_PAGE,
  DEFAULT_LIMIT,
  MAX_LIMIT,
};
