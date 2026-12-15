# W.A.T.C.H v2.0 — Dedicated MJPEG streaming update

## What changed
- Port 80 remains the synchronous Arduino `WebServer` for `/`, `/status`, `/sensors`, `/capture`, `/buzzer/on`, and `/buzzer/off`.
- Port 81 is a dedicated FreeRTOS task serving `GET /stream` as multipart MJPEG.
- The stream task uses the same camera mutex as motion capture and snapshot handlers.
- Every acquired camera framebuffer is returned with `esp_camera_fb_return()`.
- TCP writes are retried until the complete header/frame has been sent or the client times out/disconnects.
- Main `loop()` remains responsible for sensor sampling, PIR state, and backend heartbeat.
- Sensor manager is included with 2-second DHT startup stabilization and 10-second sampling.
- Camera manager keeps PSRAM-aware initialization and reports actual sensor PID.

## Files to replace
Copy these files into `firmware/esp32-cam/`, replacing the existing files:
- `esp32-cam.ino`
- `network_manager.h`
- `camera_manager.h`
- `sensor_manager.h`

Keep your existing project-specific files unchanged:
- `config.h` (do not overwrite; it contains your local credentials)
- `api_manager.h`
- `motion_manager.h`

The sketch still depends on the APIs already present in your `ApiManager` and `MotionManager`.

## Stream URL
`http://<ESP32-IP>:81/stream`

For the current device:
`http://10.101.3.205:81/stream`

Port 80 continues to serve the JSON/status/snapshot/actuator endpoints.

## Dashboard change
Update the camera component's stream URL builder to use port 81:
```ts
const streamUrl = `http://${cameraIp}:81/stream`;
```
Do not route this MJPEG stream through the Next.js server. The browser should connect directly to the ESP32 LAN address.

## Arduino IDE
- Board: AI Thinker ESP32-CAM
- PSRAM: Enabled
- Partition: use the existing working partition setting
- Upload speed: retain the speed that previously uploaded successfully
- Serial Monitor: 115200 baud

## Test order
1. Upload the firmware.
2. Confirm Serial Monitor prints:
   `[Stream] Dedicated MJPEG server listening on port 81.`
3. Open `http://10.101.3.205:81/status`? No: status remains on port 80:
   `http://10.101.3.205/status`
4. Open `http://10.101.3.205:81/stream` and verify moving images.
5. While streaming, verify DHT11 readings and PIR detection continue in Serial Monitor.
6. Stop the browser stream and verify the stream task logs client disconnect.
7. Verify a motion event still uploads successfully (HTTP 201).

## Notes
- This implementation intentionally supports one active MJPEG viewer at a time to limit ESP32-CAM RAM and camera contention.
- `WiFiServer` on port 81 runs in its own FreeRTOS task. This avoids adding ESPAsyncWebServer/AsyncTCP library-version dependencies while keeping long-running stream handling separate from the main WebServer loop.
- It has not been compiled against the exact Arduino-ESP32 core and installed library versions on your machine. Compile before flashing; share any compiler output for targeted correction.
