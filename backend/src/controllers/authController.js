import { loginCustomer, registerCustomer } from '../services/authService.js';

export async function register(req, res) {
  const result = await registerCustomer(req.body);
  res.status(201).json(result);
}

export async function login(req, res) {
  const result = await loginCustomer(req.body);
  res.status(200).json(result);
}
