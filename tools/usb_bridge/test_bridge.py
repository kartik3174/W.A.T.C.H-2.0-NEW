import json
import struct
import sys
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import MagicMock, patch

sys.path.insert(0, str(Path(__file__).resolve().parent))

from bridge import (
    BridgeConfig,
    CH340_PID,
    CH340_VID,
    FrameParser,
    MAX_PAYLOAD_SIZE,
    MessageType,
    ParsedFrame,
    SnapshotAssembler,
    UsbBridge,
    crc16_ccitt,
    encode_frame,
    is_ch340_port,
    parse_args,
    resolve_serial_port,
    validate_jpeg_magic_bytes,
)


def make_camera_chunk(
    image_id: str,
    chunk_idx: int,
    total_chunks: int,
    total_bytes: int,
    raw: bytes,
    width: int = 320,
    height: int = 240,
    corrupt_crc: bool = False,
) -> bytes:
    id_bytes = image_id.encode("ascii")
    crc = crc16_ccitt(raw)
    if corrupt_crc:
        crc ^= 0xFFFF
    header = struct.pack(
        "<B", len(id_bytes)
    ) + id_bytes + struct.pack(
        "<HHIHHH",
        chunk_idx,
        total_chunks,
        total_bytes,
        width,
        height,
        crc,
    )
    return header + raw


class UsbProtocolTests(unittest.TestCase):
    def test_crc16_ccitt_deterministic_and_sensitive(self):
        data = b"WATCH-CAM-001"
        c1 = crc16_ccitt(data)
        c2 = crc16_ccitt(data)
        self.assertEqual(c1, c2)
        self.assertNotEqual(c1, crc16_ccitt(b"WATCH-CAM-002"))

    def test_encode_and_parse_frame_byte_by_byte_with_interleaved_logs(self):
        payload = json.dumps({"deviceId": "WATCH-CAM-001", "temperature": 28.5}).encode("utf-8")
        frame_bytes = encode_frame(MessageType.SENSOR_DATA, seq=42, payload=payload)

        stream = b"[Sensor] DHT11: Temp = 28.5 C\r\n" + frame_bytes + b"[Boot] Ok\n"
        parser = FrameParser()
        logs = []
        parsed = []
        for idx in range(len(stream)):
            parsed.extend(parser.feed(stream[idx : idx + 1], on_log_line=logs.append))

        self.assertEqual(len(parsed), 1)
        self.assertEqual(parsed[0].msg_type, MessageType.SENSOR_DATA)
        self.assertEqual(parsed[0].seq, 42)
        self.assertEqual(parsed[0].payload, payload)
        self.assertEqual(logs, ["[Sensor] DHT11: Temp = 28.5 C", "[Boot] Ok"])
        self.assertEqual(parser.crc_errors, 0)

    def test_rejects_corrupted_crc_and_oversized_payload(self):
        payload = b'{"temp":29.1}'
        frame = bytearray(encode_frame(MessageType.HEARTBEAT, seq=7, payload=payload))
        frame[-1] ^= 0x01  # Corrupt CRC trailer
        parser = FrameParser()
        self.assertEqual(parser.feed(bytes(frame)), [])
        self.assertEqual(parser.crc_errors, 1)

        with self.assertRaises(ValueError):
            encode_frame(MessageType.SENSOR_DATA, seq=8, payload=b"A" * (MAX_PAYLOAD_SIZE + 1))

        # Construct raw header declaring > MAX_PAYLOAD_SIZE
        bad_hdr = b"\xaa\x55" + struct.pack("<BBIH", 1, MessageType.SENSOR_DATA, 9, MAX_PAYLOAD_SIZE + 50)
        self.assertEqual(parser.feed(bad_hdr), [])
        self.assertEqual(parser.oversized_errors, 1)


