const router = require('express').Router();
const jwt = require('jsonwebtoken');
const User = require('../models/User');
const Tenant = require('../models/Tenant');
const auth = require('../middleware/auth');
const { authLimiter } = require('../middleware/rateLimit');

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const signToken = (user) =>
  jwt.sign({ id: user._id }, process.env.JWT_SECRET, { expiresIn: process.env.JWT_EXPIRES_IN || '1d' });

const publicUser = (user) => ({
  id: user._id,
  name: user.name,
  email: user.email,
  role: user.role,
  tenantId: user.tenantId,
});

// ---------- SIGNUP (nayi company + uska admin) ----------
router.post('/signup', authLimiter, async (req, res, next) => {
  let tenant;
  try {
    const { name, email, password, companyName } = req.body || {};
    const cleanEmail = typeof email === 'string' ? email.trim().toLowerCase() : '';

    if (!name || !cleanEmail || !password || !companyName) {
      return res.status(400).json({ success: false, message: 'name, email, password and companyName are required' });
    }
    if (!EMAIL_RE.test(cleanEmail)) {
      return res.status(400).json({ success: false, message: 'Invalid email address' });
    }
    if (typeof password !== 'string' || password.length < 8) {
      return res.status(400).json({ success: false, message: 'Password must be at least 8 characters' });
    }
    if (await User.exists({ email: cleanEmail })) {
      return res.status(409).json({ success: false, message: 'Email already registered' });
    }

    tenant = await Tenant.create({ name: String(companyName).trim() });
    const user = await User.create({
      name: String(name).trim(),
      email: cleanEmail,
      password,
      tenantId: tenant._id,
      role: 'admin',
    });

    res.status(201).json({ success: true, data: { token: signToken(user), user: publicUser(user) } });
  } catch (err) {
    if (tenant) await Tenant.deleteOne({ _id: tenant._id }).catch(() => {});
    next(err);
  }
});

// ---------- LOGIN ----------
router.post('/login', authLimiter, async (req, res, next) => {
  try {
    const { email, password } = req.body || {};
    if (typeof email !== 'string' || typeof password !== 'string' || !email || !password) {
      return res.status(400).json({ success: false, message: 'email and password are required' });
    }

    const user = await User.findOne({ email: email.trim().toLowerCase() }).select('+password');
    if (!user || !(await user.comparePassword(password))) {
      return res.status(401).json({ success: false, message: 'Invalid credentials' });
    }

    const tenant = await Tenant.findById(user.tenantId).lean();
    if (!tenant || !tenant.isActive) {
      return res.status(403).json({ success: false, message: 'Your company account is inactive' });
    }

    res.json({ success: true, data: { token: signToken(user), user: publicUser(user) } });
  } catch (err) {
    next(err);
  }
});

// ---------- LOGOUT ----------
// JWT stateless hai: frontend token delete karke logout karta hai.
router.post('/logout', (req, res) => res.json({ success: true, message: 'Logged out' }));

// ---------- ME (page refresh pe user wapas laane ke liye) ----------
router.get('/me', auth, async (req, res, next) => {
  try {
    const tenant = await Tenant.findById(req.tenantId).lean();
    res.json({
      success: true,
      data: { user: publicUser(req.user), tenant: tenant ? { id: tenant._id, name: tenant.name } : null },
    });
  } catch (err) {
    next(err);
  }
});

module.exports = router;