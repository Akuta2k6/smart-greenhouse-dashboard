const PUMP_PULSE_SECONDS = 120;
const PUMP_COOLDOWN_SECONDS = 15 * 60;
const PUMP_MAX_RUN_SECONDS = 180;
const TANK_LEVEL_MIN_PERCENT = 15.0;
const AIR_HUMIDITY_FAN_ON_PERCENT = 80.0;
const FAN_OFF_HYSTERESIS_PERCENT = 5.0;
const FAN_OFF_HYSTERESIS_CELSIUS = 1.0;
const SOIL_ALERT_MAX_PERCENT = 75.0;
const NODE_OFFLINE_SECONDS = 60;
const OVERRIDE_TIMEOUT_SECONDS = 30 * 60;
const ALERT_DEDUP_MINUTES = 10;

const isPumpInCooldown = (lastStoppedAt, nowMs = Date.now()) => {
  if (!lastStoppedAt) return false;
  const elapsedSeconds = (nowMs - new Date(lastStoppedAt).getTime()) / 1000;
  return elapsedSeconds < PUMP_COOLDOWN_SECONDS;
};

const evaluateZoneStatus = ({ metrics, thresholds }) => {
  const tempCritical = thresholds?.tempCriticalHigh ?? 30.0;
  const tempMax = thresholds?.tempOptimalMax ?? 25.0;
  const soilMin = thresholds?.soilHumidMin ?? 60.0;
  const soilMax = thresholds?.soilHumidMax ?? SOIL_ALERT_MAX_PERCENT;

  if (
    metrics.temperature > tempCritical ||
    (metrics.waterTankLevel !== null &&
      metrics.waterTankLevel !== undefined &&
      metrics.waterTankLevel < TANK_LEVEL_MIN_PERCENT)
  ) {
    return 'CRITICAL';
  }

  if (
    metrics.temperature > tempMax ||
    metrics.soilHumidity < soilMin ||
    metrics.soilHumidity > soilMax ||
    metrics.airHumidity > AIR_HUMIDITY_FAN_ON_PERCENT
  ) {
    return 'WARNING';
  }

  return 'OPTIMAL';
};

/**
 * Pure Rule Engine evaluation for incoming telemetry.
 * Computes zone status, automatic actuator commands (with pulse + cooldown + hysteresis),
 * and alerts to raise without performing any I/O.
 */
