const USER_ROLES = Object.freeze(["Admin", "Doctor", "Patient", "Nurse"]);
const DEFAULT_PAGE = 1;
const DEFAULT_LIMIT = 10;
const MAX_LIMIT = 100;
const MAX_SEARCH_LENGTH = 100;

function parsePositiveInteger(value, fallback, fieldName, errors, maximum) {
  if (value === undefined) return fallback;
  if (typeof value !== "string" && typeof value !== "number") {
    errors.push(`${fieldName} must be a positive integer.`);
    return fallback;
  }

  const normalized = String(value);
  if (!/^[1-9]\d*$/.test(normalized)) {
    errors.push(`${fieldName} must be a positive integer.`);
    return fallback;
  }

  const parsed = Number(normalized);
  if (!Number.isSafeInteger(parsed) || (maximum && parsed > maximum)) {
    errors.push(
      maximum
        ? `${fieldName} must be an integer between 1 and ${maximum}.`
        : `${fieldName} must be a safe positive integer.`
    );
    return fallback;
  }
  return parsed;
}

function validateListQuery(query) {
  const source = query && typeof query === "object" ? query : {};
  const errors = [];
  const page = parsePositiveInteger(source.page, DEFAULT_PAGE, "page", errors);
  const limit = parsePositiveInteger(
    source.limit,
    DEFAULT_LIMIT,
    "limit",
    errors,
    MAX_LIMIT
  );

  let search = "";
  if (source.search !== undefined) {
    if (typeof source.search !== "string") {
      errors.push("search must be a string.");
    } else {
      search = source.search.trim();
      if (search.length > MAX_SEARCH_LENGTH) {
        errors.push(`search must not exceed ${MAX_SEARCH_LENGTH} characters.`);
      }
      if (/[\u0000-\u001f\u007f]/.test(search)) {
        errors.push("search must not contain control characters.");
      }
    }
  }

  let role;
  if (source.role !== undefined && source.role !== "") {
    if (typeof source.role !== "string") {
      errors.push("role must be a string.");
    } else if (source.role !== "All" && !USER_ROLES.includes(source.role)) {
      errors.push(`role must be one of: ${USER_ROLES.join(", ")}.`);
    } else if (source.role !== "All") {
      role = source.role;
    }
  }

  return { errors, value: { page, limit, search, role } };
}

function validateUserId(userId) {
  return (
    typeof userId === "string" &&
    userId.length <= 64 &&
    /^[A-Za-z0-9_-]+$/.test(userId)
  );
}

module.exports = {
  USER_ROLES,
  DEFAULT_PAGE,
  DEFAULT_LIMIT,
  MAX_LIMIT,
  validateListQuery,
  validateUserId,
};
