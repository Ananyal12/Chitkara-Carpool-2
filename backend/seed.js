// Run with:  npm run seed
// Creates 1 admin, 3 demo students and a few demo rides so the dashboard is not empty.
require('dotenv').config();
const mongoose = require('mongoose');
const connectDB = require('./config/db');
const User = require('./models/User');
const Ride = require('./models/Ride');

function dayFromNow(n) {
  const d = new Date();
  d.setDate(d.getDate() + n);
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
}

async function upsertUser(data) {
  let user = await User.findOne({ email: data.email });
  if (!user) user = await User.create(data); // password gets hashed by the model hook
  return user;
}

(async () => {
  await connectDB();

  if (!process.env.ADMIN_PASSWORD || !process.env.DEMO_STUDENT_PASSWORD) {
    throw new Error('Set ADMIN_PASSWORD and DEMO_STUDENT_PASSWORD in backend/.env before running the seed script.');
  }
  const demoStudentPassword = process.env.DEMO_STUDENT_PASSWORD;
  await upsertUser({
    name: 'Admin',
    email: process.env.ADMIN_EMAIL || 'admin@chitkara.edu.in',
    password: process.env.ADMIN_PASSWORD,
    role: 'admin'
  });

  const aarav = await upsertUser({ name: 'Aarav Sharma', email: 'aarav@chitkara.edu.in', password: demoStudentPassword });
  const simran = await upsertUser({ name: 'Simran Kaur', email: 'simran@chitkara.edu.in', password: demoStudentPassword });
  await upsertUser({ name: 'Rohan Verma', email: 'rohan@chitkara.edu.in', password: demoStudentPassword });

  if ((await Ride.countDocuments()) === 0) {
    await Ride.create([
      { driver: aarav._id, pickup: 'Zirakpur', destination: 'Chitkara University', date: dayFromNow(1), time: '08:00', totalSeats: 3, seatsLeft: 3, price: 40, carModel: 'Swift Dzire', carColor: 'White', carNumber: 'PB65AB1234', notes: 'Leaving from Zirakpur Bus Stand.' },
      { driver: simran._id, pickup: 'VIP Road', destination: 'Chitkara University', date: dayFromNow(1), time: '08:30', totalSeats: 2, seatsLeft: 2, price: 50, carModel: 'Hyundai i20', carColor: 'Grey', carNumber: 'CH01XY5678', notes: 'Morning ride to campus.' },
      { driver: aarav._id, pickup: 'Chitkara University', destination: 'Chandigarh Sector 17', date: dayFromNow(2), time: '17:30', totalSeats: 3, seatsLeft: 3, price: 60, carModel: 'Swift Dzire', carColor: 'White', carNumber: 'PB65AB1234', notes: 'Evening ride.' }
    ]);
  }

  console.log('Seed complete.');
  console.log('Demo accounts created. Use the credentials configured in backend/.env.');
  await mongoose.disconnect();
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
