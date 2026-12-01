const mongoose = require('mongoose');
const Ride = require('../models/Ride');
const Booking = require('../models/Booking');
const AppError = require('../utils/AppError');
const asyncHandler = require('../utils/asyncHandler');
const { escapeRegex, todayString } = require('../utils/helpers');

const DRIVER_FIELDS = 'name email photo phone';

function checkId(id) {
  if (!mongoose.isValidObjectId(id)) throw new AppError('Invalid id.', 400);
}

// AUTHORIZATION (ownership): only the driver who posted the ride - or an admin - may change it.
function assertOwnerOrAdmin(ride, user) {
  const isOwner = ride.driver._id ? ride.driver._id.equals(user._id) : ride.driver.equals(user._id);
  if (!isOwner && user.role !== 'admin') {
    throw new AppError('You can only modify rides that you posted.', 403);
  }
}

// POST /api/rides
exports.createRide = asyncHandler(async (req, res) => {
  const b = req.body;
  const seats = Number(b.seats);
  const price = Number(b.price);

  if (!b.pickup || !b.destination || !b.date || !b.time) throw new AppError('Pickup, destination, date and time are required.', 400);
  if (String(b.pickup).trim().toLowerCase() === String(b.destination).trim().toLowerCase()) {
    throw new AppError('Pickup and destination cannot be the same.', 400);
  }
  if (!Number.isInteger(seats) || seats < 1 || seats > 8) throw new AppError('Seats must be between 1 and 8.', 400);
  if (!Number.isFinite(price) || price < 1 || price > 1000) throw new AppError('Price must be between 1 and 1000.', 400);
  if (String(b.date) < todayString()) throw new AppError('Ride date cannot be in the past.', 400);

  const ride = await Ride.create({
    driver: req.user._id,            // taken from the verified token, NOT from the request body
    pickup: b.pickup,
    destination: b.destination,
    date: b.date,
    time: b.time,
    totalSeats: seats,
    seatsLeft: seats,
    price,
    carModel: b.carModel,
    carColor: b.carColor,
    carNumber: b.carNumber,
    notes: b.notes
  });

  await ride.populate('driver', DRIVER_FIELDS);
  res.status(201).json({ success: true, message: 'Ride posted successfully.', ride: ride.toClient(req) });
});

// GET /api/rides?pickup=&destination=&date=
exports.getRides = asyncHandler(async (req, res) => {
  const filter = { status: 'upcoming' };
  filter.date = req.query.date ? String(req.query.date) : { $gte: todayString() };
  if (req.query.pickup) filter.pickup = new RegExp(escapeRegex(req.query.pickup), 'i');
  if (req.query.destination) filter.destination = new RegExp(escapeRegex(req.query.destination), 'i');

  const rides = await Ride.find(filter).populate('driver', DRIVER_FIELDS).sort({ date: 1, time: 1 });
  res.json({ success: true, count: rides.length, rides: rides.map((r) => r.toClient(req)) });
});

// GET /api/rides/mine  -> rides posted by the logged-in user
exports.getMyRides = asyncHandler(async (req, res) => {
  const rides = await Ride.find({ driver: req.user._id }).populate('driver', DRIVER_FIELDS).sort({ date: -1, time: -1 });
  res.json({ success: true, count: rides.length, rides: rides.map((r) => r.toClient(req)) });
});

// GET /api/rides/:id
exports.getRide = asyncHandler(async (req, res) => {
  checkId(req.params.id);
  const ride = await Ride.findById(req.params.id).populate('driver', DRIVER_FIELDS);
  if (!ride) throw new AppError('Ride not found.', 404);

  const existing = await Booking.findOne({
    ride: ride._id,
    passenger: req.user._id,
    status: { $in: ['pending', 'accepted'] }
  });

  res.json({
    success: true,
    ride: ride.toClient(req),
    alreadyRequested: !!existing,
    isOwner: ride.driver._id.equals(req.user._id)
  });
});

// PUT /api/rides/:id   (owner or admin)
exports.updateRide = asyncHandler(async (req, res) => {
  checkId(req.params.id);
  const ride = await Ride.findById(req.params.id).populate('driver', DRIVER_FIELDS);
  if (!ride) throw new AppError('Ride not found.', 404);
  assertOwnerOrAdmin(ride, req.user);
  if (ride.status !== 'upcoming') throw new AppError('Only upcoming rides can be edited.', 400);

  ['pickup', 'destination', 'date', 'time', 'price', 'carModel', 'carColor', 'carNumber', 'notes'].forEach((field) => {
    if (req.body[field] !== undefined) ride[field] = req.body[field];
  });
  await ride.save();

  res.json({ success: true, message: 'Ride updated.', ride: ride.toClient(req) });
});

// PATCH /api/rides/:id/cancel   (owner or admin) - cancels the ride and all its active bookings
exports.cancelRide = asyncHandler(async (req, res) => {
  checkId(req.params.id);
  const ride = await Ride.findById(req.params.id).populate('driver', DRIVER_FIELDS);
  if (!ride) throw new AppError('Ride not found.', 404);
  assertOwnerOrAdmin(ride, req.user);

  ride.status = 'cancelled';
  await ride.save();
  await Booking.updateMany({ ride: ride._id, status: { $in: ['pending', 'accepted'] } }, { status: 'cancelled' });

  res.json({ success: true, message: 'Ride cancelled.', ride: ride.toClient(req) });
});

// DELETE /api/rides/:id   (owner or admin)
exports.deleteRide = asyncHandler(async (req, res) => {
  checkId(req.params.id);
  const ride = await Ride.findById(req.params.id);
  if (!ride) throw new AppError('Ride not found.', 404);
  assertOwnerOrAdmin(ride, req.user);

  await Booking.deleteMany({ ride: ride._id });
  await ride.deleteOne();
  res.json({ success: true, message: 'Ride deleted.' });
});
