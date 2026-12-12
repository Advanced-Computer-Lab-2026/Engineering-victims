/**
 * Req 75: an Advisor opens Course Slot Availability, which first lists the
 * academic terms. Reading terms is therefore open to Advisors too; creating
 * and editing them stays Administrator-only, and students cannot read them.
 */
process.env.JWT_SECRET = 'test_secret';

jest.mock('../models/AcademicTerm', () => ({ find: jest.fn(), FIELD_LABELS: {} }));

const express = require('express');
const jwt = require('jsonwebtoken');
const mongoose = require('mongoose');
const request = require('supertest');
const AcademicTerm = require('../models/AcademicTerm');
const academicTermRoutes = require('../routes/academicTermRoutes');

const app = express();
app.use(express.json());
app.use('/api/terms', academicTermRoutes);

const tokenFor = (role) =>
  `Bearer ${jwt.sign({ userId: String(new mongoose.Types.ObjectId()), role }, process.env.JWT_SECRET)}`;

beforeEach(() => {
  AcademicTerm.find.mockReturnValue({ sort: () => ({ lean: () => Promise.resolve([]) }) });
});

describe('GET /api/terms', () => {
  it.each(['Advisor', 'Coordinator', 'Administrator'])('lets the %s role read the terms', async (role) => {
    const res = await request(app).get('/api/terms').set('Authorization', tokenFor(role));
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ terms: [] });
  });

  it('refuses a student', async () => {
    const res = await request(app).get('/api/terms').set('Authorization', tokenFor('Student'));
    expect(res.status).toBe(403);
  });
});

describe('changing terms', () => {
  it('stays Administrator-only for an Advisor', async () => {
    const res = await request(app).post('/api/terms').set('Authorization', tokenFor('Advisor')).send({});
    expect(res.status).toBe(403);
  });
});
