const {
  EC_DOSING_START,
  EC_DOSING_STOP,
  EC_TARGET_MAX,
  EC_CRITICAL_HIGH
} = require('./nutrientRules');

const evaluateZoneRules = (telemetry, actuatorStates) => {
  const {
    temperature,
    airHumidity,
    soilHumidity,
    waterTankLevel,
    ecValue
  } = telemetry.metrics;
  const decisions = [];

  const addDecision = (actuatorType, action, reason, mode = 'AUTO') => {
    decisions.push({ actuatorType, action, reason, mode });
  };

  if (waterTankLevel !== null && waterTankLevel <= 15) {
    if (actuatorStates.IRRIGATION_PUMP === 'ON') {
      addDecision('IRRIGATION_PUMP', 'TURN_OFF', 'Mực nước bồn <= 15%, kích hoạt FAILSAFE.', 'FAILSAFE');
    }
  } else if (soilHumidity !== null) {
    if (soilHumidity >= 80 && actuatorStates.IRRIGATION_PUMP === 'ON') {
      addDecision('IRRIGATION_PUMP', 'TURN_OFF', 'Độ ẩm đất đạt 80%, kết thúc tưới sớm.');
    } else if (
      soilHumidity < 60 &&
      waterTankLevel !== null &&
      waterTankLevel > 15 &&
      actuatorStates.IRRIGATION_PUMP !== 'ON'
    ) {
      addDecision('IRRIGATION_PUMP', 'TURN_ON', 'Độ ẩm đất dưới 60% và bồn nước trên 15%.');
    }
  }

  if (temperature !== null && airHumidity !== null) {
    const ventilationRequired = temperature > 30 || airHumidity > 80;
    const ventilationCanStop = temperature <= 25 && airHumidity <= 75;

    if (ventilationRequired && actuatorStates.VENTILATION_FAN !== 'ON') {
      addDecision('VENTILATION_FAN', 'TURN_ON', 'Nhiệt độ > 30°C hoặc độ ẩm không khí > 80%.');
    } else if (ventilationCanStop && actuatorStates.VENTILATION_FAN === 'ON') {
      addDecision('VENTILATION_FAN', 'TURN_OFF', 'Nhiệt độ <= 25°C và độ ẩm không khí <= 75%.');
    }
  }

  if (ecValue !== null && Number.isFinite(Number(ecValue))) {
    const ec = Number(ecValue);
    const nutrientValveOn = actuatorStates.NUTRIENT_VALVE === 'ON';

    if (ec > EC_TARGET_MAX && nutrientValveOn) {
      addDecision(
        'NUTRIENT_VALVE',
        'TURN_OFF',
        ec > EC_CRITICAL_HIGH
          ? 'EC vượt 3.0 mS/cm, khóa van dinh dưỡng do nguy cơ châm phân quá liều.'
          : 'EC vượt 1.8 mS/cm, dừng châm dinh dưỡng để bảo vệ cây.',
        'FAILSAFE'
      );
    } else if (ec >= EC_DOSING_STOP && nutrientValveOn) {
      addDecision(
        'NUTRIENT_VALVE',
        'TURN_OFF',
        'EC đạt ngưỡng dừng châm 1.4 mS/cm.'
      );
    } else if (ec < EC_DOSING_START && !nutrientValveOn) {
      addDecision(
        'NUTRIENT_VALVE',
        'TURN_ON',
        'EC dưới 1.2 mS/cm, mở van bổ sung dung dịch dinh dưỡng.'
      );
    }
  }

  if (temperature !== null) {
    if (temperature > 30 && actuatorStates.SHADE_NET !== 'OPEN') {
      addDecision('SHADE_NET', 'TURN_ON', 'Nhiệt độ > 30°C, mở lưới che.');
    } else if (temperature <= 25 && actuatorStates.SHADE_NET !== 'CLOSED') {
      addDecision('SHADE_NET', 'TURN_OFF', 'Nhiệt độ <= 25°C, đóng lưới che.');
    }

    if (temperature < 18 && actuatorStates.FOG_HEATER !== 'ON') {
      addDecision('FOG_HEATER', 'TURN_ON', 'Nhiệt độ < 18°C, bật thiết bị sưởi.');
    } else if (
      (temperature >= 20 || temperature > 30) &&
      actuatorStates.FOG_HEATER === 'ON'
    ) {
      addDecision('FOG_HEATER', 'TURN_OFF', 'Nhiệt độ >= 20°C hoặc vượt ngưỡng an toàn.');
    }
  }

  return decisions;
};

module.exports = {
  evaluateZoneRules
};
