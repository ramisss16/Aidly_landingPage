const { Router } = require('express');
const { authenticate } = require('../../middleware/auth.middleware');
const { authorize } = require('../../middleware/permission.middleware');
const controller = require('./audit-log.controller');

const router = Router();
router.use(authenticate, authorize('audit-logs.view'));
router.get('/', controller.index);
router.get('/:id', controller.details);

module.exports = router;
