const jwt = require('jsonwebtoken');

const JWT_SECRET = process.env.JWT_SECRET || 'lnct-bus-tracker-dev-secret-2026';

function signToken(user) {
  return jwt.sign(
    { id: user.id, college_id: user.college_id, role: user.role },
    JWT_SECRET,
    { expiresIn: '7d' }
  );
}

function requireAuth(req, res, next) {
  const header = req.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : null;
  if (!token) {
    return res.status(401).json({ error: 'Authentication required' });
  }
  try {
    req.user = jwt.verify(token, JWT_SECRET);
    return next();
  } catch {
    return res.status(401).json({ error: 'Invalid or expired token' });
  }
}

function requireAdmin(req, res, next) {
  return requireAuth(req, res, () => {
    if (req.user.role !== 'admin') {
      return res.status(403).json({ error: 'Admin access required' });
    }
    return next();
  });
}

module.exports = { signToken, requireAuth, requireAdmin };
