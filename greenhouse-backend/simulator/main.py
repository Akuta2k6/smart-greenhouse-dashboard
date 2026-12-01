import argparse
import time
from datetime import datetime, timezone

import requests

from config import API_BASE_URL, DEVICE_API_TOKEN, SIMULATION_INTERVAL
from sensor_simulator import generate_readings

TELEMETRY_ENDPOINT = f"{API_BASE_URL}/greenhouse/telemetry"


def to_api_payload(reading, recorded_at):
    return {
        "deviceCode": reading["device_code"],
        "recordedAt": recorded_at,
        "temperature": reading["temperature"],
        "airHumidity": reading["air_humidity"],
        "soilHumidity": reading["soil_humidity"],
        "lightLux": reading["light_lux"],
        "ecValue": reading["ec_value"],
        "phValue": reading["ph_value"],
        "waterTankLevel": reading["water_tank_level"],
    }


def send_cycle(session, scenario):
    readings = generate_readings(scenario=scenario)
    recorded_at = datetime.now(timezone.utc).isoformat()
    sent_count = 0

    for reading in readings:
        payload = to_api_payload(reading, recorded_at)
        response = session.post(TELEMETRY_ENDPOINT, json=payload, timeout=5)

        if response.status_code in (200, 201):
            sent_count += 1
        else:
            print(
                f"  [WARN] {reading['device_code']} -> HTTP {response.status_code}: "
                f"{response.text}"
            )

    return sent_count


def main():
    parser = argparse.ArgumentParser(description="Smart Greenhouse IoT Sensor Simulator")
    parser.add_argument(
        "--scenario",
        choices=["normal", "dry", "tank-low", "fault"],
        default="normal",
        help="Kịch bản mô phỏng dữ liệu cảm biến",
    )
    args = parser.parse_args()

    session = requests.Session()
    session.headers.update({
        "Authorization": f"Bearer {DEVICE_API_TOKEN}",
        "Content-Type": "application/json",
    })

    print("Sensor Simulator (HTTP Mode) started")
    print(f"Target endpoint: {TELEMETRY_ENDPOINT}")
    print(f"Scenario: {args.scenario} | Interval: {SIMULATION_INTERVAL}s")

    cycle = 0
    try:
        while True:
            cycle += 1
            try:
                sent = send_cycle(session, args.scenario)
                now_str = datetime.now().astimezone().strftime("%H:%M:%S")
                print(f"[{now_str}] Cycle {cycle}: sent {sent}/3 telemetry payloads")
            except requests.RequestException as error:
                print(f"Cycle {cycle} network error: {error}")

            time.sleep(SIMULATION_INTERVAL)
    except KeyboardInterrupt:
        print("\nSensor Simulator stopped by user")
    finally:
        session.close()


if __name__ == "__main__":
    main()
