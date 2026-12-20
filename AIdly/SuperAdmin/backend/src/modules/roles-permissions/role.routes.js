const { Router } = require('express');
const { authenticate } = require('../../middleware/auth.middleware');
const { authorize } = require('../../middleware/permission.middleware');
const apiResponse = require('../../utils/ApiResponse');
const { listRoles } = require('./role.service');

const router = Router();
router.get('/', authenticate, authorize('roles.view'), async (_req, res) => {
  return res.json(apiResponse('Roles listed', await listRoles()));
});

module.exports = router;
