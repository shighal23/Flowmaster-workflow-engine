const router = require('express').Router();
const mongoose = require('mongoose');
const User = require('../models/User');
const Tenant = require('../models/Tenant');
const Workflow = require('../models/Workflow');
const Execution = require('../models/Execution');
const auth = require('../middleware/auth');
const tenant = require('../middleware/tenant');
const role = require('../middleware/role');
const { listDeadLetters } = require('../engine/deadLetter');

// admin = apni company ka data, superadmin = saari companies ka data
router.use(auth, tenant, role('admin'));

const isSuper = (req) => req.user.role === 'superadmin';

const paginate = (q) => {
  const page = Math.max(parseInt(q.page, 10) || 1, 1);
  const limit = Math.min(Math.max(parseInt(q.limit, 10) || 20, 1), 100);
  return { page, limit, skip: (page - 1) * limit };
};

// Admin ko hamesha apna tenant; superadmin chahe to ?tenantId= se filter kar sakta hai
function tenantFilter(req) {
  if (!isSuper(req)) return { tenantId: req.tenantId };
  const wanted = req.query.tenantId;
  return wanted && mongoose.isValidObjectId(wanted) ? { tenantId: wanted } : {};
}

const pageInfo = ({ page, limit }, total) => ({ page, limit, total, pages: Math.ceil(total / limit) });

// ---------- USERS ----------
router.get('/users', async (req, res, next) => {
  try {
    const p = paginate(req.query);
    const filter = tenantFilter(req);
    const [items, total] = await Promise.all([
      User.find(filter).populate('tenantId', 'name').sort({ createdAt: -1 }).skip(p.skip).limit(p.limit).lean(),
      User.countDocuments(filter),
    ]);
    const data = items.map(({ tenantId, ...u }) => ({
      ...u,
      tenantId: tenantId && tenantId._id ? tenantId._id : tenantId,
      tenantName: tenantId && tenantId.name ? tenantId.name : undefined,
    }));
    res.json({ success: true, data, pagination: pageInfo(p, total) });
  } catch (err) {
    next(err);
  }
});

// ---------- TENANTS ----------
router.get('/tenants', async (req, res, next) => {
  try {
    const filter = isSuper(req) ? {} : { _id: req.tenantId };
    const tenants = await Tenant.find(filter).sort({ createdAt: -1 }).lean();
    const ids = tenants.map((t) => t._id);

    const countBy = async (Model) => {
      const rows = await Model.aggregate([{ $match: { tenantId: { $in: ids } } }, { $group: { _id: '$tenantId', n: { $sum: 1 } } }]);
      return new Map(rows.map((r) => [String(r._id), r.n]));
    };
    const [users, workflows, executions] = await Promise.all([countBy(User), countBy(Workflow), countBy(Execution)]);

    const data = tenants.map((t) => ({
      ...t,
      userCount: users.get(String(t._id)) || 0,
      workflowCount: workflows.get(String(t._id)) || 0,
      executionCount: executions.get(String(t._id)) || 0,
    }));
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
});

// Company activate / deactivate (sirf superadmin)
router.patch('/tenants/:id/status', role('superadmin'), async (req, res, next) => {
  try {
    const { id } = req.params;
    if (!mongoose.isValidObjectId(id)) {
      return res.status(400).json({ success: false, message: 'Invalid tenant id' });
    }
    if (typeof (req.body || {}).isActive !== 'boolean') {
      return res.status(400).json({ success: false, message: 'isActive (true/false) is required' });
    }
    if (String(id) === String(req.tenantId) && !req.body.isActive) {
      return res.status(400).json({ success: false, message: 'You cannot deactivate your own company' });
    }
    const updated = await Tenant.findByIdAndUpdate(id, { isActive: req.body.isActive }, { new: true });
    if (!updated) return res.status(404).json({ success: false, message: 'Tenant not found' });
    res.json({ success: true, data: updated });
  } catch (err) {
    next(err);
  }
});

// ---------- FAILED EXECUTIONS (dead-letter queue) ----------
router.get('/executions/failed', async (req, res, next) => {
  try {
    const p = paginate(req.query);
    const { items, total } = await listDeadLetters(tenantFilter(req), { skip: p.skip, limit: p.limit });
    res.json({ success: true, data: items, pagination: pageInfo(p, total) });
  } catch (err) {
    next(err);
  }
});

// ---------- EXECUTION HISTORY ----------
router.get('/executions/history', async (req, res, next) => {
  try {
    const p = paginate(req.query);
    const filter = tenantFilter(req);

    if (req.query.status) {
      const status = String(req.query.status).toUpperCase();
      if (!Execution.EXECUTION_STATES.includes(status)) {
        return res.status(400).json({ success: false, message: 'Invalid status filter' });
      }
      filter.status = status;
    }
    const from = req.query.from ? new Date(req.query.from) : null;
    const to = req.query.to ? new Date(req.query.to) : null;
    if ((from && isNaN(from)) || (to && isNaN(to))) {
      return res.status(400).json({ success: false, message: 'Invalid from/to date' });
    }
    if (from || to) {
      filter.createdAt = {};
      if (from) filter.createdAt.$gte = from;
      if (to) filter.createdAt.$lte = to;
    }

    const [items, total] = await Promise.all([
      Execution.find(filter).sort({ createdAt: -1 }).skip(p.skip).limit(p.limit).lean(),
      Execution.countDocuments(filter),
    ]);
    res.json({ success: true, data: items, pagination: pageInfo(p, total) });
  } catch (err) {
    next(err);
  }
});

// ---------- OVERVIEW STATS ----------
router.get('/stats', async (req, res, next) => {
  try {
    const filter = tenantFilter(req);
    const matchFilter = filter.tenantId ? { tenantId: new mongoose.Types.ObjectId(String(filter.tenantId)) } : {};

    const [byStatus, users, workflows, tenants] = await Promise.all([
      Execution.aggregate([{ $match: matchFilter }, { $group: { _id: '$status', count: { $sum: 1 } } }]),
      User.countDocuments(filter),
      Workflow.countDocuments(filter),
      isSuper(req) && !filter.tenantId ? Tenant.countDocuments({}) : Promise.resolve(1),
    ]);

    const c = Object.fromEntries(byStatus.map((s) => [s._id, s.count]));
    res.json({
      success: true,
      data: {
        tenants,
        users,
        workflows,
        executions: byStatus.reduce((sum, s) => sum + s.count, 0),
        running: (c.RUNNING || 0) + (c.COMPENSATING || 0),
        completed: c.COMPLETED || 0,
        failed: c.FAILED || 0,
      },
    });
  } catch (err) {
    next(err);
  }
});

module.exports = router;