class SnapshotAssemblerTests(unittest.TestCase):
    def test_reassembles_valid_chunked_jpeg_and_handles_duplicate_chunks(self):
        jpeg = b"\xff\xd8\xff\xe0" + (b"JPEGDATA12345678" * 80) + b"\xff\xd9"
        chunk_size = 512
        chunks = [jpeg[i : i + chunk_size] for i in range(0, len(jpeg), chunk_size)]
        assembler = SnapshotAssembler()
        ok_meta = assembler.register_metadata(
            {
                "deviceId": "WATCH-CAM-001",
                "imageId": "WATCH-CAM-001-USB-1",
                "eventId": "EVT-1",
                "totalBytes": len(jpeg),
                "totalChunks": len(chunks),
                "width": 320,
                "height": 240,
                "crc16": crc16_ccitt(jpeg),
                "source": "motion",
            }
        )
        self.assertTrue(ok_meta)

        completed = None
        # Send chunk 0 twice (retransmit simulation), then remaining out-of-order
        accepted, done, err = assembler.add_chunk(
            make_camera_chunk("WATCH-CAM-001-USB-1", 0, len(chunks), len(jpeg), chunks[0])
        )
        self.assertTrue(accepted)
        self.assertIsNone(done)
        self.assertIsNone(err)

        for idx in reversed(range(len(chunks))):
            accepted, done, err = assembler.add_chunk(
                make_camera_chunk("WATCH-CAM-001-USB-1", idx, len(chunks), len(jpeg), chunks[idx])
            )
            self.assertTrue(accepted)
            self.assertIsNone(err)
            if done is not None:
                completed = done

        self.assertIsNotNone(completed)
        assert completed is not None
        self.assertEqual(completed.jpeg_bytes, jpeg)
        self.assertEqual(completed.event_id, "EVT-1")
        self.assertEqual(completed.source, "motion")
        self.assertTrue(validate_jpeg_magic_bytes(completed.jpeg_bytes))

    def test_rejects_corrupted_chunk_crc_and_non_jpeg_payload(self):
        fake_png = b"\x89PNG\r\n\x1a\n" + b"NOTAJPEG" * 10
        assembler = SnapshotAssembler()
        assembler.register_metadata(
            {
                "deviceId": "WATCH-CAM-001",
                "imageId": "IMG-BAD",
                "totalBytes": len(fake_png),
                "totalChunks": 1,
                "crc16": crc16_ccitt(fake_png),
            }
        )

        # Corrupted CRC chunk must be rejected cleanly
        accepted, done, err = assembler.add_chunk(
            make_camera_chunk("IMG-BAD", 0, 1, len(fake_png), fake_png, corrupt_crc=True)
        )
        self.assertFalse(accepted)
        self.assertIsNone(done)
        self.assertIn("CRC16", err or "")

        # Valid CRC chunk with non-JPEG magic bytes must fail final magic byte validation
        accepted, done, err = assembler.add_chunk(
            make_camera_chunk("IMG-BAD", 0, 1, len(fake_png), fake_png, corrupt_crc=False)
        )
        self.assertFalse(accepted)
        self.assertIsNone(done)
        self.assertIn("JPEG", err or "")


class UsbBridgeIntegrationTests(unittest.TestCase):
    def test_forwards_sensor_data_with_token_and_dispatches_queued_commands(self):
        cfg = BridgeConfig(
            com_port="COM4",
            baud_rate=115200,
            backend_url="http://127.0.0.1:3000",
            device_id="WATCH-CAM-001",
            device_token="test-device-token-1234",
        )
        bridge = UsbBridge(cfg)
        mock_serial = MagicMock()
        mock_serial.is_open = True
        bridge._serial = mock_serial

        mock_resp = MagicMock()
        mock_resp.status_code = 200
        mock_resp.json.return_value = {
            "success": True,
            "commands": [{"cmd": "CAPTURE_SNAPSHOT"}],
        }
        bridge.session = MagicMock()
        bridge.session.post.return_value = mock_resp

        sensor_payload = json.dumps(
            {"deviceId": "WATCH-CAM-001", "temperature": 28.9, "humidity": 46.0, "isValid": True}
        ).encode("utf-8")
        bridge._handle_frame(ParsedFrame(msg_type=MessageType.SENSOR_DATA, seq=12, payload=sensor_payload))

        bridge.session.post.assert_called_once()
        call_kwargs = bridge.session.post.call_args
        self.assertEqual(call_kwargs.args[0], "http://127.0.0.1:3000/api/usb/ingest")
        self.assertEqual(call_kwargs.kwargs["headers"]["X-Device-Token"], "test-device-token-1234")
        self.assertEqual(call_kwargs.kwargs["json"]["eventType"], "SENSOR_DATA")

        # Queued CAPTURE_SNAPSHOT command should be encoded and written to serial
        mock_serial.write.assert_called_once()
        written_bytes = mock_serial.write.call_args.args[0]
        parser = FrameParser()
        out_frames = parser.feed(written_bytes)
        self.assertEqual(len(out_frames), 1)
        self.assertEqual(out_frames[0].msg_type, MessageType.COMMAND)
        self.assertEqual(json.loads(out_frames[0].payload.decode("utf-8"))["cmd"], "CAPTURE_SNAPSHOT")


