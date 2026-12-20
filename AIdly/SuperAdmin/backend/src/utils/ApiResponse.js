function apiResponse(message, data = {}) {
  return { success: true, message, data };
}

module.exports = apiResponse;
