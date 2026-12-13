const Tenant = require('../models/Tenant');

// auth ke BAAD lagao. Check karta hai ki user ki company active hai.
const tenantGuard = async (req, res, next) => {
  try {
    if (!req.user || !req.tenantId) {
      return res.status(401).json({ success: false, message: 'Not logged in' });
    }
    const tenant = await Tenant.findById(req.tenantId).lean();
    if (!tenant || !tenant.isActive) {
      return res.status(403).json({ success: false, message: 'Your company account is inactive' });
    }
    req.tenant = tenant;
    next();
  } catch (err) {
    next(err);
  }
};

// Har query me tenant filter lagane ka helper.
// tenantId sabse last me hai, isliye extra filter use override nahi kar sakta.
tenantGuard.scope = (req, extra = {}) => ({ ...extra, tenantId: req.tenantId });

module.exports = tenantGuard;