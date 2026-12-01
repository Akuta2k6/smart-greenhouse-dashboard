const TELEMETRY_LIMITS = {
  temperature: { min: -20, max: 80 },
  airHumidity: { min: 0, max: 100 },
  soilHumidity: { min: 0, max: 100 },
  waterTankLevel: { min: 0, max: 100 },
  lightLux: { min: 0, max: 200000 },
  ecValue: { min: 0, max: 20 },
  phValue: { min: 0, max: 14 }
};

const isFiniteNumber = (value) =>
  typeof value === 'number' && Number.isFinite(value);

const validateTelemetryPayload = (payload) => {
  if (!payload || typeof payload !== 'object') {
    return {
      valid: false,
      status: 400,
      errorCode: 'ERR_INVALID_REQUEST',
      message: 'Payload telemetry không hợp lệ.'
    };
  }

  const { deviceCode, recordedAt } = payload;

  if (!deviceCode || typeof deviceCode !== 'string') {
    return {
      valid: false,
      status: 400,
      errorCode: 'ERR_INVALID_DEVICE_CODE',
      message: 'Thiếu mã thiết bị (deviceCode).'
    };
  }

  if (recordedAt !== undefined && Number.isNaN(Date.parse(recordedAt))) {
    return {
      valid: false,
      status: 422,
      errorCode: 'ERR_INVALID_TIMESTAMP',
      message: 'recordedAt phải là chuỗi thời gian ISO-8601 hợp lệ.'
    };
  }

  const requiredMetrics = ['temperature', 'airHumidity', 'soilHumidity'];
  for (const field of requiredMetrics) {
    if (!isFiniteNumber(payload[field])) {
      return {
        valid: false,
        status: 422,
        errorCode: 'ERR_MISSING_OR_INVALID_METRIC',
        message: `Trường ${field} phải là một số hợp lệ.`
      };
    }
  }

  for (const [field, { min, max }] of Object.entries(TELEMETRY_LIMITS)) {
    const value = payload[field];
    if (value === undefined || value === null) continue;

    if (!isFiniteNumber(value) || value < min || value > max) {
      return {
        valid: false,
        status: 422,
        errorCode: 'ERR_TELEMETRY_OUT_OF_RANGE',
        message: `Giá trị ${field}=${value} nằm ngoài dải đo hợp lệ [${min}, ${max}].`
      };
    }
  }

  return { valid: true };
};

module.exports = {
  TELEMETRY_LIMITS,
  validateTelemetryPayload
};

