import React, { useState, useEffect, useCallback } from 'react';
import {
  getTelemetryLatest,
  getTelemetryHistory,
  getZoneActuators,
  getZoneThresholds,
  updateZoneThresholds,
  getIncidents,
  resolveIncident,
  controlActuator
} from './services/api';
import {
  ResponsiveContainer,
  LineChart,
  Line,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
  Legend
} from 'recharts';
import {
  Thermometer,
  Droplet,
  Sun,
  Activity,
  AlertTriangle,
  Power,
  ShieldAlert,
  Layers,
  Wifi,
  WifiOff,
  Sliders,
  AlertOctagon,
  CheckCircle2,
  Save
} from 'lucide-react';

const ZONE_IDS = [
  'ZONE-STRAWBERRY-01',
  'ZONE-STRAWBERRY-02',
  'ZONE-STRAWBERRY-03'
];

const DEFAULT_ACTUATORS = {
  IRRIGATION_PUMP: { name: 'Bơm tưới nhỏ giọt', status: false, mode: 'AUTO', pin: 'ACT-PUMP' },
  VENTILATION_FAN: { name: 'Quạt thông gió đối lưu', status: false, mode: 'AUTO', pin: 'ACT-FAN' },
  SHADE_NET: { name: 'Lưới che nắng tự động', status: false, mode: 'AUTO', pin: 'ACT-SHADE' }
};

