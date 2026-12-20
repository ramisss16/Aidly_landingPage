const { Router } = require('express');
const apiResponse = require('../utils/ApiResponse');

function createHealthRoutes(getDatabaseStatus) {
  const router = Router();
  router.get('/', (_req, res) => {
    res.set('Cache-Control', 'no-store');
    if (getDatabaseStatus().connected !== true) {
      return res.status(503).json({ success: false, message: 'Database unavailable' });
    }
    return res.json(apiResponse('SuperAdmin API is healthy', {
      service: 'aidly-superadmin-backend',
      database: 'connected',
    }));
  });
  return router;
}

module.exports = createHealthRoutes;
