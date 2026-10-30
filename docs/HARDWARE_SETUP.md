# W.A.T.C.H Hardware Setup & Wiring Guide

A comprehensive guide for assembling, wiring, configuring, and flashing the **W.A.T.C.H.** (Wildlife AI Tracking & Conservation Hub) IoT field unit.

---

## 1. Bill of Materials (BOM)

| Item | Description | Quantity | Approximate Cost |
|---|---|---|---|
| **MCU & Camera** | AI-Thinker ESP32-CAM (with OV2640 module) | 1 | \$6.00 |
| **Motion Sensor** | HC-SR501 Passive Infrared (PIR) Sensor | 1 | \$1.50 |
| **Sensor** | DHT11 Temperature & Relative Humidity Sensor | 1 | \$1.20 |
| **Pull-up Resistor** | 4.7kΩ to 10kΩ 1/4W resistor (for DHT11) | 1 | \$0.10 |
| **Buzzer (Optional)** | 5V / 3.3V Active Piezo Buzzer (Deterrent) | 1 | \$0.80 |
| **Programmer** | FTDI FT232RL USB-to-TTL Serial Adapter | 1 | \$3.00 |
| **Power Supply** | 5V / 2A DC Power Adapter or Buck Converter | 1 | \$4.00 |
| **Filtering Cap** | 100μF - 470μF 16V electrolytic capacitor | 1 | \$0.20 |
| **Jumper Wires** | Female-to-Female & Male-to-Female Dupont wires | ~10 | \$1.00 |
| **Field Battery (Opt)** | 18650 3.7V Li-ion + TP4056 + 5V Boost converter | 1 set | \$8.00 |

---

## 2. Pin Mapping & Pinout Architecture

The AI-Thinker ESP32-CAM uses the Espressif ESP32-S module. The OV2640 camera occupies almost all internal GPIO lines. Only a small subset of pins is physically exposed on the 16-pin dual header.

### Comprehensive Board Pin Reference:

```
               +-------------------+
          5V --| 1 (VCC 5V)   GND  |-- 16 GND
       GPIO12 -| 2            IO13 |-- 15 GPIO13  <--- HC-SR501 PIR Output
       GPIO14 -| 3 (DHT11)    IO15 |-- 14 GPIO15
        GPIO2 -| 4 (Buzzer)    IO0 |-- 13 GPIO0   <--- Flash Jumper (GND during upload)
        GPIO4 -| 5 (Flash LED) VCC |-- 12 3.3V
       U0TXD  -| 6 (UART TX)   GND |-- 11 GND
       U0RXD  -| 7 (UART RX)   IO1 |-- 10 U0TXD
          GND -| 8             IO3 |-- 9  U0RXD
               +-------------------+
```

### Critical GPIO Restrictions:
1. **`GPIO 0` (Strapping Pin):**
   - Must be floating or pulled HIGH during normal boot.
   - Connect to **GND** ONLY when flashing firmware, then disconnect and hit RESET.
2. **`GPIO 12` (Strapping Pin — DO NOT USE FOR BUZZER):**
   - Controls the internal flash voltage regulator (MTDI). If pulled HIGH during boot, flash voltage sets to 1.8V instead of 3.3V, causing ESP32 boot failure (`Brownout detector was triggered` / flash init crash). **Never attach buzzers or pull-ups to GPIO 12.**
3. **`GPIO 2` (Assigned to Optional Deterrent Buzzer):**
   - Safe pin with internal pull-down at boot time. Connect the buzzer control / positive pin here.
4. **`GPIO 13` (Assigned to PIR Sensor):**
   - Safe for digital input when MicroSD card is not used in 4-bit mode.
5. **`GPIO 14` (Assigned to DHT11 Data):**
   - Safe for 1-wire digital input with a 4.7kΩ pull-up to 3.3V.
6. **`GPIO 4` (Onboard High-Power Flash):**
   - Connected directly to the ultra-bright surface-mount white LED. Can be triggered during night-time captures.
7. **`GPIO 33` (Onboard Red LED):**
   - Inverted logic: Setting `LOW` turns the red LED ON; setting `HIGH` turns it OFF.

---

## 3. Physical Wiring Step-by-Step

### A. Power Connections
1. Connect the **5V output** of your power supply to the **5V pin** of the ESP32-CAM.
2. Connect the **GND** of the power supply to the **GND pin** of the ESP32-CAM.
3. Place a **100μF to 470μF electrolytic capacitor** directly between 5V and GND close to the board header to buffer against transient current surges during Wi-Fi transmission.

### B. HC-SR501 PIR Motion Sensor
1. **VCC:** Connect to **5V**. (Note: While HC-SR501 output logic is 3.3V, its onboard 7133 regulator requires minimum 4.5V on VCC unless bypassed).
2. **GND:** Connect to common **GND**.
3. **OUT:** Connect to **GPIO 13** on the ESP32-CAM.
4. **Jumper Configuration on PIR:**
   - Set the jumper to **'H' (Repeatable Trigger mode)** so the signal stays high as long as animal movement continues.
