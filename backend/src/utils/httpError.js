// Create an error that the existing error middleware turns into an HTTP reply.
// Errors created here are deliberate application errors: their messages are
// safe to show to clients, even when the status is 5xx (for example 502 from a
// payment provider). Unexpected errors keep the generic server error reply.
export function createHttpError(status, message, code) {
  const err = new Error(message);
  err.status = status;
  err.isHttpError = true;
  if (code) {
    err.code = code;
  }
  return err;
}
