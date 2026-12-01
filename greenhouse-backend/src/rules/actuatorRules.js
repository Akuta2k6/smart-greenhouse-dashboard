const ALLOWED_ACTIONS = ['TURN_ON', 'TURN_OFF'];

const ALLOWED_ACTUATORS = [
  'IRRIGATION_PUMP',
  'VENTILATION_FAN',
  'SHADE_NET'
];

const TANK_LEVEL_MIN_PERCENT = 15.0;

/**
 * Validate an actuator control command against zone existence,
 * supported actuator types, allowed actions, and water tank failsafe.
 */
const validateActuatorCommand = ({
  zoneExists,
  waterTankLevel,
  supportedActuators = ALLOWED_ACTUATORS,
  payload
}) => {
  const { zoneId, actuatorType, action } = payload || {};

  if (!zoneId || !actuatorType || !action) {
    return {
      valid: false,
      status: 400,
      errorCode: 'ERR_INVALID_REQUEST',
      message: 'Vui lòng cung cấp zoneId, actuatorType và action.'
    };
  }

  if (!zoneExists) {
    return {
      valid: false,
      status: 404,
      errorCode: 'ERR_ZONE_NOT_FOUND',
      message: `Không tìm thấy khu vực: ${zoneId}.`
    };
  }

  if (
    !ALLOWED_ACTUATORS.includes(actuatorType) ||
    !supportedActuators.includes(actuatorType)
  ) {
    return {
      valid: false,
      status: 400,
      errorCode: 'ERR_INVALID_ACTUATOR',
      message: `Thiết bị ${actuatorType} không được hỗ trợ tại khu vực này.`
    };
  }

  if (!ALLOWED_ACTIONS.includes(action)) {
    return {
      valid: false,
      status: 400,
      errorCode: 'ERR_INVALID_ACTION',
      message: 'Hành động chỉ được phép là TURN_ON hoặc TURN_OFF.'
    };
  }

  if (actuatorType === 'IRRIGATION_PUMP' && action === 'TURN_ON') {
    if (typeof waterTankLevel !== 'number' || !Number.isFinite(waterTankLevel)) {
      return {
        valid: false,
        status: 400,
        errorCode: 'ERR_WATER_TANK_UNKNOWN',
        message: 'Không thể bật bơm do chưa xác định được mực nước bồn chứa.'
      };
    }

    if (waterTankLevel < TANK_LEVEL_MIN_PERCENT) {
      return {
        valid: false,
        status: 400,
        errorCode: 'ERR_WATER_TANK_DEPLETED',
        message: `Không thể bật bơm do mức nước bồn hiện tại là ${waterTankLevel}% (< ${TANK_LEVEL_MIN_PERCENT}%).`
      };
    }
  }

  return { valid: true };
};

module.exports = {
  ALLOWED_ACTUATORS,
  ALLOWED_ACTIONS,
  TANK_LEVEL_MIN_PERCENT,
  validateActuatorCommand
};
