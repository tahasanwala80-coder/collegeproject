const express = require('express');
const { getDb } = require('../db');
const { hashPassword } = require('../db/seed');
const { signToken, requireAuth } = require('../middleware/auth');

const router = express.Router();

/**
 * POST /api/auth/student
 * College roll-number or @lnct.ac.in email login (no OTP needed for MVP).
 */
router.post('/student', (req, res) => {
  const rawId = String(req.body?.college_id || '').trim();
  if (!rawId || rawId.length < 4) {
    return res.status(400).json({
      error: 'Enter a valid LNCT roll number (e.g. 0103CS221045) or college email.',
    });
  }

  // Basic check: either an email or alphanumeric roll number >= 6 chars
  const isEmail = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(rawId);
  const isRollNo = /^[a-zA-Z0-9]{6,20}$/.test(rawId);
  if (!isEmail && !isRollNo) {
    return res.status(400).json({
      error: 'College ID must be a valid college email or 6–20 character roll number.',
    });
  }

  const collegeId = rawId.toLowerCase();
  const db = getDb();

  let user = db.prepare('SELECT id, college_id, role FROM users WHERE college_id = ?').get(collegeId);
  if (!user) {
    const info = db
      .prepare(`INSERT INTO users (college_id, role) VALUES (?, 'student')`)
      .run(collegeId);
    user = { id: info.lastInsertRowid, college_id: collegeId, role: 'student' };
  }

  const token = signToken(user);
  return res.json({ token, user });
});

/**
 * POST /api/auth/admin
 */
router.post('/admin', (req, res) => {
  const collegeId = String(req.body?.college_id || '').trim().toLowerCase();
  const password = String(req.body?.password || '');

  if (!collegeId || !password) {
    return res.status(400).json({ error: 'Admin ID and password are required' });
  }

  const db = getDb();
  const user = db
    .prepare(`SELECT id, college_id, role, password_hash FROM users WHERE college_id = ? AND role = 'admin'`)
    .get(collegeId);

  if (!user || user.password_hash !== hashPassword(password)) {
    return res.status(401).json({ error: 'Invalid admin credentials' });
  }

  const safeUser = { id: user.id, college_id: user.college_id, role: user.role };
  return res.json({ token: signToken(safeUser), user: safeUser });
});

/**
 * GET /api/auth/me
 */
router.get('/me', requireAuth, (req, res) => {
  res.json({ user: req.user });
});

module.exports = router;
