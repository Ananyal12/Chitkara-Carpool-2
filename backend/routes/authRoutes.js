const express = require('express');
const auth = require('../controllers/authController');
const { protect } = require('../middleware/auth');

const router = express.Router();

// PUBLIC routes (no token needed)
router.post('/signup', auth.signup);
router.post('/login', auth.login);
router.post('/forgot-password', auth.forgotPassword);
router.post('/reset-password', auth.resetPassword);

// PROTECTED route (token needed)
router.get('/me', protect, auth.getMe);

module.exports = router;
