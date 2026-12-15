import {
  MAX_INT32,
  parseId,
  requireInteger,
  requireObjectBody,
} from '../utils/validation.js';
import {
  addCartItem,
  clearCart,
  getCart,
  removeCartItem,
  updateCartItem,
} from '../services/cartService.js';

const MAX_ITEM_QUANTITY = 1000;

export async function getCartHandler(req, res) {
  const result = await getCart(req.customer.id);
  res.status(200).json(result);
}

export async function addItemHandler(req, res) {
  const body = requireObjectBody(req.body);
  const productId = requireInteger(body.productId, 'productId', {
    min: 1,
    max: MAX_INT32,
  });
  const quantity = requireInteger(body.quantity, 'quantity', {
    min: 1,
    max: MAX_ITEM_QUANTITY,
  });

  const result = await addCartItem(req.customer.id, { productId, quantity });
  res.status(result.created ? 201 : 200).json({ cart: result.cart });
}

export async function updateItemHandler(req, res) {
  const itemId = parseId(req.params.itemId, 'cart item id');
  const body = requireObjectBody(req.body);
  const quantity = requireInteger(body.quantity, 'quantity', {
    min: 1,
    max: MAX_ITEM_QUANTITY,
  });

  const result = await updateCartItem(req.customer.id, itemId, quantity);
  res.status(200).json(result);
}

export async function removeItemHandler(req, res) {
  const itemId = parseId(req.params.itemId, 'cart item id');
  const result = await removeCartItem(req.customer.id, itemId);
  res.status(200).json(result);
}

export async function clearCartHandler(req, res) {
  const result = await clearCart(req.customer.id);
  res.status(200).json(result);
}
