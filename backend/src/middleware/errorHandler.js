// eslint-disable-next-line no-unused-vars
export function errorHandler(err, req, res, next) {
  // File upload errors from multer (for example an oversized receipt).
  if (err?.name === 'MulterError') {
    const status = err.code === 'LIMIT_FILE_SIZE' ? 413 : 400;
    let message = 'Invalid file upload.';
    if (err.code === 'LIMIT_FILE_SIZE') {
      message =
        err.field === 'receipt' || !err.field
          ? 'Receipt file is too large. Maximum size is 5 MB.'
          : 'Image file is too large. Maximum size is 5 MB.';
    } else if (err.code === 'LIMIT_UNEXPECTED_FILE') {
      message =
        err.field === 'image' || String(err.field || '').includes('image')
          ? 'Unexpected file field. Use the "image" field.'
          : 'Unexpected file field. Use the "receipt" field.';
    } else if (err.code === 'LIMIT_FILE_COUNT') {
      message = 'Only one file is allowed.';
    }
    return res.status(status).json({
      error: { status, message },
    });
  }

  if (err?.type === 'entity.parse.failed') {
    return res.status(400).json({
      error: {
        status: 400,
        message: 'Invalid JSON body.',
      },
    });
  }

  const status = Number.isInteger(err?.status) ? err.status : 500;
  // Unexpected server failures keep the generic message and are logged.
  // Deliberate application errors (createHttpError) keep their safe message.
  const isServerError = status >= 500 && err?.isHttpError !== true;

  if (isServerError) {
    console.error(err);
  }

  return res.status(status).json({
    error: {
      status,
      message: isServerError ? 'Internal server error.' : err.message,
      ...(!isServerError && typeof err?.code === 'string' && /^[A-Z][A-Z0-9_]{2,60}$/.test(err.code)
        ? { code: err.code }
        : {}),
    },
  });
}
