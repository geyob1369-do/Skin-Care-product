// eslint-disable-next-line no-unused-vars
export function errorHandler(err, req, res, next) {
  if (err?.type === 'entity.parse.failed') {
    return res.status(400).json({
      error: {
        status: 400,
        message: 'Invalid JSON body.',
      },
    });
  }

  const status = Number.isInteger(err?.status) ? err.status : 500;
  const isServerError = status >= 500;

  if (isServerError) {
    console.error(err);
  }

  return res.status(status).json({
    error: {
      status,
      message: isServerError ? 'Internal server error.' : err.message,
    },
  });
}
