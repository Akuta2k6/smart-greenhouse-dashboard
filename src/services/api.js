import axios from 'axios';

const api = axios.create({
  baseURL: '/api/v1',
  timeout: 10000,
  headers: {
    'Content-Type': 'application/json',
  },
});

export const getTelemetryLatest = async (zoneId) => {
  const response = await api.get(`/greenhouse/zones/${zoneId}/telemetry/latest`);
  return response.data;
};

export const getTelemetryHistory = async (zoneId, limit = 24) => {
  const response = await api.get(`/greenhouse/zones/${zoneId}/telemetry/history`, {
    params: { limit },
  });
  return response.data;
};

export const getZoneActuators = async (zoneId) => {
  const response = await api.get(`/greenhouse/zones/${zoneId}/actuators`);
  return response.data;
};

export const getZoneThresholds = async (zoneId) => {
  const response = await api.get(`/greenhouse/zones/${zoneId}/thresholds`);
  return response.data;
};

export const updateZoneThresholds = async (zoneId, payload) => {
  const response = await api.put(`/greenhouse/zones/${zoneId}/thresholds`, payload);
  return response.data;
};

export const getIncidents = async (zoneId = null) => {
  const response = await api.get('/greenhouse/incidents', {
    params: zoneId ? { zoneId } : undefined,
  });
  return response.data;
};

export const resolveIncident = async (incidentId) => {
  const response = await api.patch(`/greenhouse/incidents/${incidentId}/resolve`);
  return response.data;
};

export const controlActuator = async (payload) => {
  const response = await api.post('/greenhouse/actuators/control', payload);
  return response.data;
};

export default api;
