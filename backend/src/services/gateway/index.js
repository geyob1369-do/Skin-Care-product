import { config } from '../../config/env.js';
import { chapaProvider } from './chapaProvider.js';

// Payment provider registry. Add other Ethiopian gateways here when their
// official API documentation is available and credentials are configured.
const providers = new Map([[chapaProvider.name, chapaProvider]]);

export function getPaymentProviderByName(name) {
  const key = String(name ?? '').trim().toLowerCase();
  return providers.get(key) ?? null;
}

// Returns the configured and ready online payment provider, or null when no
// provider is selected or credentials are missing. Callers must not fake a
// successful payment when this returns null.
export function getActivePaymentProvider() {
  const name = config.payments.gatewayProvider;
  if (!name) {
    return null;
  }
  const provider = providers.get(name);
  return provider && provider.isConfigured() ? provider : null;
}
