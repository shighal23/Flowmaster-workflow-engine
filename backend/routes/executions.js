const router = require('express').Router();
const mongoose = require('mongoose');
const Execution = require('../models/Execution');
const Workflow = require('../models/Workflow');
const auth = require('../middleware/auth');
const tenant = require('../middleware/tenant');

router.use(auth, tenant);

const paginate = (q) => {
  const page = Math.max(parseInt(q.page, 10) || 1, 1);
  const limit = Math.min(Math.max(parseInt(q.limit, 10) || 20, 1), 100);
  return { page, limit, skip: (page - 1) * limit };
};

// ---------- STATS (dashboard cards + chart) ----------
// /stats ko /:id se PEHLE rakhna zaroori hai
router.get('/stats', async (req, res, next) => {
  try {
    const tenantId = new mongoose.Types.ObjectId(String(req.tenantId));

    const days = 7;
    const since = new Date();
    since.setUTCHours(0, 0, 0, 0);
    since.setUTCDate(since.getUTCDate() - (days - 1));

    const [byStatus, daily, deadLetter, workflowCount] = await Promise.all([
      Execution.aggregate([{ $match: { tenantId } }, { $group: { _id: '$status', count: { $sum: 1 } } }]),
      Execution.aggregate([
        { $match: { tenantId, createdAt: { $gte: since } } },
        {
          $group: {
            _id: { $dateToString: { format: '%Y-%m-%d', date: '$createdAt' } },
            total: { $sum: 1 },
            completed: { $sum: { $cond: [{ $eq: ['$status', 'COMPLETED'] }, 1, 0] } },
            failed: { $sum: { $cond: [{ $eq: ['$status', 'FAILED'] }, 1, 0] } },
          },
        },
      ]),
      Execution.countDocuments({ tenantId, inDeadLetter: true }),
      Workflow.countDocuments({ tenantId }),
    ]);

    const c = Object.fromEntries(byStatus.map((s) => [s._id, s.count]));
    const total = byStatus.reduce((sum, s) => sum + s.count, 0);

    // Khaali din bhi 0 ke saath
    const byDay = new Map(daily.map((d) => [d._id, d]));
    const series = [];
    for (let i = 0; i < days; i++) {
      const d = new Date(since);
      d.setUTCDate(since.getUTCDate() + i);
      const key = d.toISOString().slice(0, 10);
      const row = byDay.get(key);
      series.push({ date: key, total: row ? row.total : 0, completed: row ? row.completed : 0, failed: row ? row.failed : 0 });
    }

    res.json({
      success: true,
      data: {
        workflows: workflowCount,
        total,
        pending: c.PENDING || 0,
        running: (c.RUNNING || 0) + (c.COMPENSATING || 0),
        completed: c.COMPLETED || 0,
        failed: c.FAILED || 0,
        deadLetter,
        daily: series,
      },
    });
  } catch (err) {
    next(err);
  }
});

// ---------- LIST (history) ----------
router.get('/', async (req, res, next) => {
  try {
    const { page, limit, skip } = paginate(req.query);
    const filter = tenant.scope(req);

    if (req.query.status) {
      const status = String(req.query.status).toUpperCase();
      if (!Execution.EXECUTION_STATES.includes(status)) {
        return res.status(400).json({ success: false, message: 'Invalid status filter' });
      }
      filter.status = status;
    }
    if (req.query.workflowId) {
      if (!mongoose.isValidObjectId(req.query.workflowId)) {
        return res.status(400).json({ success: false, message: 'Invalid workflowId filter' });
      }
      filter.workflowId = req.query.workflowId;
    }
    if (req.query.inDeadLetter === 'true') filter.inDeadLetter = true;

    const [items, total] = await Promise.all([
      Execution.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit).lean(),
      Execution.countDocuments(filter),
    ]);

    res.json({
      success: true,
      data: items,
      pagination: { page, limit, total, pages: Math.ceil(total / limit) },
    });
  } catch (err) {
    next(err);
  }
});

// ---------- GET ONE ----------
router.get('/:id', async (req, res, next) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) {
      return res.status(400).json({ success: false, message: 'Invalid execution id' });
    }
    const execution = await Execution.findOne(tenant.scope(req, { _id: req.params.id })).lean();
    if (!execution) return res.status(404).json({ success: false, message: 'Execution not found' });
    res.json({ success: true, data: execution });
  } catch (err) {
    next(err);
  }
});

module.exports = router;