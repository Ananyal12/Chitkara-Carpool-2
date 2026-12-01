const mongoose = require('mongoose');
const Ride = require('../models/Ride');
const Booking = require('../models/Booking');
const AppError = require('../utils/AppError');
const asyncHandler = require('../utils/asyncHandler');
const { todayString } = require('../utils/helpers');

function checkId(id) {
  if (!mongoose.isValidObjectId(id)) throw new AppError('Invalid id.', 400);
}

// Loads a booking together with its ride, the ride's driver and the passenger (needed by toClient).
function withDetails(query) {
  return query
    .populate({ path: 'ride', populate: { path: 'driver', select: 'name email photo phone' } })
    .populate('passenger', 'name email phone');
}

// POST /api/bookings   body: { rideId }
exports.createBooking = asyncHandler(async (req, res) => {
  const { rideId } = req.body;
  if (!rideId) throw new AppError('rideId is required.', 400);
  checkId(rideId);

  const ride = await Ride.findById(rideId);
  if (!ride || ride.status !== 'upcoming') throw new AppError('This ride is no longer available.', 404);
  if (ride.date < todayString()) throw new AppError('This ride date has already passed.', 400);
  if (ride.driver.equals(req.user._id)) throw new AppError('You cannot request a seat on your own ride.', 400);

  let booking = await Booking.findOne({ ride: ride._id, passenger: req.user._id });
  if (booking && ['pending', 'accepted'].includes(booking.status)) {
    throw new AppError('You have already requested this ride.', 409);
  }

  // Reserve ONE seat in a single atomic database operation:
  // it only succeeds if seatsLeft is still > 0, so two students can never take the last seat together.
  const updatedRide = await Ride.findOneAndUpdate(
    { _id: ride._id, status: 'upcoming', seatsLeft: { $gt: 0 } },
    { $inc: { seatsLeft: -1 } },
    { new: true }
  );
  if (!updatedRide) throw new AppError('Sorry, no seats are available.', 400);

  try {
    if (booking) {               // earlier booking was cancelled/rejected -> reuse it
      booking.status = 'pending';
      await booking.save();
    } else {
      booking = await Booking.create({ ride: ride._id, passenger: req.user._id });
    }
  } catch (err) {
    await Ride.updateOne({ _id: ride._id }, { $inc: { seatsLeft: 1 } }); // give the seat back
    throw err;
  }

  booking = await withDetails(Booking.findById(booking._id));
  res.status(201).json({
    success: true,
    message: 'Seat request sent successfully.',
    booking: booking.toClient(req),
    seatsLeft: updatedRide.seatsLeft
  });
});

// GET /api/bookings/mine  -> every request made by the logged-in user
exports.getMyBookings = asyncHandler(async (req, res) => {
  const bookings = await withDetails(Booking.find({ passenger: req.user._id })).sort({ createdAt: -1 });
  const list = bookings.filter((b) => b.ride).map((b) => b.toClient(req)); // skip bookings whose ride was deleted
  res.json({ success: true, count: list.length, bookings: list });
});

// GET /api/bookings/ride/:rideId  -> requests received on MY ride (driver or admin only)
exports.getRideBookings = asyncHandler(async (req, res) => {
  checkId(req.params.rideId);
  const ride = await Ride.findById(req.params.rideId);
  if (!ride) throw new AppError('Ride not found.', 404);
  if (!ride.driver.equals(req.user._id) && req.user.role !== 'admin') {
    throw new AppError('Only the driver can see the requests for this ride.', 403);
  }
  const bookings = await withDetails(Booking.find({ ride: ride._id })).sort({ createdAt: -1 });
  res.json({ success: true, count: bookings.length, bookings: bookings.map((b) => b.toClient(req)) });
});

// PATCH /api/bookings/:id/status   body: { status: "accepted" | "rejected" }   (driver only)
exports.updateBookingStatus = asyncHandler(async (req, res) => {
  checkId(req.params.id);
  const { status } = req.body;
  if (!['accepted', 'rejected'].includes(status)) throw new AppError('Status must be accepted or rejected.', 400);

  const booking = await withDetails(Booking.findById(req.params.id));
  if (!booking || !booking.ride) throw new AppError('Booking not found.', 404);

  // AUTHORIZATION: only the driver of THIS ride may accept/reject its requests.
  if (!booking.ride.driver._id.equals(req.user._id)) {
    throw new AppError('Only the driver of this ride can accept or reject requests.', 403);
  }
  if (booking.status !== 'pending') throw new AppError('This request has already been ' + booking.status + '.', 400);

  booking.status = status;
  await booking.save();
  if (status === 'rejected') {
    await Ride.updateOne({ _id: booking.ride._id }, { $inc: { seatsLeft: 1 } }); // free the seat again
  }
  res.json({ success: true, message: 'Request ' + status + '.', booking: booking.toClient(req) });
});

// PATCH /api/bookings/:id/cancel   (the passenger who made it, or an admin)
exports.cancelBooking = asyncHandler(async (req, res) => {
  checkId(req.params.id);
  const booking = await withDetails(Booking.findById(req.params.id));
  if (!booking || !booking.ride) throw new AppError('Booking not found.', 404);

  // AUTHORIZATION (ownership): you can cancel only YOUR OWN booking.
  if (!booking.passenger._id.equals(req.user._id) && req.user.role !== 'admin') {
    throw new AppError('You can only cancel your own bookings.', 403);
  }
  if (!['pending', 'accepted'].includes(booking.status)) throw new AppError('This booking is already ' + booking.status + '.', 400);

  booking.status = 'cancelled';
  await booking.save();
  await Ride.updateOne({ _id: booking.ride._id }, { $inc: { seatsLeft: 1 } });

  res.json({ success: true, message: 'Booking cancelled.', booking: booking.toClient(req) });
});
