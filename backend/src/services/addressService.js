import { pool } from '../config/database.js';
import { createHttpError } from '../utils/httpError.js';

// Saved delivery addresses for one customer. Every query includes customer_id
// from the verified token, so a customer can never read or change another
// customer's address.

const MAX_ADDRESSES_PER_CUSTOMER = 20;

const ADDRESS_COLUMNS = `
  id,
  customer_id,
  label,
  recipient_name,
  phone,
  region,
  city,
  subcity,
  woreda,
  address,
  instructions,
  is_default,
  created_at,
  updated_at
`;

function formatAddress(row) {
  return {
    id: row.id,
    label: row.label ?? null,
    recipientName: row.recipient_name,
    phone: row.phone,
    region: row.region,
    city: row.city,
    subcity: row.subcity,
    woreda: row.woreda,
    address: row.address,
    instructions: row.instructions ?? null,
    isDefault: Boolean(row.is_default),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

async function fetchAddress(client, customerId, id) {
  const result = await client.query(
    `SELECT ${ADDRESS_COLUMNS}
     FROM customer_addresses
     WHERE id = $1 AND customer_id = $2`,
    [id, customerId]
  );
  return result.rows.length === 0 ? null : formatAddress(result.rows[0]);
}

export async function listAddresses(customerId) {
  const result = await pool.query(
    `SELECT ${ADDRESS_COLUMNS}
     FROM customer_addresses
     WHERE customer_id = $1
     ORDER BY is_default DESC, id DESC`,
    [customerId]
  );
  return { addresses: result.rows.map(formatAddress) };
}

export async function createAddress(customerId, input) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    // Serialize address writes for one customer.
    await client.query('SELECT id FROM customers WHERE id = $1 FOR UPDATE', [customerId]);
    const countResult = await client.query(
      'SELECT COUNT(*)::int AS total FROM customer_addresses WHERE customer_id = $1',
      [customerId]
    );
    if (countResult.rows[0].total >= MAX_ADDRESSES_PER_CUSTOMER) {
      throw createHttpError(
        409,
        `You can save up to ${MAX_ADDRESSES_PER_CUSTOMER} delivery addresses.`
      );
    }

    const hasDefaultResult = await client.query(
      `SELECT 1 FROM customer_addresses
       WHERE customer_id = $1 AND is_default = TRUE`,
      [customerId]
    );
    const makeDefault = input.isDefault === true || hasDefaultResult.rows.length === 0;

    if (makeDefault) {
      await client.query(
        'UPDATE customer_addresses SET is_default = FALSE WHERE customer_id = $1 AND is_default = TRUE',
        [customerId]
      );
    }

    const insertResult = await client.query(
      `INSERT INTO customer_addresses (
         customer_id, label, recipient_name, phone, region, city, subcity, woreda,
         address, instructions, is_default
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
       RETURNING ${ADDRESS_COLUMNS}`,
      [
        customerId,
        input.label ?? null,
        input.recipientName,
        input.phone,
        input.region,
        input.city,
        input.subcity,
        input.woreda,
        input.address,
        input.instructions ?? null,
        makeDefault,
      ]
    );

    await client.query('COMMIT');
    return { address: formatAddress(insertResult.rows[0]) };
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

export async function updateAddress(customerId, addressId, updates) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    const existingResult = await client.query(
      `SELECT ${ADDRESS_COLUMNS}
       FROM customer_addresses
       WHERE id = $1 AND customer_id = $2
       FOR UPDATE`,
      [addressId, customerId]
    );
    if (existingResult.rows.length === 0) {
      throw createHttpError(404, 'Address not found.');
    }

    const fieldMap = {
      label: 'label',
      recipientName: 'recipient_name',
      phone: 'phone',
      region: 'region',
      city: 'city',
      subcity: 'subcity',
      woreda: 'woreda',
      address: 'address',
      instructions: 'instructions',
    };

    const assignments = [];
    const params = [];
    for (const [key, column] of Object.entries(fieldMap)) {
      if (updates[key] !== undefined) {
        params.push(updates[key]);
        assignments.push(`${column} = $${params.length}`);
      }
    }

    if (updates.isDefault === true) {
      await client.query(
        `UPDATE customer_addresses
         SET is_default = FALSE
         WHERE customer_id = $1 AND is_default = TRUE AND id <> $2`,
        [customerId, addressId]
      );
      params.push(true);
      assignments.push(`is_default = $${params.length}`);
    }

    if (assignments.length > 0) {
      params.push(addressId, customerId);
      await client.query(
        `UPDATE customer_addresses
         SET ${assignments.join(', ')}
         WHERE id = $${params.length - 1} AND customer_id = $${params.length}`,
        params
      );
    }

    // Never leave a customer without a default address when addresses exist.
    if (updates.isDefault === false) {
      const defaultCheck = await client.query(
        'SELECT 1 FROM customer_addresses WHERE customer_id = $1 AND is_default = TRUE',
        [customerId]
      );
      if (defaultCheck.rows.length === 0) {
        await client.query(
          `UPDATE customer_addresses
           SET is_default = TRUE
           WHERE id = (
             SELECT id FROM customer_addresses
             WHERE customer_id = $1
             ORDER BY id DESC
             LIMIT 1
           )`,
          [customerId]
        );
      }
    }

    const address = await fetchAddress(client, customerId, addressId);
    await client.query('COMMIT');
    return { address };
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

export async function deleteAddress(customerId, addressId) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    const existingResult = await client.query(
      `SELECT id, is_default
       FROM customer_addresses
       WHERE id = $1 AND customer_id = $2
       FOR UPDATE`,
      [addressId, customerId]
    );
    if (existingResult.rows.length === 0) {
      throw createHttpError(404, 'Address not found.');
    }

    await client.query(
      'DELETE FROM customer_addresses WHERE id = $1 AND customer_id = $2',
      [addressId, customerId]
    );

    if (existingResult.rows[0].is_default) {
      await client.query(
        `UPDATE customer_addresses
         SET is_default = TRUE
         WHERE id = (
           SELECT id FROM customer_addresses
           WHERE customer_id = $1
           ORDER BY id DESC
           LIMIT 1
         )`,
        [customerId]
      );
    }

    await client.query('COMMIT');
    return { deleted: true, id: addressId };
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}