export default function App() {
  const [activeTab, setActiveTab] = useState('overview');
  const [selectedZone, setSelectedZone] = useState('ZONE-STRAWBERRY-01');
  const [isOnline, setIsOnline] = useState(true);
  const [waterTankLevel, setWaterTankLevel] = useState(12.0);
  const [loadingApi, setLoadingApi] = useState(false);

  const [zonesData, setZonesData] = useState({
    'ZONE-STRAWBERRY-01': {
      name: 'Khu 1 - Dâu Hana (Nhật Bản)',
      status: 'OPTIMAL',
      temp: 23.5,
      airHumid: 68.2,
      soilHumid: 64.5,
      light: 24500,
      ec: 1.42,
      ph: 6.05
    },
    'ZONE-STRAWBERRY-02': {
      name: 'Khu 2 - Dâu Tochiotome',
      status: 'WARNING',
      temp: 29.2,
      airHumid: 52.0,
      soilHumid: 55.0,
      light: 31000,
      ec: 1.85,
      ph: 5.40
    },
    'ZONE-STRAWBERRY-03': {
      name: 'Khu 3 - Dâu Shizuka Premium',
      status: 'OPTIMAL',
      temp: 21.8,
      airHumid: 71.0,
      soilHumid: 78.0,
      light: 19000,
      ec: 1.35,
      ph: 6.10
    }
  });

  const [actuators, setActuators] = useState(DEFAULT_ACTUATORS);
  const [historyData, setHistoryData] = useState([]);
  const [incidents, setIncidents] = useState([]);
  const [thresholds, setThresholds] = useState({
    tempOptimalMin: 18,
    tempOptimalMax: 25,
    tempCriticalHigh: 30,
    soilHumidMin: 60,
    soilHumidMax: 80,
    targetEc: 1.5,
    targetPhMin: 5.5,
    targetPhMax: 6.5
  });
  const [savingThresholds, setSavingThresholds] = useState(false);

  const fetchSelectedZoneDetails = useCallback(async (zoneId) => {
    try {
      const [actRes, histRes, incRes] = await Promise.allSettled([
        getZoneActuators(zoneId),
        getTelemetryHistory(zoneId, 24),
        getIncidents()
      ]);

      if (actRes.status === 'fulfilled' && actRes.value?.success && actRes.value.data) {
        const dbAct = actRes.value.data;
        setActuators({
          IRRIGATION_PUMP: {
            ...DEFAULT_ACTUATORS.IRRIGATION_PUMP,
            status: Boolean(dbAct.IRRIGATION_PUMP?.isOn),
            mode: dbAct.IRRIGATION_PUMP?.mode || 'AUTO'
          },
          VENTILATION_FAN: {
            ...DEFAULT_ACTUATORS.VENTILATION_FAN,
            status: Boolean(dbAct.VENTILATION_FAN?.isOn),
            mode: dbAct.VENTILATION_FAN?.mode || 'AUTO'
          },
          SHADE_NET: {
            ...DEFAULT_ACTUATORS.SHADE_NET,
            status: Boolean(dbAct.SHADE_NET?.isOn),
            mode: dbAct.SHADE_NET?.mode || 'AUTO'
          }
        });
      }

      if (histRes.status === 'fulfilled' && histRes.value?.success && Array.isArray(histRes.value.data)) {
        setHistoryData(
          histRes.value.data.map((item) => ({
            ...item,
            timeLabel: new Date(item.recordedAt).toLocaleTimeString('vi-VN', {
              hour: '2-digit',
              minute: '2-digit',
              second: '2-digit'
            })
          }))
        );
      }

      if (incRes.status === 'fulfilled' && incRes.value?.success && Array.isArray(incRes.value.data)) {
        setIncidents(incRes.value.data);
      }
    } catch (error) {
      console.error('Lỗi đồng bộ chi tiết khu vực:', error.message);
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    let timeoutId;
    let firstLoad = true;

    const fetchTelemetry = async () => {
      if (firstLoad) {
        setLoadingApi(true);
      }

      try {
        const results = await Promise.allSettled(
          ZONE_IDS.map(async (zoneId) => {
            const response = await getTelemetryLatest(zoneId);
            return { zoneId, response };
          })
        );

        if (cancelled) return;

        const validUpdates = results.flatMap((result) => {
          if (result.status !== 'fulfilled') return [];
          const { zoneId, response } = result.value;
          if (!response?.success || !response.data?.metrics) return [];
          return [{ zoneId, data: response.data }];
        });

        if (validUpdates.length > 0) {
          setZonesData((prev) => {
            const updated = { ...prev };
            validUpdates.forEach(({ zoneId, data }) => {
              updated[zoneId] = {
                ...prev[zoneId],
                name: data.zoneName,
                status: data.status,
                temp: data.metrics.temperature,
                airHumid: data.metrics.airHumidity,
                soilHumid: data.metrics.soilHumidity,
                light: data.metrics.lightLux,
                ec: data.metrics.ecValue,
                ph: data.metrics.phValue
              };
            });
            return updated;
          });

          const tankUpdate = validUpdates
            .filter(
              (u) =>
                u.data.metrics.waterTankLevel !== null &&
                u.data.metrics.waterTankLevel !== undefined
            )
            .sort(
              (a, b) =>
                new Date(b.data.recordedAt).getTime() -
                new Date(a.data.recordedAt).getTime()
            )[0];
          if (tankUpdate) {
            setWaterTankLevel(tankUpdate.data.metrics.waterTankLevel);
          }
        }

        setIsOnline(validUpdates.length === ZONE_IDS.length);
        await fetchSelectedZoneDetails(selectedZone);
      } catch (error) {
        if (!cancelled) {
          console.error('Không thể lấy telemetry:', error.message);
          setIsOnline(false);
        }
      } finally {
        if (firstLoad) {
          setLoadingApi(false);
          firstLoad = false;
        }
        if (!cancelled) {
          timeoutId = setTimeout(fetchTelemetry, 5000);
        }
      }
    };

    fetchTelemetry();

    return () => {
      cancelled = true;
      clearTimeout(timeoutId);
    };
  }, [selectedZone, fetchSelectedZoneDetails]);

  useEffect(() => {
    getZoneThresholds(selectedZone)
      .then((res) => {
        if (res?.success && res.data) {
          setThresholds(res.data);
        }
      })
      .catch(() => {});
  }, [selectedZone]);

  const handleToggleActuator = async (actuatorKey) => {
    const currentActuator = actuators[actuatorKey];
    const targetAction = currentActuator.status ? 'TURN_OFF' : 'TURN_ON';

    if (actuatorKey === 'IRRIGATION_PUMP' && !currentActuator.status && waterTankLevel < 15.0) {
      alert('Mực nước bồn chứa dưới 15%. Không thể kích hoạt bơm tưới!');
      return;
    }

    try {
      const payload = {
        zoneId: selectedZone,
        actuatorType: actuatorKey,
        action: targetAction,
        ...(actuatorKey === 'IRRIGATION_PUMP' && targetAction === 'TURN_ON'
          ? { durationSeconds: 120 }
          : {})
      };

      const response = await controlActuator(payload);

      if (response?.success) {
        setActuators((prev) => ({
          ...prev,
          [actuatorKey]: {
            ...prev[actuatorKey],
            status: !prev[actuatorKey].status,
            mode: 'MANUAL_OVERRIDE'
          }
        }));
        alert(response.message || 'Điều khiển thiết bị thành công!');
      } else {
        alert(response?.message || 'Backend không xác nhận lệnh điều khiển.');
      }
    } catch (error) {
      const errData = error.response?.data;
      if (errData) {
        alert(`LỖI [${errData.errorCode || errData.code || 'API_ERROR'}]: ${errData.message || 'Không thể thực hiện lệnh.'}`);
      } else {
        alert('Không thể kết nối Backend. Trạng thái thiết bị không thay đổi.');
      }
    }
  };

  const handleSaveThresholds = async (e) => {
    e.preventDefault();
    setSavingThresholds(true);
    try {
      const res = await updateZoneThresholds(selectedZone, {
        tempOptimalMin: Number(thresholds.tempOptimalMin),
        tempOptimalMax: Number(thresholds.tempOptimalMax),
        tempCriticalHigh: Number(thresholds.tempCriticalHigh),
        soilHumidMin: Number(thresholds.soilHumidMin),
        soilHumidMax: Number(thresholds.soilHumidMax),
        targetEc: Number(thresholds.targetEc),
        targetPhMin: Number(thresholds.targetPhMin),
        targetPhMax: Number(thresholds.targetPhMax)
      });
      if (res?.success) {
        setThresholds(res.data);
        alert('Đã lưu cấu hình ngưỡng thành công!');
      }
    } catch (error) {
      const errData = error.response?.data;
      alert(errData?.message || 'Không thể cập nhật ngưỡng.');
    } finally {
      setSavingThresholds(false);
    }
  };

  const handleResolveIncident = async (incidentId) => {
    try {
      const res = await resolveIncident(incidentId);
      if (res?.success) {
        setIncidents((prev) =>
          prev.map((item) => (item.id === incidentId ? { ...item, status: 'RESOLVED' } : item))
        );
      }
    } catch (error) {
      alert('Không thể cập nhật trạng thái sự cố.');
    }
  };

  const currentZone = zonesData[selectedZone] || zonesData['ZONE-STRAWBERRY-01'];

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 flex font-sans">
      <aside className="w-64 bg-slate-900 border-r border-slate-800 flex flex-col justify-between hidden md:flex">
        <div>
          <div className="p-6 border-b border-slate-800 flex items-center space-x-3">
            <div className="w-10 h-10 bg-emerald-600 rounded-xl flex items-center justify-center font-bold text-xl text-white shadow-lg shadow-emerald-600/30">
              🍓
            </div>
            <div>
              <h1 className="font-bold text-base tracking-wide text-emerald-400">Smart Strawberry</h1>
              <p className="text-xs text-slate-400">IoT Greenhouse v1.3</p>
            </div>
          </div>

          <nav className="p-4 space-y-1">
            <button
              onClick={() => setActiveTab('overview')}
              className={`w-full flex items-center space-x-3 px-4 py-3 rounded-xl text-sm font-medium transition ${activeTab === 'overview' ? 'bg-emerald-600/10 text-emerald-400 border border-emerald-500/20' : 'text-slate-400 hover:bg-slate-800/60 hover:text-slate-200'}`}
            >
              <Activity className="w-5 h-5" />
              <span>Tổng quan Telemetry</span>
            </button>
            <button
              onClick={() => setActiveTab('zones')}
              className={`w-full flex items-center space-x-3 px-4 py-3 rounded-xl text-sm font-medium transition ${activeTab === 'zones' ? 'bg-emerald-600/10 text-emerald-400 border border-emerald-500/20' : 'text-slate-400 hover:bg-slate-800/60 hover:text-slate-200'}`}
            >
              <Layers className="w-5 h-5" />
              <span>Sơ đồ & Ngưỡng Vùng</span>
            </button>
            <button
              onClick={() => setActiveTab('actuators')}
              className={`w-full flex items-center space-x-3 px-4 py-3 rounded-xl text-sm font-medium transition ${activeTab === 'actuators' ? 'bg-emerald-600/10 text-emerald-400 border border-emerald-500/20' : 'text-slate-400 hover:bg-slate-800/60 hover:text-slate-200'}`}
            >
              <Power className="w-5 h-5" />
              <span>Điều khiển Actuators</span>
            </button>
            <button
              onClick={() => setActiveTab('incidents')}
              className={`w-full flex items-center space-x-3 px-4 py-3 rounded-xl text-sm font-medium transition ${activeTab === 'incidents' ? 'bg-emerald-600/10 text-emerald-400 border border-emerald-500/20' : 'text-slate-400 hover:bg-slate-800/60 hover:text-slate-200'}`}
            >
              <ShieldAlert className="w-5 h-5" />
              <span>Nhật ký Sự cố & Lỗi</span>
            </button>
          </nav>
        </div>

        <div className="p-4 border-t border-slate-800">
          <div className="bg-slate-800/50 p-3 rounded-xl border border-slate-700/50 flex items-center justify-between">
            <div className="flex items-center space-x-2">
              {isOnline ? <Wifi className="w-4 h-4 text-emerald-400" /> : <WifiOff className="w-4 h-4 text-rose-400" />}
              <span className="text-xs font-medium text-slate-300">PostgreSQL API</span>
            </div>
            <span className={`text-xs px-2 py-0.5 rounded-full ${isOnline ? 'text-emerald-400 bg-emerald-500/10' : 'text-amber-400 bg-amber-500/10'}`}>
              {isOnline ? 'Connected' : 'Offline Mode'}
            </span>
          </div>
        </div>
      </aside>

      <main className="flex-1 flex flex-col min-h-screen overflow-y-auto">
        <header className="h-20 bg-slate-900/80 backdrop-blur border-b border-slate-800 px-8 flex items-center justify-between sticky top-0 z-20">
          <div className="flex items-center space-x-4">
            <h2 className="text-xl font-bold text-white">
              {activeTab === 'overview' && 'Giám sát Môi trường Nhà kính Real-time'}
              {activeTab === 'zones' && 'Sơ đồ Vùng Trồng & Cấu hình Ngưỡng'}
              {activeTab === 'actuators' && 'Bảng Điều khiển Thiết bị Chấp hành (Actuators)'}
              {activeTab === 'incidents' && 'Quản lý Sự cố & Mã lỗi Hệ thống (Failsafe Logs)'}
            </h2>
          </div>

          <div className="flex items-center space-x-4">
            <select
              value={selectedZone}
              onChange={(e) => setSelectedZone(e.target.value)}
              className="bg-slate-800 border border-slate-700 text-sm rounded-xl px-4 py-2 text-slate-200 focus:outline-none focus:border-emerald-500"
            >
              {Object.keys(zonesData).map((key) => (
                <option key={key} value={key}>{zonesData[key].name}</option>
              ))}
            </select>

            <div className="flex items-center space-x-2 bg-slate-800/60 border border-slate-700/60 px-3 py-1.5 rounded-xl">
              <div className={`w-2.5 h-2.5 rounded-full ${loadingApi ? 'bg-amber-500 animate-ping' : 'bg-emerald-500 animate-pulse'}`}></div>
              <span className="text-xs font-medium text-slate-300">{loadingApi ? 'Syncing API...' : 'Live Stream'}</span>
            </div>
          </div>
        </header>

        <div className="p-8 space-y-8">
          {activeTab === 'overview' && (
            <>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6">
                <div className="bg-slate-900 border border-slate-800 p-6 rounded-2xl relative overflow-hidden shadow-lg">
                  <div className="flex items-center justify-between mb-4">
                    <span className="text-sm font-medium text-slate-400">Nhiệt độ không khí</span>
                    <div className="p-2.5 bg-rose-500/10 text-rose-400 rounded-xl"><Thermometer className="w-5 h-5" /></div>
                  </div>
                  <div className="flex items-baseline space-x-2">
                    <span className="text-3xl font-extrabold text-white">{currentZone.temp}°C</span>
                    <span className="text-xs text-emerald-400 font-medium">Tối ưu ({thresholds.tempOptimalMin}-{thresholds.tempOptimalMax}°C)</span>
                  </div>
                  <div className="mt-4 w-full bg-slate-800 h-1.5 rounded-full overflow-hidden">
                    <div className="bg-rose-500 h-full rounded-full" style={{ width: `${Math.min(100, (currentZone.temp / 40) * 100)}%` }}></div>
                  </div>
                </div>

                <div className="bg-slate-900 border border-slate-800 p-6 rounded-2xl relative overflow-hidden shadow-lg">
                  <div className="flex items-center justify-between mb-4">
                    <span className="text-sm font-medium text-slate-400">Độ ẩm giá thể (Soil)</span>
                    <div className="p-2.5 bg-blue-500/10 text-blue-400 rounded-xl"><Droplet className="w-5 h-5" /></div>
                  </div>
                  <div className="flex items-baseline space-x-2">
                    <span className="text-3xl font-extrabold text-white">{currentZone.soilHumid}%</span>
                    <span className="text-xs text-emerald-400 font-medium">Mục tiêu {thresholds.soilHumidMin}-{thresholds.soilHumidMax}%</span>
                  </div>
                  <div className="mt-4 w-full bg-slate-800 h-1.5 rounded-full overflow-hidden">
                    <div className="bg-blue-500 h-full rounded-full" style={{ width: `${Math.min(100, currentZone.soilHumid)}%` }}></div>
                  </div>
                </div>

                <div className="bg-slate-900 border border-slate-800 p-6 rounded-2xl relative overflow-hidden shadow-lg">
                  <div className="flex items-center justify-between mb-4">
                    <span className="text-sm font-medium text-slate-400">Độ dẫn điện (EC)</span>
                    <div className="p-2.5 bg-purple-500/10 text-purple-400 rounded-xl"><Activity className="w-5 h-5" /></div>
                  </div>
                  <div className="flex items-baseline space-x-2">
                    <span className="text-3xl font-extrabold text-white">{currentZone.ec}</span>
                    <span className="text-xs text-slate-400">mS/cm</span>
                  </div>
                  <div className="mt-4 w-full bg-slate-800 h-1.5 rounded-full overflow-hidden">
                    <div className="bg-purple-500 h-full rounded-full" style={{ width: `${Math.min(100, (currentZone.ec / 3) * 100)}%` }}></div>
                  </div>
                </div>

                <div className="bg-slate-900 border border-slate-800 p-6 rounded-2xl relative overflow-hidden shadow-lg">
                  <div className="flex items-center justify-between mb-4">
                    <span className="text-sm font-medium text-slate-400">Độ pH Dinh dưỡng</span>
                    <div className="p-2.5 bg-amber-500/10 text-amber-400 rounded-xl"><Sun className="w-5 h-5" /></div>
                  </div>
                  <div className="flex items-baseline space-x-2">
                    <span className="text-3xl font-extrabold text-white">{currentZone.ph}</span>
                    <span className="text-xs text-emerald-400 font-medium">Chuẩn {thresholds.targetPhMin}-{thresholds.targetPhMax}</span>
                  </div>
                  <div className="mt-4 w-full bg-slate-800 h-1.5 rounded-full overflow-hidden">
                    <div className="bg-amber-500 h-full rounded-full" style={{ width: `${Math.min(100, (currentZone.ph / 14) * 100)}%` }}></div>
                  </div>
                </div>
              </div>

              <div className="bg-slate-900 border border-slate-800 rounded-2xl p-6 shadow-xl">
                <div className="flex items-center justify-between mb-4">
                  <div>
                    <h3 className="font-bold text-lg text-white">Biểu đồ Lịch sử Telemetry ({selectedZone})</h3>
                    <p className="text-xs text-slate-400">Theo dõi xu hướng nhiệt độ, độ ẩm không khí và độ ẩm giá thể theo thời gian thực.</p>
                  </div>
                </div>
                <div className="h-64 w-full">
                  {historyData.length === 0 ? (
                    <div className="h-full flex items-center justify-center text-sm text-slate-500">
                      Chưa có dữ liệu lịch sử để hiển thị biểu đồ.
                    </div>
                  ) : (
                    <ResponsiveContainer width="100%" height="100%">
                      <LineChart data={historyData}>
                        <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
                        <XAxis dataKey="timeLabel" stroke="#94a3b8" fontSize={11} />
                        <YAxis stroke="#94a3b8" fontSize={11} />
                        <Tooltip
                          contentStyle={{ backgroundColor: '#0f172a', borderColor: '#334155', borderRadius: '0.75rem' }}
                        />
                        <Legend />
                        <Line type="monotone" dataKey="temperature" name="Nhiệt độ (°C)" stroke="#f43f5e" strokeWidth={2} dot={false} />
                        <Line type="monotone" dataKey="airHumidity" name="Ẩm không khí (%)" stroke="#10b981" strokeWidth={2} dot={false} />
                        <Line type="monotone" dataKey="soilHumidity" name="Ẩm giá thể (%)" stroke="#3b82f6" strokeWidth={2} dot={false} />
                      </LineChart>
                    </ResponsiveContainer>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
                <div className="lg:col-span-2 bg-slate-900 border border-slate-800 rounded-2xl p-6 shadow-xl">
                  <div className="flex items-center justify-between mb-6">
                    <div>
                      <h3 className="font-bold text-lg text-white">Bảng điều khiển Nhanh Thiết bị</h3>
                      <p className="text-xs text-slate-400">Nhấn vào công tắc để gửi lệnh API Manual Override (hoặc xem trạng thái Rule Engine AUTO).</p>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                    {Object.keys(actuators).map((key) => {
                      const act = actuators[key];
                      return (
                        <div key={key} className="bg-slate-800/60 border border-slate-700/60 p-4 rounded-xl flex items-center justify-between">
                          <div>
                            <h4 className="font-semibold text-sm text-slate-200">{act.name}</h4>
                            <div className="flex items-center space-x-2 mt-1">
                              <span className={`text-[10px] px-2 py-0.5 rounded-md font-medium uppercase ${act.status ? 'bg-emerald-500/20 text-emerald-400' : 'bg-slate-700 text-slate-400'}`}>
                                {act.status ? 'Đang chạy' : 'Đã tắt'}
                              </span>
                              <span className="text-[10px] text-slate-400 bg-slate-700/50 px-2 py-0.5 rounded-md">{act.mode}</span>
                            </div>
                          </div>
                          <button
                            onClick={() => handleToggleActuator(key)}
                            className={`w-12 h-6 flex items-center rounded-full p-1 transition ${act.status ? 'bg-emerald-500 justify-end' : 'bg-slate-700 justify-start'}`}
                          >
                            <div className="bg-white w-4 h-4 rounded-full shadow-md"></div>
                          </button>
                        </div>
                      );
                    })}
                  </div>
                </div>

                <div className="bg-slate-900 border border-slate-800 rounded-2xl p-6 shadow-xl flex flex-col justify-between">
                  <div>
                    <h3 className="font-bold text-lg text-white mb-2">Trữ lượng Bồn nước & Failsafe</h3>
                    <p className="text-xs text-slate-400 mb-6">Bảo vệ chống chạy khô (P-TANK-LEVEL-MIN = 15%).</p>

                    <div className="bg-slate-800/50 border border-slate-700/50 p-4 rounded-xl mb-6">
                      <div className="flex justify-between text-sm mb-2">
                        <span className="text-slate-300 font-medium">Mức nước bồn:</span>
                        <span className={`font-bold ${waterTankLevel < 15 ? 'text-rose-400' : 'text-emerald-400'}`}>{waterTankLevel}%</span>
                      </div>
                      <div className="w-full bg-slate-700 h-3 rounded-full overflow-hidden">
                        <div className={`h-full rounded-full transition-all ${waterTankLevel < 15 ? 'bg-rose-500' : 'bg-emerald-500'}`} style={{ width: `${Math.min(100, waterTankLevel)}%` }}></div>
                      </div>
                      {waterTankLevel < 15 && (
                        <p className="text-xs text-rose-400 mt-2 flex items-center space-x-1">
                          <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                          <span>ERR_WATER_TANK_DEPLETED: Đã khóa bơm!</span>
                        </p>
                      )}
                    </div>
                  </div>

                  {waterTankLevel < 15 ? (
                    <div className="bg-rose-500/10 border border-rose-500/20 p-4 rounded-xl">
                      <div className="flex items-start space-x-3">
                        <AlertOctagon className="w-5 h-5 text-rose-400 shrink-0 mt-0.5" />
                        <div>
                          <h4 className="text-xs font-bold text-rose-400 uppercase tracking-wider">Trạng thái Failsafe: ACTIVE</h4>
                          <p className="text-xs text-slate-300 mt-1">Hệ thống ngắt rơ-le bơm tự động do mực nước dưới ngưỡng an toàn.</p>
                        </div>
                      </div>
                    </div>
                  ) : (
                    <div className="bg-emerald-500/10 border border-emerald-500/20 p-4 rounded-xl">
                      <div className="flex items-start space-x-3">
                        <CheckCircle2 className="w-5 h-5 text-emerald-400 shrink-0 mt-0.5" />
                        <div>
                          <h4 className="text-xs font-bold text-emerald-400 uppercase tracking-wider">Trạng thái Bồn nước: AN TOÀN</h4>
                          <p className="text-xs text-slate-300 mt-1">Bơm tưới nhỏ giọt sẵn sàng hoạt động ở chế độ tự động và thủ công.</p>
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              </div>
            </>
          )}

          {activeTab === 'zones' && (
            <div className="space-y-6">
              <div className="bg-slate-900 border border-slate-800 p-6 rounded-2xl shadow-xl">
                <h3 className="text-lg font-bold text-white mb-2">Bản đồ Phân vùng Nhà kính (Greenhouse Zones Topology)</h3>
                <p className="text-xs text-slate-400 mb-6">Chọn một khu vực để xem thông số và chỉnh ngưỡng Rule Engine bên dưới.</p>

                <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
                  {Object.keys(zonesData).map((zoneKey) => {
                    const zone = zonesData[zoneKey];
                    const isSelected = selectedZone === zoneKey;
                    return (
                      <div
                        key={zoneKey}
                        onClick={() => setSelectedZone(zoneKey)}
                        className={`border rounded-2xl p-6 cursor-pointer transition relative overflow-hidden ${isSelected ? 'bg-emerald-950/20 border-emerald-500 shadow-lg shadow-emerald-500/10' : 'bg-slate-800/40 border-slate-700 hover:border-slate-500'}`}
                      >
                        <div className="flex items-center justify-between mb-4">
                          <span className="text-xs font-bold px-2.5 py-1 rounded-lg bg-slate-800 text-emerald-400 border border-slate-700">{zoneKey}</span>
                          <span className={`text-[10px] px-2 py-0.5 rounded-full font-bold ${zone.status === 'OPTIMAL' ? 'bg-emerald-500/20 text-emerald-400' : zone.status === 'CRITICAL' || zone.status === 'OFFLINE' ? 'bg-rose-500/20 text-rose-400' : 'bg-amber-500/20 text-amber-400'}`}>
                            {zone.status}
                          </span>
                        </div>
                        <h4 className="font-bold text-base text-white mb-4">{zone.name}</h4>

                        <div className="space-y-2 text-xs text-slate-300">
                          <div className="flex justify-between py-1 border-b border-slate-800">
                            <span className="text-slate-400">Nhiệt độ không khí:</span>
                            <span className="font-semibold text-white">{zone.temp}°C</span>
                          </div>
                          <div className="flex justify-between py-1 border-b border-slate-800">
                            <span className="text-slate-400">Độ ẩm không khí:</span>
                            <span className="font-semibold text-white">{zone.airHumid}%</span>
                          </div>
                          <div className="flex justify-between py-1 border-b border-slate-800">
                            <span className="text-slate-400">Độ ẩm đất:</span>
                            <span className="font-semibold text-white">{zone.soilHumid}%</span>
                          </div>
                          <div className="flex justify-between py-1 border-b border-slate-800">
                            <span className="text-slate-400">Cường độ sáng:</span>
                            <span className="font-semibold text-white">{zone.light} Lux</span>
                          </div>
                          <div className="flex justify-between py-1 border-b border-slate-800">
                            <span className="text-slate-400">Độ dẫn điện EC:</span>
                            <span className="font-semibold text-white">{zone.ec} mS/cm</span>
                          </div>
                          <div className="flex justify-between py-1">
                            <span className="text-slate-400">Độ pH dinh dưỡng:</span>
                            <span className="font-semibold text-white">{zone.ph}</span>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              <form onSubmit={handleSaveThresholds} className="bg-slate-900 border border-slate-800 p-6 rounded-2xl shadow-xl">
                <div className="flex items-center justify-between mb-6">
                  <div>
                    <h3 className="text-lg font-bold text-white">Cấu hình Ngưỡng Rule Engine ({selectedZone})</h3>
                    <p className="text-xs text-slate-400">Thay đổi ngưỡng tự động bật bơm tưới, quạt thông gió và lưới che nắng.</p>
                  </div>
                  <button
                    type="submit"
                    disabled={savingThresholds}
                    className="flex items-center space-x-2 bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white text-xs font-bold px-4 py-2.5 rounded-xl transition"
                  >
                    <Save className="w-4 h-4" />
                    <span>{savingThresholds ? 'Đang lưu...' : 'Lưu ngưỡng'}</span>
                  </button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                  <label className="block text-xs text-slate-400">
                    Nhiệt độ tối ưu Min (°C)
                    <input
                      type="number"
                      step="0.5"
                      value={thresholds.tempOptimalMin}
                      onChange={(e) => setThresholds({ ...thresholds, tempOptimalMin: e.target.value })}
                      className="mt-1 w-full bg-slate-800 border border-slate-700 rounded-xl px-3 py-2 text-sm text-white"
                    />
                  </label>
                  <label className="block text-xs text-slate-400">
                    Nhiệt độ bật quạt Max (°C)
                    <input
                      type="number"
                      step="0.5"
                      value={thresholds.tempOptimalMax}
                      onChange={(e) => setThresholds({ ...thresholds, tempOptimalMax: e.target.value })}
                      className="mt-1 w-full bg-slate-800 border border-slate-700 rounded-xl px-3 py-2 text-sm text-white"
                    />
                  </label>
                  <label className="block text-xs text-slate-400">
                    Nhiệt độ báo động SOS (°C)
                    <input
                      type="number"
                      step="0.5"
                      value={thresholds.tempCriticalHigh}
                      onChange={(e) => setThresholds({ ...thresholds, tempCriticalHigh: e.target.value })}
                      className="mt-1 w-full bg-slate-800 border border-slate-700 rounded-xl px-3 py-2 text-sm text-white"
                    />
                  </label>
                  <label className="block text-xs text-slate-400">
                    Ẩm giá thể bật bơm Min (%)
                    <input
                      type="number"
                      step="0.5"
                      value={thresholds.soilHumidMin}
                      onChange={(e) => setThresholds({ ...thresholds, soilHumidMin: e.target.value })}
                      className="mt-1 w-full bg-slate-800 border border-slate-700 rounded-xl px-3 py-2 text-sm text-white"
                    />
                  </label>
                  <label className="block text-xs text-slate-400">
                    Ẩm giá thể úng rễ Max (%)
                    <input
                      type="number"
                      step="0.5"
                      value={thresholds.soilHumidMax}
                      onChange={(e) => setThresholds({ ...thresholds, soilHumidMax: e.target.value })}
                      className="mt-1 w-full bg-slate-800 border border-slate-700 rounded-xl px-3 py-2 text-sm text-white"
                    />
                  </label>
                  <label className="block text-xs text-slate-400">
                    EC mục tiêu (mS/cm)
                    <input
                      type="number"
                      step="0.1"
                      value={thresholds.targetEc}
                      onChange={(e) => setThresholds({ ...thresholds, targetEc: e.target.value })}
                      className="mt-1 w-full bg-slate-800 border border-slate-700 rounded-xl px-3 py-2 text-sm text-white"
                    />
                  </label>
                  <label className="block text-xs text-slate-400">
                    pH Min
                    <input
                      type="number"
                      step="0.1"
                      value={thresholds.targetPhMin}
                      onChange={(e) => setThresholds({ ...thresholds, targetPhMin: e.target.value })}
                      className="mt-1 w-full bg-slate-800 border border-slate-700 rounded-xl px-3 py-2 text-sm text-white"
                    />
                  </label>
                  <label className="block text-xs text-slate-400">
                    pH Max
                    <input
                      type="number"
                      step="0.1"
                      value={thresholds.targetPhMax}
                      onChange={(e) => setThresholds({ ...thresholds, targetPhMax: e.target.value })}
                      className="mt-1 w-full bg-slate-800 border border-slate-700 rounded-xl px-3 py-2 text-sm text-white"
                    />
                  </label>
                </div>
              </form>
            </div>
          )}

          {activeTab === 'actuators' && (
            <div className="space-y-6">
              <div className="bg-slate-900 border border-slate-800 p-6 rounded-2xl shadow-xl">
                <div className="flex items-center justify-between mb-6">
                  <div>
                    <h3 className="text-lg font-bold text-white">Quản lý Thiết bị Chấp hành ({selectedZone})</h3>
                    <p className="text-xs text-slate-400">Điều khiển rơ-le phần cứng trực tiếp qua API Endpoint và lưu vào PostgreSQL.</p>
                  </div>
                  <div className="bg-amber-500/10 border border-amber-500/30 text-amber-400 px-3 py-1.5 rounded-xl text-xs flex items-center space-x-2">
                    <Sliders className="w-4 h-4" />
                    <span>Chế độ: Hybrid (Auto + Manual Override)</span>
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
                  {Object.keys(actuators).map((key) => {
                    const act = actuators[key];
                    return (
                      <div key={key} className="bg-slate-800/50 border border-slate-700 p-5 rounded-2xl flex items-center justify-between">
                        <div className="space-y-1">
                          <div className="flex items-center space-x-2">
                            <span className="text-xs font-bold text-emerald-400 bg-emerald-500/10 px-2 py-0.5 rounded">{act.pin}</span>
                            <h4 className="font-bold text-sm text-white">{act.name}</h4>
                          </div>
                          <p className="text-xs text-slate-400">Trạng thái: <span className={act.status ? 'text-emerald-400 font-bold' : 'text-slate-400'}>{act.status ? 'ON (Đang hoạt động)' : 'OFF (Đã ngắt)'}</span></p>
                          <p className="text-xs text-slate-400">Chế độ: <span className="text-amber-400 font-medium">{act.mode}</span></p>
                        </div>

                        <div className="flex flex-col items-end space-y-3">
                          <button
                            onClick={() => handleToggleActuator(key)}
                            className={`w-14 h-7 flex items-center rounded-full p-1 transition ${act.status ? 'bg-emerald-500 justify-end' : 'bg-slate-700 justify-start'}`}
                          >
                            <div className="bg-white w-5 h-5 rounded-full shadow-md"></div>
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          )}

          {activeTab === 'incidents' && (
            <div className="space-y-6">
              <div className="bg-slate-900 border border-slate-800 p-6 rounded-2xl shadow-xl">
                <div className="flex items-center justify-between mb-6">
                  <div>
                    <h3 className="text-lg font-bold text-white">Nhật ký Sự cố & Cảnh báo Tự động (PostgreSQL)</h3>
                    <p className="text-xs text-slate-400">Ghi nhận tự động từ Rule Engine & Watchdog (có chống lặp 10 phút).</p>
                  </div>
                </div>

                <div className="space-y-4">
                  {incidents.length === 0 ? (
                    <div className="text-center py-12 text-slate-500 text-sm">Không có sự cố hoặc mã lỗi nào được ghi nhận.</div>
                  ) : (
                    incidents.map((incident) => (
                      <div key={incident.id} className="bg-slate-800/40 border border-slate-700/60 p-5 rounded-xl flex flex-col md:flex-row md:items-center justify-between gap-4">
                        <div className="flex items-start space-x-4">
                          <div className={`p-3 rounded-xl mt-0.5 ${incident.priority === 'CRITICAL' || incident.priority === 'HIGH' ? 'bg-rose-500/10 text-rose-400 border border-rose-500/20' : 'bg-amber-500/10 text-amber-400 border border-amber-500/20'}`}>
                            {incident.priority === 'CRITICAL' ? <AlertOctagon className="w-5 h-5" /> : <AlertTriangle className="w-5 h-5" />}
                          </div>
                          <div>
                            <div className="flex items-center space-x-2 flex-wrap">
                              <span className="text-xs font-mono font-bold bg-slate-800 text-slate-200 px-2 py-0.5 rounded border border-slate-700">{incident.code}</span>
                              <span className="text-[10px] bg-slate-800 text-slate-400 px-2 py-0.5 rounded">[{incident.zoneId}]</span>
                            </div>
                            <p className="text-xs text-slate-300 mt-1.5">{incident.message}</p>
                          </div>
                        </div>

                        <div className="flex items-center justify-between md:flex-col md:items-end space-y-2 text-xs border-t md:border-t-0 pt-2 md:pt-0 border-slate-800">
                          <span className="text-slate-400">{new Date(incident.createdAt).toLocaleString('vi-VN')}</span>
                          <div className="flex items-center space-x-2">
                            <span className={`font-bold px-2 py-0.5 rounded-full text-[10px] ${incident.status === 'OPEN' ? 'bg-rose-500/20 text-rose-400' : 'bg-emerald-500/20 text-emerald-400'}`}>
                              {incident.status}
                            </span>
                            {incident.status === 'OPEN' && (
                              <button
                                onClick={() => handleResolveIncident(incident.id)}
                                className="text-[10px] bg-emerald-600/20 hover:bg-emerald-600/40 text-emerald-400 px-2.5 py-0.5 rounded-full border border-emerald-500/30 transition"
                              >
                                Đánh dấu đã xử lý
                              </button>
                            )}
                          </div>
                        </div>
                      </div>
                    ))
                  )}
                </div>
              </div>
            </div>
          )}
        </div>
      </main>
    </div>
  );
}