const evaluateTelemetryRules = ({
  metrics,
  thresholds = {},
  pumpState = { isRunning: false, lastStoppedAt: null, isManualOverride: false },
  fanState = { isOn: false, isManualOverride: false },
  shadeState = { isOn: false, isManualOverride: false },
  nowMs = Date.now()
}) => {
  const tempMax = thresholds.tempOptimalMax ?? 25.0;
  const tempCritical = thresholds.tempCriticalHigh ?? 30.0;
  const soilMin = thresholds.soilHumidMin ?? 60.0;
  const soilMax = thresholds.soilHumidMax ?? SOIL_ALERT_MAX_PERCENT;

  const commandsToIssue = [];
  const alertsToRaise = [];

  // 1. Pulse irrigation with cooldown & early shutoff
  if (!pumpState.isManualOverride) {
    if (pumpState.isRunning && metrics.soilHumidity >= soilMax) {
      commandsToIssue.push({
        actuatorType: 'IRRIGATION_PUMP',
        action: 'TURN_OFF',
        durationSeconds: null,
        reason: 'SOIL_HUMIDITY_HIGH'
      });
    } else if (
      !pumpState.isRunning &&
      !isPumpInCooldown(pumpState.lastStoppedAt, nowMs) &&
      metrics.soilHumidity < soilMin &&
      metrics.waterTankLevel !== null &&
      metrics.waterTankLevel !== undefined &&
      metrics.waterTankLevel >= TANK_LEVEL_MIN_PERCENT
    ) {
      commandsToIssue.push({
        actuatorType: 'IRRIGATION_PUMP',
        action: 'TURN_ON',
        durationSeconds: PUMP_PULSE_SECONDS,
        reason: 'AUTO_PULSE_IRRIGATION'
      });
    }
  }

  // 2. Ventilation fan with hysteresis
  if (!fanState.isManualOverride) {
    const shouldTurnFanOn =
      metrics.airHumidity > AIR_HUMIDITY_FAN_ON_PERCENT ||
      metrics.temperature > tempMax;
    const shouldTurnFanOff =
      metrics.airHumidity <= AIR_HUMIDITY_FAN_ON_PERCENT - FAN_OFF_HYSTERESIS_PERCENT &&
      metrics.temperature <= tempMax - FAN_OFF_HYSTERESIS_CELSIUS;

    if (shouldTurnFanOn && !fanState.isOn) {
      commandsToIssue.push({
        actuatorType: 'VENTILATION_FAN',
        action: 'TURN_ON',
        durationSeconds: null,
        reason: 'AUTO_VENTILATION'
      });
    } else if (shouldTurnFanOff && fanState.isOn) {
      commandsToIssue.push({
        actuatorType: 'VENTILATION_FAN',
        action: 'TURN_OFF',
        durationSeconds: null,
        reason: 'AUTO_VENTILATION_HYSTERESIS'
      });
    }
  }

  // 3. Shade net with hysteresis
  if (!shadeState.isManualOverride) {
    if (metrics.temperature > tempCritical && !shadeState.isOn) {
      commandsToIssue.push({
        actuatorType: 'SHADE_NET',
        action: 'TURN_ON',
        durationSeconds: null,
        reason: 'AUTO_SHADE_PROTECTION'
      });
    } else if (
      metrics.temperature <= tempCritical - FAN_OFF_HYSTERESIS_CELSIUS &&
      shadeState.isOn
    ) {
      commandsToIssue.push({
        actuatorType: 'SHADE_NET',
        action: 'TURN_OFF',
        durationSeconds: null,
        reason: 'AUTO_SHADE_HYSTERESIS'
      });
    }
  }

  // 4. Alerts
  if (
    metrics.waterTankLevel !== null &&
    metrics.waterTankLevel !== undefined &&
    metrics.waterTankLevel < TANK_LEVEL_MIN_PERCENT
  ) {
    alertsToRaise.push({
      code: 'ERR_WATER_TANK_DEPLETED',
      priority: 'CRITICAL',
      description: `[ERR_WATER_TANK_DEPLETED] Mức nước bồn chứa thấp (${metrics.waterTankLevel}% < ${TANK_LEVEL_MIN_PERCENT}%). Bơm tưới đã bị khóa.`
    });
  }

  if (metrics.temperature > tempCritical) {
    alertsToRaise.push({
      code: 'ERR_TEMP_CRITICAL_HIGH',
      priority: 'CRITICAL',
      description: `[ERR_TEMP_CRITICAL_HIGH] Nhiệt độ vượt ngưỡng nguy hiểm (${metrics.temperature}°C > ${tempCritical}°C).`
    });
  }

  if (metrics.soilHumidity > soilMax) {
    alertsToRaise.push({
      code: 'ERR_ROOT_ROT_RISK',
      priority: 'HIGH',
      description: `[ERR_ROOT_ROT_RISK] Độ ẩm giá thể quá cao (${metrics.soilHumidity}% > ${soilMax}%), nguy cơ úng rễ.`
    });
  }

  if (metrics.airHumidity > AIR_HUMIDITY_FAN_ON_PERCENT) {
    alertsToRaise.push({
      code: 'ERR_FUNGUS_RISK',
      priority: 'MEDIUM',
      description: `[ERR_FUNGUS_RISK] Độ ẩm không khí cao (${metrics.airHumidity}% > ${AIR_HUMIDITY_FAN_ON_PERCENT}%), nguy cơ nấm Botrytis.`
    });
  }

  return {
    zoneStatus: evaluateZoneStatus({ metrics, thresholds }),
    commandsToIssue,
    alertsToRaise
  };
};

module.exports = {
  PUMP_PULSE_SECONDS,
  PUMP_COOLDOWN_SECONDS,
  PUMP_MAX_RUN_SECONDS,
  TANK_LEVEL_MIN_PERCENT,
  AIR_HUMIDITY_FAN_ON_PERCENT,
  FAN_OFF_HYSTERESIS_PERCENT,
  FAN_OFF_HYSTERESIS_CELSIUS,
  SOIL_ALERT_MAX_PERCENT,
  NODE_OFFLINE_SECONDS,
  OVERRIDE_TIMEOUT_SECONDS,
  ALERT_DEDUP_MINUTES,
  isPumpInCooldown,
  evaluateZoneStatus,
  evaluateTelemetryRules
};

