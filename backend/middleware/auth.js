const jwt = require('jsonwebtoken');
const User = require('../models/User');

// Login check. req.user aur req.tenantId yahin se set hote hain.
// tenantId HAMESHA token wale user se aata hai, body/query se kabhi nahi.
module.exports = async (req, res, next) => {
  try {
    const header = req.headers.authorization || '';
    const token = header.startsWith('Bearer ') ? header.slice(7).trim() : null;
    if (!token) return res.status(401).json({ success: false, message: 'Not logged in' });

    let decoded;
    try {
      decoded = jwt.verify(token, process.env.JWT_SECRET);
    } catch (err) {
      const message = err.name === 'TokenExpiredError' ? 'Token expired, please login again' : 'Invalid token';
      return res.status(401).json({ success: false, message });
    }

    const user = await User.findById(decoded.id);
    if (!user) return res.status(401).json({ success: false, message: 'User not found' });

    req.user = user;
    req.tenantId = user.tenantId;
    next();
  } catch (err) {
    next(err);
  }
};