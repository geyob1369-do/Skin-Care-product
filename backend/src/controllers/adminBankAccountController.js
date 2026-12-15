import { createHttpError } from '../utils/httpError.js';
import {
  normalizeOptionalText,
  normalizeRequiredText,
  parseId,
  parseIntegerQuery,
  requireBoolean,
  requireObjectBody,
  singleQueryValue,
} from '../utils/validation.js';
import {
  createAdminBankAccount,
  getAdminBankAccountById,
  listAdminBankAccounts,
  setAdminBankAccountStatus,
  updateAdminBankAccount,
} from '../services/adminBankAccountService.js';
import { parseBooleanQuery } from '../utils/adminValidation.js';

const CREATE_FIELDS = new Set([
  'bankName',
  'accountHolderName',
  'accountNumber',
  'instructions',
  'isActive',
]);
const UPDATE_FIELDS = new Set([
  'bankName',
  'accountHolderName',
  'accountNumber',
  'instructions',
]);

export async function listAdminBankAccountsHandler(req, res) {
  const page = parseIntegerQuery(req.query.page, 'page', {
    fallback: 1,
    min: 1,
    max: 1000000,
  });
  const limit = parseIntegerQuery(req.query.limit, 'limit', {
    fallback: 20,
    min: 1,
    max: 100,
  });
  const isActiveRaw = singleQueryValue(req.query.isActive, 'isActive');
  const isActive = parseBooleanQuery(isActiveRaw, 'isActive');

  const result = await listAdminBankAccounts({ page, limit, isActive });
  res.status(200).json(result);
}

export async function getAdminBankAccountHandler(req, res) {
  const id = parseId(req.params.id, 'bank account id');
  const bankAccount = await getAdminBankAccountById(id);
  if (!bankAccount) {
    return res.status(404).json({
      error: { status: 404, message: 'Bank account not found.' },
    });
  }
  return res.status(200).json({ bankAccount });
}

export async function createAdminBankAccountHandler(req, res) {
  const body = requireObjectBody(req.body);
  const unknown = Object.keys(body).filter((key) => !CREATE_FIELDS.has(key));
  if (unknown.length > 0) {
    throw createHttpError(400, `Unknown field(s): ${unknown.join(', ')}.`);
  }

  const input = {
    bankName: normalizeRequiredText(body.bankName, 'bankName', { min: 2, max: 150 }),
    accountHolderName: normalizeRequiredText(body.accountHolderName, 'accountHolderName', {
      min: 2,
      max: 150,
    }),
    accountNumber: normalizeRequiredText(body.accountNumber, 'accountNumber', {
      min: 4,
      max: 64,
    }),
    instructions:
      body.instructions === undefined
        ? null
        : normalizeOptionalText(body.instructions, 'instructions', { max: 1000 }),
    isActive: body.isActive === undefined ? true : requireBoolean(body.isActive, 'isActive'),
  };

  const result = await createAdminBankAccount(input, req.admin.id, {
    ipAddress: req.ip,
  });
  res.status(201).json(result);
}

export async function updateAdminBankAccountHandler(req, res) {
  const id = parseId(req.params.id, 'bank account id');
  const body = requireObjectBody(req.body);
  const keys = Object.keys(body);
  if (keys.length === 0) {
    throw createHttpError(400, 'Provide at least one field to update.');
  }
  if (Object.prototype.hasOwnProperty.call(body, 'isActive')) {
    throw createHttpError(
      400,
      'Use the status endpoint to activate or deactivate a bank account.'
    );
  }
  const unknown = keys.filter((key) => !UPDATE_FIELDS.has(key));
  if (unknown.length > 0) {
    throw createHttpError(
      400,
      'Only bankName, accountHolderName, accountNumber and instructions can be updated.'
    );
  }

  const updates = {};
  if (body.bankName !== undefined) {
    updates.bankName = normalizeRequiredText(body.bankName, 'bankName', { min: 2, max: 150 });
  }
  if (body.accountHolderName !== undefined) {
    updates.accountHolderName = normalizeRequiredText(
      body.accountHolderName,
      'accountHolderName',
      { min: 2, max: 150 }
    );
  }
  if (body.accountNumber !== undefined) {
    updates.accountNumber = normalizeRequiredText(body.accountNumber, 'accountNumber', {
      min: 4,
      max: 64,
    });
  }
  if (body.instructions !== undefined) {
    updates.instructions = normalizeOptionalText(body.instructions, 'instructions', {
      max: 1000,
    });
  }

  const result = await updateAdminBankAccount(id, updates, req.admin.id, {
    ipAddress: req.ip,
  });
  res.status(200).json(result);
}

export async function setAdminBankAccountStatusHandler(req, res) {
  const id = parseId(req.params.id, 'bank account id');
  const body = requireObjectBody(req.body);
  if (Object.keys(body).some((key) => key !== 'isActive')) {
    throw createHttpError(400, 'Only isActive can be updated.');
  }
  const isActive = requireBoolean(body.isActive, 'isActive');

  const result = await setAdminBankAccountStatus(id, isActive, req.admin.id, {
    ipAddress: req.ip,
  });
  res.status(200).json(result);
}
