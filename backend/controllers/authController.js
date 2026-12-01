const crypto = require('crypto');
const User = require('../models/User');
const AppError = require('../utils/AppError');
const asyncHandler = require('../utils/asyncHandler');
const { signToken } = require('../utils/helpers');

const EMAIL_PATTERN = /^[a-zA-Z0-9._%+-]+@chitkara\.edu\.in$/;
const sha256 = (text) => crypto.createHash('sha256').update(text).digest('hex');

// POST /api/auth/signup
exports.signup = asyncHandler(async (req, res) => {
  const name = String(req.body.name || '').trim();
  const email = String(req.body.email || '').trim().toLowerCase();
  const password = String(req.body.password || '');

  if (!name || !email || !password) throw new AppError('Name, email and password are required.', 400);
  if (!EMAIL_PATTERN.test(email)) throw new AppError('Please use your @chitkara.edu.in email.', 400);
  if (password.length < 6) throw new AppError('Password must contain at least 6 characters.', 400);

  if (await User.findOne({ email })) {
    throw new AppError('An account with this email already exists. Please login.', 409);
  }

  // NOTE: we pick only name/email/password from req.body. "role" is never read from the
  // request, so nobody can sign up as an admin by sending role:"admin".
  const user = await User.create({ name, email, password });

  res.status(201).json({ success: true, message: 'Account created successfully.', token: signToken(user._id), user: user.toClient(req) });
});

// POST /api/auth/login
exports.login = asyncHandler(async (req, res) => {
  const email = String(req.body.email || '').trim().toLowerCase();
  const password = String(req.body.password || '');
  if (!email || !password) throw new AppError('Email and password are required.', 400);

  // password has select:false, so we must ask for it explicitly
  const user = await User.findOne({ email }).select('+password');

  // Same message for "no such user" and "wrong password" so attackers cannot find which emails exist.
  if (!user || !(await user.comparePassword(password))) {
    throw new AppError('Invalid email or password.', 401);
  }

  res.json({ success: true, message: 'Login successful.', token: signToken(user._id), user: user.toClient(req) });
});

// GET /api/auth/me   (protected)
exports.getMe = asyncHandler(async (req, res) => {
  res.json({ success: true, user: req.user.toClient(req) });
});

// POST /api/auth/forgot-password
// Creates a 6-digit code valid for 15 minutes. There is no email server in this project,
// so the code is printed in the server console (and returned in the response when NODE_ENV != production).
exports.forgotPassword = asyncHandler(async (req, res) => {
  const email = String(req.body.email || '').trim().toLowerCase();
  if (!EMAIL_PATTERN.test(email)) throw new AppError('Please enter a valid Chitkara email.', 400);

  const user = await User.findOne({ email });
  const response = { success: true, message: 'If this email is registered, a reset code has been generated.' };

  if (user) {
    const code = String(crypto.randomInt(100000, 1000000));
    user.resetCodeHash = sha256(code);                       // store only the hash
    user.resetCodeExpires = new Date(Date.now() + 15 * 60 * 1000);
    await user.save();
    console.log('[RESET CODE] ' + email + ' -> ' + code + ' (valid 15 min)');
    if (process.env.NODE_ENV !== 'production') response.devResetCode = code;
  }
  res.json(response);
});

// POST /api/auth/reset-password
exports.resetPassword = asyncHandler(async (req, res) => {
  const email = String(req.body.email || '').trim().toLowerCase();
  const code = String(req.body.code || '').trim();
  const newPassword = String(req.body.newPassword || '');

  if (!email || !code || !newPassword) throw new AppError('Email, reset code and new password are required.', 400);
  if (newPassword.length < 6) throw new AppError('Password must contain at least 6 characters.', 400);

  const user = await User.findOne({ email }).select('+resetCodeHash +resetCodeExpires');
  if (!user || !user.resetCodeHash || !user.resetCodeExpires || user.resetCodeExpires < new Date() || user.resetCodeHash !== sha256(code)) {
    throw new AppError('Invalid or expired reset code.', 400);
  }

  user.password = newPassword;          // pre('save') hook hashes it
  user.resetCodeHash = undefined;       // one-time use
  user.resetCodeExpires = undefined;
  await user.save();

  res.json({ success: true, message: 'Password reset successfully. Please login.' });
});
