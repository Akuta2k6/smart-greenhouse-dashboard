const {
  getLatestTelemetry,
  getTelemetryHistory,
  getZoneThresholds,
  updateZoneThresholds,
  getIncidents,
  resolveIncident,
  ingestTelemetry
} = require('../services/greenhouseService');

const getTelemetryLatest = async (req, res) => {
  const { zoneId } = req.params;
  const zoneData = await getLatestTelemetry(zoneId);

  if (!zoneData) {
    return res.status(404).json({
      success: false,
      code: 404,
      errorCode: 'ERR_ZONE_OR_TELEMETRY_NOT_FOUND',
      message: `Không tìm thấy dữ liệu telemetry cho khu vực: ${zoneId}`,
      timestamp: new Date().toISOString()
    });
  }

  return res.status(200).json({
    success: true,
    code: 200,
    data: zoneData,
    timestamp: new Date().toISOString()
  });
};

const getTelemetryHistoryHandler = async (req, res) => {
  const { zoneId } = req.params;
  const { limit } = req.query;
  const history = await getTelemetryHistory(zoneId, limit);

  if (!history) {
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
    data: history,
    timestamp: new Date().toISOString()
  });
};

const getZoneThresholdsHandler = async (req, res) => {
  const { zoneId } = req.params;
  const thresholds = await getZoneThresholds(zoneId);

  if (!thresholds) {
    return res.status(404).json({
      success: false,
      code: 404,
      errorCode: 'ERR_ZONE_NOT_FOUND',
      message: `Không tìm thấy ngưỡng cho khu vực: ${zoneId}`,
      timestamp: new Date().toISOString()
    });
  }

  return res.status(200).json({
    success: true,
    code: 200,
    data: thresholds,
    timestamp: new Date().toISOString()
  });
};

const updateZoneThresholdsHandler = async (req, res) => {
  const { zoneId } = req.params;
  const result = await updateZoneThresholds(zoneId, req.body);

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
    message: 'Đã cập nhật ngưỡng khu vực thành công.',
    data: result.data,
    timestamp: new Date().toISOString()
  });
};

const getIncidentsHandler = async (req, res) => {
  const { zoneId } = req.query;
  const incidents = await getIncidents(zoneId || null);

  return res.status(200).json({
    success: true,
    code: 200,
    data: incidents,
    timestamp: new Date().toISOString()
  });
};

const resolveIncidentHandler = async (req, res) => {
  const { incidentId } = req.params;
  const updated = await resolveIncident(Number(incidentId));

  if (!updated) {
    return res.status(404).json({
      success: false,
      code: 404,
      errorCode: 'ERR_INCIDENT_NOT_FOUND',
      message: `Không tìm thấy sự cố #${incidentId}.`,
      timestamp: new Date().toISOString()
    });
  }

  return res.status(200).json({
    success: true,
    code: 200,
    message: 'Đã đánh dấu xử lý sự cố.',
    data: updated,
    timestamp: new Date().toISOString()
  });
};

const postTelemetry = async (req, res) => {
  const result = await ingestTelemetry(req.body);

  if (!result.success) {
    return res.status(result.status).json({
      success: false,
      code: result.status,
      errorCode: result.errorCode,
      message: result.message,
      timestamp: new Date().toISOString()
    });
  }

  return res.status(result.status).json({
    success: true,
    code: result.status,
    message: result.message,
    data: result.data,
    timestamp: new Date().toISOString()
  });
};

module.exports = {
  getTelemetryLatest,
  getTelemetryHistoryHandler,
  getZoneThresholdsHandler,
  updateZoneThresholdsHandler,
  getIncidentsHandler,
  resolveIncidentHandler,
  postTelemetry
};
