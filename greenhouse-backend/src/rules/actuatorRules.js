
const { EC_TARGET_MAX } = require('./nutrientRules');

const ALLOWED_ACTIONS = ['TURN_ON', 'TURN_OFF'];

const ALLOWED_ACTUATORS = [
  'IRRIGATION_PUMP',
  'VENTILATION_FAN',
  'SHADE_NET',
  'FOG_HEATER',
  'NUTRIENT_VALVE'
];

const validateActuatorCommand = (systemState, payload) => {
  const { zoneId, actuatorType, action } = payload || {};

  if (!zoneId || !actuatorType || !action) {
    return {
      valid: false,
      status: 400,
      errorCode: 'ERR_INVALID_REQUEST',
      message: 'Vui lòng cung cấp zoneId, actuatorType và action.'
    };
  }

  const zone = systemState.zones[zoneId];

  if (!zone) {
    return {
      valid: false,
      status: 404,
      errorCode: 'ERR_ZONE_NOT_FOUND',
      message: `Không tìm thấy khu vực: ${zoneId}.`
    };
  }

  if (
    !ALLOWED_ACTUATORS.includes(actuatorType) ||
    !Object.hasOwn(zone.actuatorsState, actuatorType)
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

  if (actuatorType === 'NUTRIENT_VALVE' && action === 'TURN_ON') {
    const ecValue = zone.metrics.ecValue;

    if (ecValue === null || ecValue === undefined || !Number.isFinite(Number(ecValue))) {
      return {
        valid: false,
        status: 503,
        errorCode: 'ERR_EC_DATA_UNAVAILABLE',
        message: 'Chưa có dữ liệu EC hợp lệ. Không thể mở van dinh dưỡng an toàn.'
      };
    }

    if (Number(ecValue) > EC_TARGET_MAX) {
      return {
        valid: false,
        status: 400,
        errorCode: 'ERR_EC_TOO_HIGH',
        message: `Không thể mở van dinh dưỡng do EC hiện tại là ${Number(ecValue).toFixed(3)} mS/cm (> ${EC_TARGET_MAX} mS/cm).`
      };
    }
  }

  if (
    actuatorType === 'IRRIGATION_PUMP' &&
    action === 'TURN_ON'
  ) {
    if (
      systemState.waterTankLevel === null ||
      !Number.isFinite(systemState.waterTankLevel)
    ) {
      return {
        valid: false,
        status: 503,
        errorCode: 'ERR_WATER_TANK_DATA_UNAVAILABLE',
        message: 'Chưa có dữ liệu mức nước bồn. Không thể bật bơm an toàn.'
      };
    }

    if (systemState.waterTankLevel < 15.0) {
      return {
        valid: false,
        status: 400,
        errorCode: 'ERR_WATER_TANK_DEPLETED',
        message: `Không thể bật bơm do mức nước bồn hiện tại là ${systemState.waterTankLevel}% (< 15.0%).`
      };
    }
  }

  return { valid: true };
};

module.exports = {
  validateActuatorCommand
};
