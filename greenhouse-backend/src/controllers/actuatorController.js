const {
  controlActuator,
  getZoneActuators
} = require('../services/greenhouseService');

const getZoneActuatorsHandler = async (req, res) => {
  const { zoneId } = req.params;
  const actuators = await getZoneActuators(zoneId);

  if (!actuators) {
    return res.status(404).json({
      success: false,
      code: 404,
      errorCode: 'ERR_ZONE_NOT_FOUND',
      message: `Không tìm thấy khu vực: ${zoneId}`,
      timestamp: new Date().toISOString()
    });
  }

  return res.status(200).json({
    success: true,
    code: 200,
    data: actuators,
    timestamp: new Date().toISOString()
  });
};

const controlActuatorHandler = async (req, res) => {
  const result = await controlActuator(req.body);

  if (!result.success) {
    return res.status(result.status).json({
      success: false,
      code: result.status,
      errorCode: result.errorCode,
      message: result.message,
      timestamp: new Date().toISOString()
    });
  }

  return res.status(200).json({
    success: true,
    code: 200,
    message: result.message,
    data: result.data,
    timestamp: new Date().toISOString()
  });
};

module.exports = {
  getZoneActuatorsHandler,
  controlActuatorHandler
};
