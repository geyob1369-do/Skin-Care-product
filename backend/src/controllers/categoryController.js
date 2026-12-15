import { listCategories } from '../services/categoryService.js';

export async function getCategories(req, res) {
  const categories = await listCategories();
  res.status(200).json({ categories });
}
