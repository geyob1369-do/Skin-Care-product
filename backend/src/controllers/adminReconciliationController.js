import { createHttpError } from '../utils/httpError.js';
import {
  normalizeRequiredText,
  parseId,
  parseIntegerQuery,
  requireObjectBody,
  singleQueryValue,
} from '../utils/validation.js';
import {
  getReconciliationIssueById,
  listReconciliationIssues,
  resolveReconciliationIssue,
} from '../services/adminReconciliationService.js';

export async function listReconciliationIssuesHandler(req, res) {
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

  const statusRaw = singleQueryValue(req.query.status, 'status');
  let status;
  if (statusRaw !== undefined && statusRaw.trim() !== '') {
    status = statusRaw.trim().toLowerCase();
    if (!['open', 'resolved'].includes(status)) {
      throw createHttpError(400, 'Query parameter "status" must be "open" or "resolved".');
    }
  }

  const result = await listReconciliationIssues({ page, limit, status });
  res.status(200).json(result);
}

export async function getReconciliationIssueHandler(req, res) {
  const id = parseId(req.params.id, 'reconciliation issue id');
  const issue = await getReconciliationIssueById(id);
  if (!issue) {
    return res.status(404).json({
      error: { status: 404, message: 'Reconciliation issue not found.' },
    });
  }
  return res.status(200).json({ issue });
}

export async function resolveReconciliationIssueHandler(req, res) {
  const id = parseId(req.params.id, 'reconciliation issue id');
  const body = requireObjectBody(req.body);
  if (Object.keys(body).some((key) => key !== 'resolutionNote')) {
    throw createHttpError(400, 'Only resolutionNote can be provided.');
  }
  const resolutionNote = normalizeRequiredText(body.resolutionNote, 'resolutionNote', {
    min: 2,
    max: 2000,
  });

  const result = await resolveReconciliationIssue(id, resolutionNote, req.admin.id, {
    ipAddress: req.ip,
  });
  res.status(200).json(result);
}
