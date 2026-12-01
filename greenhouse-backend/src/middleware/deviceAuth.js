const getExpectedDeviceToken = () =>
  process.env.DEVICE_API_TOKEN || 'dev-device-token';

const extractToken = (req) => {
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    return authHeader.slice('Bearer '.length).trim();
  }

  const headerToken = req.headers['x-device-token'];
  return typeof headerToken === 'string' ? headerToken.trim() : null;
};

const deviceAuth = (req, res, next) => {
  const token = extractToken(req);

  if (!token || token !== getExpectedDeviceToken()) {
    return res.status(401).json({
      success: false,
      code: 401,
      errorCode: 'ERR_UNAUTHORIZED_DEVICE',
      message: 'Device token không hợp lệ hoặc bị thiếu.',
      timestamp: new Date().toISOString()
    });
  }

  return next();
};

module.exports = deviceAuth;

