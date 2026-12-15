import { pool } from '../config/database.js';
import { createHttpError } from '../utils/httpError.js';
import { logAdminAction } from './auditService.js';

const BANK_ACCOUNT_COLUMNS = `
  id,
  bank_name,
  account_holder_name,
  account_number,
  instructions,
  is_active,
  created_at,
  updated_at
`;

const FIELD_MAP = {
  bankName: 'bank_name',
  accountHolderName: 'account_holder_name',
  accountNumber: 'account_number',
  instructions: 'instructions',
};

function formatBankAccount(row) {
  return {
    id: row.id,
    bankName: row.bank_name,
    accountHolderName: row.account_holder_name,
    accountNumber: row.account_number,
    instructions: row.instructions ?? null,
    isActive: row.is_active,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export async function listAdminBankAccounts({ page, limit, isActive }) {
  const conditions = [];
  const params = [];

  if (isActive !== undefined) {
    params.push(isActive);
    conditions.push(`is_active = $${params.length}`);
  }

  const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

  const countResult = await pool.query(
    `SELECT COUNT(*)::int AS total FROM bank_accounts ${whereClause}`,
    params
  );
  const total = countResult.rows[0].total;

  const limitParam = params.length + 1;
  const offsetParam = params.length + 2;
  const result = await pool.query(
    `SELECT ${BANK_ACCOUNT_COLUMNS}
     FROM bank_accounts
     ${whereClause}
     ORDER BY bank_name ASC, id ASC
     LIMIT $${limitParam} OFFSET $${offsetParam}`,
    [...params, limit, (page - 1) * limit]
  );

  return {
    bankAccounts: result.rows.map(formatBankAccount),
    pagination: {
      page,
      limit,
      total,
      totalPages: Math.ceil(total / limit),
    },
  };
}

export async function getAdminBankAccountById(id) {
  const result = await pool.query(
    `SELECT ${BANK_ACCOUNT_COLUMNS}
     FROM bank_accounts
     WHERE id = $1`,
    [id]
  );
  return result.rows.length === 0 ? null : formatBankAccount(result.rows[0]);
}

export async function createAdminBankAccount(input, adminId, { ipAddress = null } = {}) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    const duplicate = await client.query(
      `SELECT id FROM bank_accounts
       WHERE lower(bank_name) = lower($1) AND lower(account_number) = lower($2)
       LIMIT 1`,
      [input.bankName, input.accountNumber]
    );
    if (duplicate.rows.length > 0) {
      throw createHttpError(409, 'A bank account with this bank name and account number already exists.');
    }

    const insertResult = await client.query(
      `INSERT INTO bank_accounts (
         bank_name, account_holder_name, account_number, instructions, is_active
       )
       VALUES ($1, $2, $3, $4, $5)
       RETURNING ${BANK_ACCOUNT_COLUMNS}`,
      [
        input.bankName,
        input.accountHolderName,
        input.accountNumber,
        input.instructions ?? null,
        input.isActive ?? true,
      ]
    );
    const bankAccount = insertResult.rows[0];

    await logAdminAction(client, {
      adminId,
      action: 'bank_account.create',
      entityType: 'bank_account',
      entityId: bankAccount.id,
      details: {
        bankName: bankAccount.bank_name,
        accountNumber: bankAccount.account_number,
        isActive: bankAccount.is_active,
      },
      ipAddress,
    });

    await client.query('COMMIT');
    return { bankAccount: formatBankAccount(bankAccount) };
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    if (err?.code === '23505') {
      throw createHttpError(409, 'A bank account with this bank name and account number already exists.');
    }
    throw err;
  } finally {
    client.release();
  }
}

export async function updateAdminBankAccount(id, updates, adminId, { ipAddress = null } = {}) {
  const keys = Object.keys(updates);
  if (keys.length === 0) {
    throw createHttpError(400, 'No bank account fields to update.');
  }

  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    const existingResult = await client.query(
      `SELECT ${BANK_ACCOUNT_COLUMNS}
       FROM bank_accounts
       WHERE id = $1
       FOR UPDATE`,
      [id]
    );
    if (existingResult.rows.length === 0) {
      throw createHttpError(404, 'Bank account not found.');
    }
    const existing = existingResult.rows[0];

    const nextBankName = updates.bankName !== undefined ? updates.bankName : existing.bank_name;
    const nextAccountNumber =
      updates.accountNumber !== undefined ? updates.accountNumber : existing.account_number;

    const duplicate = await client.query(
      `SELECT id FROM bank_accounts
       WHERE lower(bank_name) = lower($1)
         AND lower(account_number) = lower($2)
         AND id <> $3
       LIMIT 1`,
      [nextBankName, nextAccountNumber, id]
    );
    if (duplicate.rows.length > 0) {
      throw createHttpError(409, 'A bank account with this bank name and account number already exists.');
    }

    const assignments = [];
    const params = [];
    for (const key of keys) {
      params.push(updates[key]);
      assignments.push(`${FIELD_MAP[key]} = $${params.length}`);
    }
    params.push(id);

    const updateResult = await client.query(
      `UPDATE bank_accounts
       SET ${assignments.join(', ')}
       WHERE id = $${params.length}
       RETURNING ${BANK_ACCOUNT_COLUMNS}`,
      params
    );

    await logAdminAction(client, {
      adminId,
      action: 'bank_account.update',
      entityType: 'bank_account',
      entityId: id,
      details: { changedFields: keys },
      ipAddress,
    });

    await client.query('COMMIT');
    return { bankAccount: formatBankAccount(updateResult.rows[0]) };
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    if (err?.code === '23505') {
      throw createHttpError(409, 'A bank account with this bank name and account number already exists.');
    }
    throw err;
  } finally {
    client.release();
  }
}

export async function setAdminBankAccountStatus(id, isActive, adminId, { ipAddress = null } = {}) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    const existingResult = await client.query(
      `SELECT ${BANK_ACCOUNT_COLUMNS}
       FROM bank_accounts
       WHERE id = $1
       FOR UPDATE`,
      [id]
    );
    if (existingResult.rows.length === 0) {
      throw createHttpError(404, 'Bank account not found.');
    }
    const existing = existingResult.rows[0];

    if (existing.is_active === isActive) {
      await client.query('COMMIT');
      return { bankAccount: formatBankAccount(existing) };
    }

    const updateResult = await client.query(
      `UPDATE bank_accounts
       SET is_active = $2
       WHERE id = $1
       RETURNING ${BANK_ACCOUNT_COLUMNS}`,
      [id, isActive]
    );

    await logAdminAction(client, {
      adminId,
      action: isActive ? 'bank_account.activate' : 'bank_account.deactivate',
      entityType: 'bank_account',
      entityId: id,
      details: { isActive },
      ipAddress,
    });

    await client.query('COMMIT');
    return { bankAccount: formatBankAccount(updateResult.rows[0]) };
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}
