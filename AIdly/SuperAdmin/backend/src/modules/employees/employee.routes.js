const { Router } = require('express');
const { authenticate } = require('../../middleware/auth.middleware');
const { authorize } = require('../../middleware/permission.middleware');
const controller = require('./employee.controller');

const router = Router();
router.use(authenticate);
router.post('/', authorize('employees.create'), authorize('roles.assign'), controller.create);
router.get('/', authorize('employees.view'), controller.list);
router.get('/:id', authorize('employees.view'), controller.details);
router.patch('/:id', authorize('employees.update'), controller.update);
router.patch('/:id/status', authorize('employees.suspend'), controller.status);
router.patch('/:id/role', authorize('roles.assign'), controller.role);
router.post('/:id/reset-password', authorize('employees.reset-password'), controller.resetPassword);

module.exports = router;
