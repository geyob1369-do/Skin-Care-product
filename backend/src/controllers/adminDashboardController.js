import { getAdminDashboardSummary } from '../services/adminDashboardService.js';

export async function getAdminDashboardSummaryHandler(req, res) {
  const result = await getAdminDashboardSummary();
  res.status(200).json(result);
}