5. **Potentiometer Adjustments:**
   - **Time Delay (Tx):** Turn fully counter-clockwise (lowest setting ~ 2.5 to 3 seconds). W.A.T.C.H handles software debounce and cooldown.
   - **Sensitivity (Sx):** Turn to ~60-70% clockwise (approx. 5-7 meters range for medium to large wildlife).

### C. DHT11 Environmental Sensor
1. **VCC:** Connect to **3.3V** (or 5V if using a 3-pin sensor module with integrated resistor).
2. **GND:** Connect to common **GND**.
3. **DATA:** Connect to **GPIO 14** on the ESP32-CAM.
4. **Pull-Up Resistor:** Connect a **4.7kΩ or 10kΩ resistor** between DATA (GPIO 14) and 3.3V.

### D. Optional Deterrent Active Buzzer
1. **VCC / Signal (+):** Connect to **GPIO 2** on the ESP32-CAM.
2. **GND (-):** Connect to common **GND**.
3. **Firmware Control:** Triggered via `/buzzer/on` (HTTP GET) and silenced via `/buzzer/off`.
   > **Note:** GPIO 2 is actively driven LOW during boot by internal circuitry, ensuring the buzzer remains silent until commanded by the conservation dashboard. Avoid GPIO 12 for buzzers.

---

## 4. Flashing Firmware via FTDI Programmer

Because the ESP32-CAM does not include an onboard USB controller (like CH340 or CP2102), you must use an external FTDI programmer.

```
[FTDI Adapter (set jumper to 5V)]          [AI-Thinker ESP32-CAM]
   VCC (5V)   -----------------------------> 5V (Pin 1)
   GND        -----------------------------> GND (Pin 8 or 16)
   TXD        -----------------------------> U0RXD (Pin 7)
   RXD        -----------------------------> U0TXD (Pin 6)
                                             GPIO 0 (Pin 13) ---> GND (Pin 16) [FLASH ONLY]
```

### Flashing Procedure:
1. Connect **GPIO 0 to GND** with a jumper wire.
2. Plug FTDI into computer.
3. Open `firmware/esp32-cam/esp32-cam.ino` in Arduino IDE.
4. Select Port and Board: **AI Thinker ESP32-CAM**.
5. Press the **RESET** tactile button on the ESP32-CAM board.
6. Click **Upload** in Arduino IDE.
7. Wait until upload reaches 100% and states: `Hash of data verified. Leaving... Hard resetting via RTS pin...`
8. **REMOVE the jumper wire from GPIO 0 to GND.**
9. Press the **RESET** button once more.
10. Open Serial Monitor at **115200 baud** to verify initial boot, Wi-Fi connection, and IP address.

---

## 5. Hardware Troubleshooting & Edge Cases

### Issue 1: `Brownout detector was triggered`
- **Cause:** Current drop below 2.5V during Wi-Fi calibration.
- **Solution:** Provide an external dedicated 5V/2A power supply. Do NOT attempt to run camera streaming from an unpowered USB hub or 3.3V FTDI line.

### Issue 2: `Camera probe failed with error 0x20002`
- **Cause:** OV2640 ribbon cable is loose, inserted backwards, or dirty.
- **Solution:** Gently lift the plastic clasp on the FPC camera connector, re-seat the golden contacts facing towards the board, and lock the clasp firmly.

### Issue 3: DHT11 returns `NaN` (Not a Number)
- **Cause:** Missing pull-up resistor or timing conflict with camera interrupt.
- **Solution:** Verify 4.7kΩ pull-up between GPIO 14 and 3.3V. The firmware validates all readings and will never report NaN as 0°C.

### Issue 4: PIR Triggers Continuously
- **Cause:** Electrical noise from the ESP32 Wi-Fi antenna radiating into the PIR circuitry.
- **Solution:** Keep the PIR sensor at least 10cm away from the ESP32 PCB antenna, or place a copper foil shield with GND connection behind the PIR sensor PCB.

---

## 6. Field Deployment & Enclosure (Conservation Setup)

For wildlife field deployment:
1. **Enclosure:** Use an IP65 or IP66 weatherproof junction box.
2. **Lens Opening:** Cut a precise circular aperture for the OV2640 lens and seal with optical-grade glass or clear acrylic with silicone sealant.
3. **Fresnel PIR Window:** Expose the white dome of the HC-SR501 flush with the lower section of the enclosure.
4. **Vented Sensor Compartment:** Protect the DHT11 with a downward-facing louvred vent to allow ambient air circulation while preventing rain intrusion.
5. **Solar Power:** Pair an 18650 Li-ion battery pack (3.7V 3000mAh) with a 5V/1A solar charge controller (e.g. CN3791 MPPT) and a 6V 5W solar panel for continuous remote autonomy.
