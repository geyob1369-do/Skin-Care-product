// Create an error that the existing error middleware turns into an HTTP reply.
export function createHttpError(status, message) {
  const err = new Error(message);
  err.status = status;
  return err;
}
