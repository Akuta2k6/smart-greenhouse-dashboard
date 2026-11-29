const test = require('node:test');
const assert = require('node:assert/strict');
const { evaluateZoneRules } = require('../src/rules/greenhouseRuleEngine');
const { validateActuatorCommand } = require('../src/rules/actuatorRules');
const systemState = require('../src/data/systemState');
const { INCIDENT_RULES } = require('../src/rules/incidentRules');

const telemetry = ecValue => ({
  metrics: {
    temperature: 23,
    airHumidity: 65,
    soilHumidity: 65,
    waterTankLevel: 80,
    ecValue,
    phValue: 6.0
  }
});

const actuatorStates = nutrientStatus => ({
  IRRIGATION_PUMP: 'OFF',
  VENTILATION_FAN: 'OFF',
  SHADE_NET: 'CLOSED',
  FOG_HEATER: 'OFF',
  NUTRIENT_VALVE: nutrientStatus
});

test('EC dưới 1.2 mS/cm mở van dinh dưỡng AUTO', () => {
  const decisions = evaluateZoneRules(telemetry(1.1), actuatorStates('OFF'));
  assert.deepEqual(
    decisions.find(item => item.actuatorType === 'NUTRIENT_VALVE'),
    {
      actuatorType: 'NUTRIENT_VALVE',
      action: 'TURN_ON',
      reason: 'EC dưới 1.2 mS/cm, mở van bổ sung dung dịch dinh dưỡng.',
      mode: 'AUTO'
    }
  );
});

test('EC đạt 1.4 mS/cm tắt van dinh dưỡng', () => {
  const decisions = evaluateZoneRules(telemetry(1.4), actuatorStates('ON'));
  assert.equal(
    decisions.find(item => item.actuatorType === 'NUTRIENT_VALVE')?.action,
    'TURN_OFF'
  );
});

test('EC trong vùng trễ 1.2 đến dưới 1.4 không đổi trạng thái van', () => {
  const decisions = evaluateZoneRules(telemetry(1.3), actuatorStates('OFF'));
  assert.equal(
    decisions.some(item => item.actuatorType === 'NUTRIENT_VALVE'),
    false
  );
});

test('EC trên 1.8 mS/cm buộc tắt van bằng FAILSAFE', () => {
  const decisions = evaluateZoneRules(telemetry(2.2), actuatorStates('ON'));
  const decision = decisions.find(item => item.actuatorType === 'NUTRIENT_VALVE');
  assert.equal(decision.action, 'TURN_OFF');
  assert.equal(decision.mode, 'FAILSAFE');
});

test('EC trên 3.0 mS/cm buộc khóa van bằng FAILSAFE', () => {
  const decisions = evaluateZoneRules(telemetry(3.2), actuatorStates('ON'));
  const decision = decisions.find(item => item.actuatorType === 'NUTRIENT_VALVE');
  assert.equal(decision.action, 'TURN_OFF');
  assert.match(decision.reason, /vượt 3.0 mS\/cm/);
  assert.equal(decision.mode, 'FAILSAFE');
});

test('Không tự mở van khi EC bị thiếu', () => {
  const decisions = evaluateZoneRules(telemetry(null), actuatorStates('OFF'));
  assert.equal(
    decisions.some(item => item.actuatorType === 'NUTRIENT_VALVE'),
    false
  );
});

test('Chặn mở van thủ công khi EC vượt 1.8 mS/cm', () => {
  const zone = systemState.zones['ZONE-STRAWBERRY-01'];
  const originalMetrics = { ...zone.metrics };

  try {
    zone.metrics.ecValue = 2.0;
    const result = validateActuatorCommand(systemState, {
      zoneId: 'ZONE-STRAWBERRY-01',
      actuatorType: 'NUTRIENT_VALVE',
      action: 'TURN_ON'
    });

    assert.equal(result.valid, false);
    assert.equal(result.errorCode, 'ERR_EC_TOO_HIGH');
  } finally {
    zone.metrics = originalMetrics;
  }
});

test('Cho phép mở van thủ công khi EC nằm trong vùng an toàn', () => {
  const zone = systemState.zones['ZONE-STRAWBERRY-01'];
  const originalMetrics = { ...zone.metrics };

  try {
    zone.metrics.ecValue = 1.1;
    const result = validateActuatorCommand(systemState, {
      zoneId: 'ZONE-STRAWBERRY-01',
      actuatorType: 'NUTRIENT_VALVE',
      action: 'TURN_ON'
    });

    assert.equal(result.valid, true);
  } finally {
    zone.metrics = originalMetrics;
  }
});


test('EC thấp tạo Incident HIGH', () => {
  const rule = INCIDENT_RULES.find(item => item.code === 'LOW_NUTRIENT_EC');
  assert.equal(rule.condition({ ecValue: 1.1 }), true);
  assert.equal(rule.priority, 'HIGH');
});

test('EC cao trong vùng cảnh báo tạo Incident HIGH', () => {
  const rule = INCIDENT_RULES.find(item => item.code === 'HIGH_NUTRIENT_EC');
  assert.equal(rule.condition({ ecValue: 2.2 }), true);
  assert.equal(rule.condition({ ecValue: 3.2 }), false);
});

test('EC trên 3.0 mS/cm tạo Incident CRITICAL', () => {
  const rule = INCIDENT_RULES.find(item => item.code === 'CRITICAL_NUTRIENT_EC');
  assert.equal(rule.condition({ ecValue: 3.2 }), true);
  assert.equal(rule.priority, 'CRITICAL');
});

test('pH thấp và cao tạo Incident HIGH', () => {
  const lowRule = INCIDENT_RULES.find(item => item.code === 'LOW_NUTRIENT_PH');
  const highRule = INCIDENT_RULES.find(item => item.code === 'HIGH_NUTRIENT_PH');

  assert.equal(lowRule.condition({ phValue: 5.4 }), true);
  assert.equal(highRule.condition({ phValue: 6.8 }), true);
  assert.equal(lowRule.priority, 'HIGH');
  assert.equal(highRule.priority, 'HIGH');
});

test('Metric EC/pH không hợp lệ không xác nhận Incident đã phục hồi', () => {
  const ecRule = INCIDENT_RULES.find(item => item.code === 'LOW_NUTRIENT_EC');
  const phRule = INCIDENT_RULES.find(item => item.code === 'LOW_NUTRIENT_PH');

  assert.equal(ecRule.condition({ ecValue: null }), null);
  assert.equal(phRule.condition({ phValue: undefined }), null);
});
