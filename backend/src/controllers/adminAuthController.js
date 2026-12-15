import { createHttpError } from '../utils/httpError.js';
import { parseId, requireBoolean, requireObjectBody } from '../utils/validation.js';
import {
  clearAdminLoginFailures,
  recordAdminLoginFailure,
} from '../middleware/adminLoginRateLimit.js';
import {
  findAdminById,
  listAdmins,
  loginAdmin,
  setAdminActiveStatus,
} from '../services/adminAuthService.js';

export async function adminLogin(req, res) {
  try {
    const result = await loginAdmin(req.body, { ipAddress: req.ip });
    clearAdminLoginFailures(req);
    return res.status(200).json(result);
  } catch (err) {
    if (err?.status === 401 || err?.status === 403) {
      recordAdminLoginFailure(req);
    }
    throw err;
  }
}

export async function getAdminMe(req, res) {
  const admin = await findAdminById(req.admin.id);
  if (!admin) {
    return res.status(401).json({
      error: { status: 401, message: 'Admin authentication required.' },
    });
  }
  return res.status(200).json({ admin });
}

export async function listAdminsHandler(req, res) {
  const result = await listAdmins();
  res.status(200).json(result);
}

export async function setAdminStatusHandler(req, res) {
  const adminId = parseId(req.params.id, 'admin id');
  const body = requireObjectBody(req.body);
  if (Object.keys(body).some((key) => key !== 'isActive')) {
    throw createHttpError(400, 'Only isActive can be updated.');
  }
  const isActive = requireBoolean(body.isActive, 'isActive');
  const result = await setAdminActiveStatus(adminId, isActive, req.admin.id, {
    ipAddress: req.ip,
  });
  res.status(200).json(result);
}
