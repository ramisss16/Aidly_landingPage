const express = require("express");
const adminAuth = require("../../middleware/adminAuth");
const controller = require("./verification.controller");

const router = express.Router();

router.use(adminAuth);
router.get("/overview", controller.getOverview);
router.post("/sync", controller.syncApplications);
router.get("/applications", controller.listApplications);
router.get("/applications/:id", controller.getApplication);
router.patch("/applications/:id/review", controller.reviewApplication);

module.exports = router;
