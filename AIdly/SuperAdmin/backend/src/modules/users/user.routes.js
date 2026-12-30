const defaultController = require("./user.controller");

function createUserRoutes({ express, authenticate, authorizeRead, controller = defaultController }) {
  if (typeof express?.Router !== "function") {
    throw new TypeError("An Express-compatible router factory is required.");
  }
  if (typeof authenticate !== "function" || typeof authorizeRead !== "function") {
    throw new TypeError(
      "Existing authentication and User & Access read-permission middleware are required."
    );
  }

  const router = express.Router();
  router.use(authenticate, authorizeRead);
  router.get("/users/overview", controller.getOverview);
  router.get("/users", controller.listUsers);
  router.get("/users/:id", controller.getUserDetails);

  return router;
}

module.exports = createUserRoutes;
