const userService = require("./user.service");
const { validateListQuery, validateUserId } = require("./user.validation");

function createUserController(service = userService) {
  const handleError = (res, error) => {
    console.error("User & Access request failed:", error?.message || "Unknown error");
    return res.status(500).json({
      success: false,
      message: "Unable to process the User & Access request.",
    });
  };

  return {
    async getOverview(_req, res) {
      try {
        const data = await service.getOverview();
        return res.status(200).json({ success: true, data });
      } catch (error) {
        return handleError(res, error);
      }
    },

    async listUsers(req, res) {
      const { errors, value } = validateListQuery(req.query);
      if (errors.length) {
        return res.status(400).json({
          success: false,
          message: "Invalid query parameters.",
          errors,
        });
      }

      try {
        const data = await service.listUsers(value);
        return res.status(200).json({ success: true, data });
      } catch (error) {
        return handleError(res, error);
      }
    },

    async getUserDetails(req, res) {
      if (!validateUserId(req.params.id)) {
        return res.status(400).json({
          success: false,
          message: "Invalid user ID.",
        });
      }

      try {
        const data = await service.getUserDetails(req.params.id);
        if (!data) {
          return res.status(404).json({
            success: false,
            message: "User not found.",
          });
        }
        return res.status(200).json({ success: true, data });
      } catch (error) {
        return handleError(res, error);
      }
    },
  };
}

module.exports = createUserController();
module.exports.createUserController = createUserController;
