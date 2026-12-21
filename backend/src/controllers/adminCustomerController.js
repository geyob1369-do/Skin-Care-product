import {
  parseId,
  parseIntegerQuery,
  singleQueryValue,
} from '../utils/validation.js';
import {
  getAdminCustomerById,
  getAdminCustomerOrders,
  listAdminCustomers,
} from '../services/adminCustomerService.js';

export async function listAdminCustomersHandler(req, res) {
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
  const searchRaw = singleQueryValue(req.query.search, 'search');
  const search = searchRaw?.trim() || undefined;

  const result = await listAdminCustomers({ page, limit, search });
  res.status(200).json(result);
}

export async function getAdminCustomerHandler(req, res) {
  const id = parseId(req.params.id, 'customer id');
  const result = await getAdminCustomerById(id);
  if (!result) {
    return res.status(404).json({ error: { status: 404, message: 'Customer not found.' } });
  }
  return res.status(200).json(result);
}

export async function getAdminCustomerOrdersHandler(req, res) {
  const id = parseId(req.params.id, 'customer id');
  const result = await getAdminCustomerOrders(id);
  res.status(200).json(result);
}
