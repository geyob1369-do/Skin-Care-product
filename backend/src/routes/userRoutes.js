import { Router } from 'express';
import { getMe, updateMe } from '../controllers/profileController.js';
import {
  createAddressHandler,
  deleteAddressHandler,
  listAddressesHandler,
  updateAddressHandler,
} from '../controllers/addressController.js';
import { requireAuth } from '../middleware/auth.js';

const router = Router();

router.get('/me', requireAuth, getMe);
router.patch('/me', requireAuth, updateMe);

// Saved delivery addresses. The customer id always comes from the token.
router.get('/me/addresses', requireAuth, listAddressesHandler);
router.post('/me/addresses', requireAuth, createAddressHandler);
router.patch('/me/addresses/:addressId', requireAuth, updateAddressHandler);
router.delete('/me/addresses/:addressId', requireAuth, deleteAddressHandler);

export default router;
