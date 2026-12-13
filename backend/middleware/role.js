// Usage: role('admin')  -> admin aur superadmin allowed
// superadmin ko har role check pass hota hai.
module.exports = (...roles) => (req, res, next) => {
  const current = req.user && req.user.role;
  if (current === 'superadmin' || roles.includes(current)) return next();
  return res.status(403).json({ success: false, message: 'Forbidden: insufficient permissions' });
};