class PortDiscoveryTests(unittest.TestCase):
    def test_auto_selects_ch340_when_com4_reassigned_to_com7(self):
        fake_ports = [
            SimpleNamespace(device="COM3", vid=0x8086, pid=0x1234, description="Intel AMT", hwid="PCI\\VEN_8086"),
            SimpleNamespace(
                device="COM7",
                vid=CH340_VID,
                pid=CH340_PID,
                description="USB-SERIAL CH340 (COM7)",
                hwid="USB\\VID_1a86&PID_7523\\5&1234",
            ),
        ]
        with patch("bridge.list_ports.comports", return_value=fake_ports):
            selected = resolve_serial_port(configured_port="COM4", auto_discover=True)
        self.assertEqual(selected, "COM7")

        # Case-insensitive HWID match even if vid/pid attributes are None
        hwid_only_port = [
            SimpleNamespace(device="COM9", vid=None, pid=None, description="CH340", hwid="USB\\vid_1a86&pid_7523"),
        ]
        self.assertTrue(is_ch340_port(hwid_only_port[0]))
        with patch("bridge.list_ports.comports", return_value=hwid_only_port):
            self.assertEqual(resolve_serial_port(configured_port="COM4", auto_discover=True), "COM9")

    def test_falls_back_to_configured_port_when_no_ch340_enumerated(self):
        non_ch340_ports = [
            SimpleNamespace(device="COM1", vid=None, pid=None, description="Communications Port", hwid="ACPI\\PNP0501"),
            SimpleNamespace(device="COM5", vid=0x10C4, pid=0xEA60, description="CP2102 USB", hwid="USB\\VID_10C4&PID_EA60"),
        ]
        with patch("bridge.list_ports.comports", return_value=non_ch340_ports):
            self.assertEqual(resolve_serial_port(configured_port="COM4", auto_discover=True), "COM4")

        with patch("bridge.list_ports.comports", return_value=[]):
            self.assertEqual(resolve_serial_port(configured_port="COM4", auto_discover=True), "COM4")

    def test_handles_multiple_ports_including_multiple_ch340_safely(self):
        multi_ports = [
            SimpleNamespace(device="COM10", vid=None, pid=None, description=None, hwid=None),
            SimpleNamespace(device="COM8", vid=0x1A86, pid=0x7523, description="USB-SERIAL CH340", hwid=""),
            SimpleNamespace(device="COM4", vid=0x1A86, pid=0x7523, description="USB-SERIAL CH340", hwid=""),
            SimpleNamespace(device="COM3", vid=0x0403, pid=0x6001, description="FTDI", hwid="USB\\VID_0403&PID_6001"),
        ]
        # Prefer configured COM4 when multiple CH340 adapters exist including COM4
        with patch("bridge.list_ports.comports", return_value=multi_ports):
            self.assertEqual(resolve_serial_port(configured_port="COM4", auto_discover=True), "COM4")
            # Otherwise deterministically pick sorted first CH340 when COM9 isn't present
            self.assertEqual(resolve_serial_port(configured_port="COM9", auto_discover=True), "COM4")

    def test_reconnect_rescan_cli_flags_and_dtr_rts_disabled(self):
        args = parse_args(["--port", "COM6", "--no-auto-discover"])
        self.assertEqual(args.com_port, "COM6")
        self.assertTrue(args.no_auto_discover)

        cfg = BridgeConfig(com_port="COM4", device_token="tok", auto_discover=True)
        bridge = UsbBridge(cfg)
        reassigned_ports = [
            SimpleNamespace(device="COM11", vid=0x1A86, pid=0x7523, description="CH340", hwid="USB\\VID_1A86&PID_7523")
        ]
        with patch("bridge.list_ports.comports", return_value=reassigned_ports):
            resolved = bridge._resolve_active_port()
        self.assertEqual(resolved, "COM11")
        self.assertEqual(bridge._active_port, "COM11")

        # Verify DTR=False and RTS=False when opening serial port
        mock_ser = MagicMock()
        with patch("bridge.serial.Serial", return_value=mock_ser):
            opened = bridge._open_serial("COM11")
        self.assertIs(opened, mock_ser)
        self.assertEqual(mock_ser.port, "COM11")
        self.assertFalse(mock_ser.dtr)
        self.assertFalse(mock_ser.rts)
        mock_ser.open.assert_called_once()


class PreviewFrameTests(unittest.TestCase):
    def test_preview_camera_frame_routes_to_camera_frame_and_evicts_stale(self):
        cfg = BridgeConfig(
            com_port="COM4",
            baud_rate=115200,
            backend_url="http://127.0.0.1:3000",
            device_id="WATCH-CAM-001",
            device_token="test-device-token-1234",
        )
        bridge = UsbBridge(cfg)
        mock_serial = MagicMock()
        mock_serial.is_open = True
        bridge._serial = mock_serial

        mock_resp = MagicMock()
        mock_resp.status_code = 200
        mock_resp.json.return_value = {"success": True, "commands": []}
        bridge.session = MagicMock()
        bridge.session.post.return_value = mock_resp

        jpeg = b"\xff\xd8\xff\xe0" + (b"PREVIEWDATA" * 8) + b"\xff\xd9"
        bridge.assembler.register_metadata(
            {
                "deviceId": "WATCH-CAM-001",
                "imageId": "PREVIEW-1",
                "totalBytes": len(jpeg),
                "totalChunks": 1,
                "width": 320,
                "height": 240,
                "crc16": crc16_ccitt(jpeg),
                "source": "manual",
            }
        )
        chunk_payload = make_camera_chunk("PREVIEW-1", 0, 1, len(jpeg), jpeg)
        bridge._handle_frame(ParsedFrame(msg_type=MessageType.CAMERA_FRAME, seq=50, payload=chunk_payload))

        bridge.session.post.assert_called_once()
        body = bridge.session.post.call_args.kwargs["json"]
        self.assertEqual(body["eventType"], "CAMERA_FRAME")
        self.assertEqual(body["payload"]["imageId"], "PREVIEW-1")
        # Preview frames must not increment permanent snapshot counter
        self.assertEqual(bridge._received_images, 0)
        self.assertIsNone(bridge._latest_preview_frame)


if __name__ == "__main__":
    unittest.main()

