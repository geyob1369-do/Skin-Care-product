import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { config } from '../config/env.js';
import { createHttpError } from '../utils/httpError.js';
import {
  normalizeEmail,
  normalizeFullName,
  normalizePhone,
  requireObjectBody,
  validatePassword,
} from '../utils/validation.js';
import {
  createCustomer,
  findCustomerWithPasswordByEmail,
} from './customerService.js';

const BCRYPT_ROUNDS = 12;

// A valid hash used when the email does not exist, so failed logins take about
// the same time for known and unknown emails.
const DUMMY_HASH = bcrypt.hashSync('local-skincare-dummy-password', BCRYPT_ROUNDS);

function signAccessToken(customer) {
  return jwt.sign(
    { email: customer.email },
    config.jwt.secret,
    {
      algorithm: 'HS256',
      subject: String(customer.id),
      expiresIn: config.jwt.expiresIn,
    }
  );
}

export async function registerCustomer(body) {
  const input = requireObjectBody(body);

  const fullName = normalizeFullName(input.fullName);
  const email = normalizeEmail(input.email);
  const phone =
    input.phone === undefined ? null : normalizePhone(input.phone);
  const password = validatePassword(input.password);

  const passwordHash = await bcrypt.hash(password, BCRYPT_ROUNDS);
  const customer = await createCustomer({
    fullName,
    email,
    phone,
    passwordHash,
  });

  // Email verification is not required. Customers can register, log in and
  // check out without verifying their email address.
  return {
    customer,
    token: signAccessToken(customer),
    tokenType: 'Bearer',
    expiresIn: config.jwt.expiresIn,
    message: 'Account created successfully.',
  };
}

export async function loginCustomer(body) {
  const input = requireObjectBody(body);

  const rawEmail = input.email;
  const password = input.password;
  if (
    typeof rawEmail !== 'string' ||
    rawEmail.trim() === '' ||
    typeof password !== 'string' ||
    password.length === 0
  ) {
    throw createHttpError(400, 'email and password are required.');
  }

  const email = rawEmail.trim().toLowerCase();
  const account = await findCustomerWithPasswordByEmail(email);

  if (!account) {
    // Compare against a dummy hash to avoid a timing difference.
    await bcrypt.compare(password, DUMMY_HASH);
    throw createHttpError(401, 'Invalid email or password.');
  }

  const passwordMatches = await bcrypt.compare(password, account.passwordHash);
  if (!passwordMatches) {
    throw createHttpError(401, 'Invalid email or password.');
  }

  // Remove the hash before building the response.
  const { passwordHash, ...customer } = account;

  return {
    customer,
    token: signAccessToken(customer),
    tokenType: 'Bearer',
    expiresIn: config.jwt.expiresIn,
  };
}
