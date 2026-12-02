const {
  EC_TARGET_MIN,
  EC_TARGET_MAX,
  EC_CRITICAL_HIGH,
  PH_TARGET_MIN,
  PH_TARGET_MAX
} = require('./nutrientRules');

const isValidMetric = value =>
  value !== null &&
  value !== undefined &&
  Number.isFinite(Number(value));

const INCIDENT_RULES = [
  {
    code: 'HIGH_TEMPERATURE_WARNING',
    description: 'Nhiệt độ nhà kính vượt ngưỡng an toàn (>25°C).',
    priority: 'HIGH',
    condition: metrics => {
      if (!isValidMetric(metrics.temperature)) return null;
      return metrics.temperature > 25 && metrics.temperature <= 30;
    }
  },
  {
    code: 'LOW_TEMPERATURE_WARNING',
    description: 'Nhiệt độ nhà kính dưới ngưỡng an toàn (<18°C).',
    priority: 'HIGH',
    condition: metrics => {
      if (!isValidMetric(metrics.temperature)) return null;
      return metrics.temperature < 18;
    }
  },
  {
    code: 'HIGH_TEMPERATURE_CRITICAL',
    description: 'Nhiệt độ nhà kính ở mức nguy hiểm (>30°C).',
    priority: 'CRITICAL',
    condition: metrics => {
      if (!isValidMetric(metrics.temperature)) return null;
      return metrics.temperature > 30;
    }
  },
  {
    code: 'HIGH_AIR_HUMIDITY',
    description: 'Độ ẩm không khí vượt ngưỡng 80%.',
    priority: 'HIGH',
    condition: metrics => {
      if (!isValidMetric(metrics.airHumidity)) return null;
      return metrics.airHumidity > 80;
    }
  },
  {
    code: 'LOW_AIR_HUMIDITY',
    description: 'Độ ẩm không khí thấp hơn 50%.',
    priority: 'HIGH',
    condition: metrics => {
      if (!isValidMetric(metrics.airHumidity)) return null;
      return metrics.airHumidity < 50;
    }
  },
  {
    code: 'LOW_WATER_TANK',
    description: 'Mực nước bồn chứa ở mức nguy hiểm (<=15%).',
    priority: 'CRITICAL',
    condition: metrics => {
      if (!isValidMetric(metrics.waterTankLevel)) return null;
      return metrics.waterTankLevel <= 15;
    }
  },
  {
    code: 'LOW_NUTRIENT_EC',
    description: `EC dung dịch dinh dưỡng thấp hơn ngưỡng ${EC_TARGET_MIN} mS/cm.`,
    priority: 'HIGH',
    condition: metrics => {
      if (!isValidMetric(metrics.ecValue)) return null;
      return Number(metrics.ecValue) < EC_TARGET_MIN;
    }
  },
  {
    code: 'HIGH_NUTRIENT_EC',
    description: `EC dung dịch dinh dưỡng vượt ngưỡng ${EC_TARGET_MAX} mS/cm.`,
    priority: 'HIGH',
    condition: metrics => {
      if (!isValidMetric(metrics.ecValue)) return null;
      return Number(metrics.ecValue) > EC_TARGET_MAX && Number(metrics.ecValue) <= EC_CRITICAL_HIGH;
    }
  },
  {
    code: 'CRITICAL_NUTRIENT_EC',
    description: `EC dung dịch dinh dưỡng vượt ngưỡng nguy hiểm ${EC_CRITICAL_HIGH} mS/cm.`,
    priority: 'CRITICAL',
    condition: metrics => {
      if (!isValidMetric(metrics.ecValue)) return null;
      return Number(metrics.ecValue) > EC_CRITICAL_HIGH;
    }
  },
  {
    code: 'LOW_NUTRIENT_PH',
    description: `pH dung dịch dinh dưỡng thấp hơn ngưỡng ${PH_TARGET_MIN}.`,
    priority: 'HIGH',
    condition: metrics => {
      if (!isValidMetric(metrics.phValue)) return null;
      return Number(metrics.phValue) < PH_TARGET_MIN;
    }
  },
  {
    code: 'HIGH_NUTRIENT_PH',
    description: `pH dung dịch dinh dưỡng vượt ngưỡng ${PH_TARGET_MAX}.`,
    priority: 'HIGH',
    condition: metrics => {
      if (!isValidMetric(metrics.phValue)) return null;
      return Number(metrics.phValue) > PH_TARGET_MAX;
    }
  }
];

module.exports = { INCIDENT_RULES };
