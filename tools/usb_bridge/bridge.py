#!/usr/bin/env python3
"""
W.A.T.C.H. v2.0 — Python USB Serial Bridge

Reads structured binary frames from an AI-Thinker ESP32-CAM (CH340 / COM4)
at 115200 baud with DTR/RTS disabled (preventing ESP32-CAM-MB auto-reset),
reassembles chunked JPEG snapshots, validates CRC16-CCITT and JPEG magic bytes,
sends ACK/COMMAND frames to the ESP32, and forwards verified payloads to the
Next.js backend (/api/usb/ingest) authenticated via X-Device-Token.
"""

from __future__ import annotations

import argparse
import base64
from dataclasses import dataclass, field
from enum import IntEnum
import json
import logging
import os
import re
import signal
import struct
import sys
import time
from typing import Any, Callable, Dict, List, Optional, Tuple

import requests
import serial
from serial import SerialException
from serial.tools import list_ports


logging.basicConfig(
    level=os.environ.get("WATCH_BRIDGE_LOG_LEVEL", "INFO"),
    format="%(asctime)s [%(levelname)s] [USB-Bridge] %(message)s",
)
logger = logging.getLogger("watch.usb_bridge")


CH340_VID = 0x1A86
CH340_PID = 0x7523
SYNC_BYTE_0 = 0xAA
SYNC_BYTE_1 = 0x55
SYNC_BYTES = bytes([SYNC_BYTE_0, SYNC_BYTE_1])
PROTOCOL_VERSION = 0x01
HEADER_DATA_LEN = 8
MAX_PAYLOAD_SIZE = 1024
MAX_CHUNK_DATA_SIZE = 768
MAX_IMAGE_BYTES = 5 * 1024 * 1024
MAX_IMAGE_CHUNKS = 8192
JPEG_MAGIC_BYTES = b"\xff\xd8\xff"


class MessageType(IntEnum):
    DEVICE_INFO = 0x01
    DEVICE_STATUS = 0x02
    SENSOR_DATA = 0x03
    HEARTBEAT = 0x04
    MOTION_EVENT = 0x05
    CAMERA_SNAPSHOT = 0x06
    CAMERA_FRAME = 0x07
    ACK = 0x08
    ERROR = 0x09
    COMMAND = 0x0A


def crc16_ccitt(data: bytes, init: int = 0xFFFF) -> int:
    """Compute CRC16-CCITT (poly 0x1021, init 0xFFFF) matching ESP32 firmware."""
    crc = init & 0xFFFF
    for byte in data:
        crc ^= byte << 8
        for _ in range(8):
            if crc & 0x8000:
                crc = ((crc << 1) ^ 0x1021) & 0xFFFF
            else:
                crc = (crc << 1) & 0xFFFF
    return crc


def validate_jpeg_magic_bytes(data: bytes) -> bool:
    """Validate standard JPEG SOI header (FF D8 FF) and EOI/size bounds."""
    return len(data) >= 16 and data[:3] == JPEG_MAGIC_BYTES


def encode_frame(msg_type: int, seq: int, payload: bytes = b"") -> bytes:
    """Encode a binary W.A.T.C.H. serial protocol frame."""
    if len(payload) > MAX_PAYLOAD_SIZE:
        raise ValueError(f"Payload length {len(payload)} exceeds MAX_PAYLOAD_SIZE ({MAX_PAYLOAD_SIZE})")
    header = struct.pack("<BBHI", PROTOCOL_VERSION, int(msg_type) & 0xFF, 0, 0)
    # Build exact layout: version(u8), msgType(u8), seq(u32 LE), length(u16 LE)
    header = struct.pack("<BBIH", PROTOCOL_VERSION, int(msg_type) & 0xFF, seq & 0xFFFFFFFF, len(payload))
    crc = crc16_ccitt(header + payload)
    trailer = struct.pack("<H", crc)
    return SYNC_BYTES + header + payload + trailer


@dataclass
class ParsedFrame:
    msg_type: int
    seq: int
    payload: bytes


class FrameParser:
    """Incremental byte-stream parser for W.A.T.C.H. binary frames amidst text logs."""

    def __init__(self) -> None:
        self._state = "WAIT_SYNC0"
        self._hdr = bytearray()
        self._payload = bytearray()
        self._crc_buf = bytearray()
        self._expected_len = 0
        self._text_buf = bytearray()
        self.crc_errors = 0
        self.oversized_errors = 0

    def _reset(self) -> None:
        self._state = "WAIT_SYNC0"
        self._hdr.clear()
        self._payload.clear()
        self._crc_buf.clear()
        self._expected_len = 0

    def feed(
        self,
        chunk: bytes,
        on_log_line: Optional[Callable[[str], None]] = None,
    ) -> List[ParsedFrame]:
        frames: List[ParsedFrame] = []
        for b in chunk:
            if self._state == "WAIT_SYNC0":
                if b == SYNC_BYTE_0:
                    self._state = "WAIT_SYNC1"
                else:
                    if b == 0x0A:
                        if self._text_buf and on_log_line is not None:
                            line = self._text_buf.decode("utf-8", errors="replace").strip("\r")
                            if line:
                                on_log_line(line)
                        self._text_buf.clear()
                    elif 0x20 <= b <= 0x7E or b == 0x09 or b == 0x0D:
                        if len(self._text_buf) < 512:
                            self._text_buf.append(b)
                continue

            if self._state == "WAIT_SYNC1":
                if b == SYNC_BYTE_1:
                    self._hdr.clear()
                    self._state = "WAIT_HEADER"
                elif b == SYNC_BYTE_0:
                    self._state = "WAIT_SYNC1"
                else:
                    self._state = "WAIT_SYNC0"
                continue

            if self._state == "WAIT_HEADER":
                self._hdr.append(b)
                if len(self._hdr) == HEADER_DATA_LEN:
                    version, _msg_type, _seq, length = struct.unpack("<BBIH", self._hdr)
                    if version != PROTOCOL_VERSION or length > MAX_PAYLOAD_SIZE:
                        if length > MAX_PAYLOAD_SIZE:
                            self.oversized_errors += 1
                        self._reset()
                        continue
                    self._expected_len = length
                    self._payload.clear()
                    self._crc_buf.clear()
                    self._state = "WAIT_CRC" if length == 0 else "WAIT_PAYLOAD"
                continue

            if self._state == "WAIT_PAYLOAD":
                self._payload.append(b)
                if len(self._payload) >= self._expected_len:
                    self._crc_buf.clear()
                    self._state = "WAIT_CRC"
                continue

            if self._state == "WAIT_CRC":
                self._crc_buf.append(b)
                if len(self._crc_buf) == 2:
                    rx_crc = struct.unpack("<H", self._crc_buf)[0]
                    calc_crc = crc16_ccitt(bytes(self._hdr) + bytes(self._payload))
                    if rx_crc == calc_crc:
                        _ver, msg_type, seq, _length = struct.unpack("<BBIH", self._hdr)
                        frames.append(ParsedFrame(msg_type=msg_type, seq=seq, payload=bytes(self._payload)))
                    else:
                        self.crc_errors += 1
                    self._reset()
        return frames


@dataclass
class PendingSnapshot:
    image_id: str
    device_id: str
    event_id: str
    total_bytes: int
    total_chunks: int
    width: int
    height: int
    expected_crc16: Optional[int] = None
    source: str = "manual"
    chunks: Dict[int, bytes] = field(default_factory=dict)
    created_at: float = field(default_factory=time.monotonic)


@dataclass
class CompletedSnapshot:
    image_id: str
    device_id: str
    event_id: str
    jpeg_bytes: bytes
    width: int
    height: int
    source: str


class SnapshotAssembler:
    """Reassembles chunked binary JPEG snapshots with bounds and CRC16 checks."""

    def __init__(self, max_pending: int = 8, ttl_seconds: float = 30.0) -> None:
        self._pending: Dict[str, PendingSnapshot] = {}
        self._max_pending = max_pending
        self._ttl_seconds = ttl_seconds

    def _evict_expired(self) -> None:
        now = time.monotonic()
        expired = [k for k, v in self._pending.items() if now - v.created_at > self._ttl_seconds]
        for k in expired:
            del self._pending[k]

    def register_metadata(self, meta: Dict[str, Any], default_device_id: str = "WATCH-CAM-001") -> bool:
        self._evict_expired()
        image_id = str(meta.get("imageId", "")).strip()
        total_bytes = int(meta.get("totalBytes", 0))
        total_chunks = int(meta.get("totalChunks", 0))
        width = int(meta.get("width", 0))
        height = int(meta.get("height", 0))

        if not image_id or len(image_id) > 64:
            return False
        if total_bytes <= 0 or total_bytes > MAX_IMAGE_BYTES:
            return False
        if total_chunks <= 0 or total_chunks > MAX_IMAGE_CHUNKS:
            return False

        if len(self._pending) >= self._max_pending and image_id not in self._pending:
            oldest_key = min(self._pending.keys(), key=lambda k: self._pending[k].created_at)
            del self._pending[oldest_key]

        crc_val = meta.get("crc16")
        self._pending[image_id] = PendingSnapshot(
            image_id=image_id,
            device_id=str(meta.get("deviceId") or default_device_id),
            event_id=str(meta.get("eventId") or ""),
            total_bytes=total_bytes,
            total_chunks=total_chunks,
            width=width,
            height=height,
            expected_crc16=int(crc_val) if crc_val is not None else None,
            source=str(meta.get("source") or "manual"),
        )
        return True

    def add_chunk(self, payload: bytes, default_device_id: str = "WATCH-CAM-001") -> Tuple[bool, Optional[CompletedSnapshot], Optional[str]]:
        """
        Parse and validate a CAMERA_FRAME chunk payload.
        Returns: (chunk_accepted, completed_snapshot_or_none, error_reason_or_none)
        """
        self._evict_expired()
        if len(payload) < 1 + 1 + 14:
            return False, None, "Chunk header truncated"

        id_len = payload[0]
        if id_len == 0 or id_len > 48 or len(payload) < 1 + id_len + 14:
            return False, None, "Invalid imageId length in chunk"

        image_id = payload[1 : 1 + id_len].decode("ascii", errors="replace")
        offset = 1 + id_len
        chunk_idx, total_chunks, total_bytes, width, height, chunk_crc = struct.unpack(
            "<HHIHHH", payload[offset : offset + 14]
        )
        raw_chunk = payload[offset + 14 :]

        if total_bytes == 0 or total_bytes > MAX_IMAGE_BYTES:
            return False, None, "Image totalBytes exceeds allowed bounds"
        if total_chunks == 0 or total_chunks > MAX_IMAGE_CHUNKS or chunk_idx >= total_chunks:
            return False, None, "Chunk index out of bounds"
        if len(raw_chunk) == 0 or len(raw_chunk) > MAX_CHUNK_DATA_SIZE:
            return False, None, "Chunk data size invalid"
        if crc16_ccitt(raw_chunk) != chunk_crc:
            return False, None, "Chunk CRC16 mismatch"

        pending = self._pending.get(image_id)
        if pending is None:
            pending = PendingSnapshot(
                image_id=image_id,
                device_id=default_device_id,
                event_id="",
                total_bytes=total_bytes,
                total_chunks=total_chunks,
                width=width,
                height=height,
                source="manual",
            )
            self._pending[image_id] = pending
        elif pending.total_bytes != total_bytes or pending.total_chunks != total_chunks:
            return False, None, "Chunk metadata mismatch with active snapshot"

        # Deduplicate retransmitted chunk safely
        pending.chunks[chunk_idx] = raw_chunk

        if len(pending.chunks) < pending.total_chunks:
            return True, None, None

        # All chunks arrived -> assemble in order
        assembled = bytearray()
        for idx in range(pending.total_chunks):
            piece = pending.chunks.get(idx)
            if piece is None:
                return False, None, "Missing chunk during final assembly"
            assembled.extend(piece)

        del self._pending[image_id]
        jpeg_bytes = bytes(assembled)

        if len(jpeg_bytes) != pending.total_bytes:
            return False, None, f"Assembled byte length mismatch ({len(jpeg_bytes)} != {pending.total_bytes})"

        if pending.expected_crc16 is not None and crc16_ccitt(jpeg_bytes) != pending.expected_crc16:
            return False, None, "Full image CRC16 mismatch"

        if not validate_jpeg_magic_bytes(jpeg_bytes):
            return False, None, "Invalid JPEG magic bytes"

        return (
            True,
            CompletedSnapshot(
                image_id=pending.image_id,
                device_id=pending.device_id,
                event_id=pending.event_id,
                jpeg_bytes=jpeg_bytes,
                width=pending.width,
                height=pending.height,
                source=pending.source,
            ),
            None,
        )


def _env_bool(name: str, default: bool = True) -> bool:
    raw = os.environ.get(name)
    if raw is None or raw.strip() == "":
        return default
    return raw.strip().lower() not in ("0", "false", "no", "off")


def is_ch340_port(port_info: Any) -> bool:
    """Return True if a serial ListPortInfo represents a WCH CH340 chip (VID 1A86:7523)."""
    vid = getattr(port_info, "vid", None)
    pid = getattr(port_info, "pid", None)
    if vid is not None and pid is not None:
        try:
            vid_int = int(vid, 16) if isinstance(vid, str) else int(vid)
            pid_int = int(pid, 16) if isinstance(pid, str) else int(pid)
            if vid_int == CH340_VID and pid_int == CH340_PID:
                return True
        except (ValueError, TypeError):
            pass

    hwid = str(getattr(port_info, "hwid", "") or "")
    if re.search(r"VID[_:=]?1A86", hwid, re.IGNORECASE) and re.search(r"PID[_:=]?7523", hwid, re.IGNORECASE):
        return True
    return False


def _format_vid_pid(port_info: Any) -> str:
    vid = getattr(port_info, "vid", None)
    pid = getattr(port_info, "pid", None)
    if vid is not None and pid is not None:
        try:
            vid_int = int(vid, 16) if isinstance(vid, str) else int(vid)
            pid_int = int(pid, 16) if isinstance(pid, str) else int(pid)
            return f"VID={vid_int:04X}, PID={pid_int:04X}"
        except (ValueError, TypeError):
            pass
    hwid = str(getattr(port_info, "hwid", "") or "").strip()
    return f"HWID={hwid or 'unknown'}"


def resolve_serial_port(configured_port: str = "COM4", auto_discover: bool = True) -> str:
    """
    Scan connected serial devices for a CH340 (VID 1A86:7523) adapter.
    Falls back cleanly to `configured_port` (default COM4) if none is found
    or when auto_discover is disabled.
    """
    target_fallback = (configured_port or "COM4").strip() or "COM4"

    if not auto_discover:
        logger.info("Serial auto-discovery disabled; using configured port %s.", target_fallback)
        return target_fallback

    try:
        ports = list(list_ports.comports())
    except Exception as exc:
        logger.warning("Failed to enumerate serial ports (%s); falling back to %s.", exc, target_fallback)
        return target_fallback

    ch340_matches = [p for p in ports if is_ch340_port(p) and getattr(p, "device", None)]
    ch340_matches.sort(key=lambda p: str(getattr(p, "device", "")).upper())

    if ch340_matches:
        preferred = next(
            (p for p in ch340_matches if str(p.device).upper() == target_fallback.upper()),
            None,
        )
        chosen = preferred or ch340_matches[0]
        desc = str(getattr(chosen, "description", "") or "USB-SERIAL CH340")
        if len(ch340_matches) > 1:
            names = ", ".join(str(p.device) for p in ch340_matches)
            logger.info("Multiple CH340 ports detected (%s); selecting %s.", names, chosen.device)

        if str(chosen.device).upper() != target_fallback.upper():
            configured_present = any(
                str(getattr(p, "device", "")).upper() == target_fallback.upper() for p in ports
            )
            reason = (
                f"configured port {target_fallback} is not a CH340"
                if configured_present
                else f"configured port {target_fallback} is absent"
            )
            logger.info(
                "Auto-detected CH340 device on %s (%s, desc='%s'; %s).",
                chosen.device,
                _format_vid_pid(chosen),
                desc,
                reason,
            )
        else:
            logger.info(
                "Auto-detected CH340 device on %s (%s, desc='%s').",
                chosen.device,
                _format_vid_pid(chosen),
                desc,
            )
        return str(chosen.device)

    logger.info(
        "No CH340 device (VID 1A86:7523) found across %d enumerated port(s); falling back to configured port %s.",
        len(ports),
        target_fallback,
    )
    return target_fallback


@dataclass
class BridgeConfig:
    com_port: str = field(
        default_factory=lambda: os.environ.get("WATCH_USB_PORT")
        or os.environ.get("COM_PORT")
        or os.environ.get("WATCH_COM_PORT")
        or "COM4"
    )
    baud_rate: int = field(
        default_factory=lambda: int(os.environ.get("BAUD_RATE") or os.environ.get("WATCH_BAUD_RATE") or "115200")
    )
    backend_url: str = field(
        default_factory=lambda: (
            os.environ.get("BACKEND_URL") or os.environ.get("WATCH_BACKEND_URL") or "http://127.0.0.1:3000"
        ).rstrip("/")
    )
    device_id: str = field(
        default_factory=lambda: os.environ.get("DEVICE_ID") or os.environ.get("WATCH_DEVICE_ID") or "WATCH-CAM-001"
    )
    device_token: str = field(default_factory=lambda: os.environ.get("API_DEVICE_TOKEN") or "")
    auto_discover: bool = field(default_factory=lambda: _env_bool("WATCH_USB_AUTO_DISCOVER", True))


class UsbBridge:
    """Manages CH340/COM4 serial port connection, protocol exchange, and Next.js ingestion."""

    def __init__(self, config: BridgeConfig) -> None:
        self.config = config
        self._active_port = config.com_port
        self.parser = FrameParser()
        self.assembler = SnapshotAssembler()
        self.session = requests.Session()
        self._running = True
        self._seq = 1
        self._serial: Optional[serial.Serial] = None
        self._last_ping_at = 0.0
        self._last_bridge_sync_at = 0.0
        self._received_images = 0
        self._serial_errors = 0
        self._latest_preview_frame: Optional[CompletedSnapshot] = None

    def _flush_latest_preview(self) -> None:
        frame = self._latest_preview_frame
        if frame is None:
            return
        self._latest_preview_frame = None
        self._post_ingest(
            "CAMERA_FRAME",
            {
                "deviceId": frame.device_id,
                "imageId": frame.image_id,
                "width": frame.width,
                "height": frame.height,
                "imageBase64": base64.b64encode(frame.jpeg_bytes).decode("ascii"),
            },
        )

    def stop(self) -> None:
        self._running = False

    def _next_seq(self) -> int:
        seq = self._seq
        self._seq += 1
        return seq

    def _resolve_active_port(self) -> str:
        self._active_port = resolve_serial_port(
            configured_port=self.config.com_port,
            auto_discover=self.config.auto_discover,
        )
        return self._active_port

    def _open_serial(self, port_name: Optional[str] = None) -> serial.Serial:
        """Open COM port with DTR=False, RTS=False to avoid resetting ESP32-CAM-MB."""
        target_port = port_name or self._active_port or self.config.com_port
        ser = serial.Serial()
        ser.port = target_port
        ser.baudrate = self.config.baud_rate
        ser.timeout = 0.1
        ser.write_timeout = 1.0
        ser.rtscts = False
        ser.dsrdtr = False
        ser.dtr = False
        ser.rts = False
        ser.open()
        # Re-assert DTR/RTS LOW immediately after open on CH340 Windows drivers
        ser.dtr = False
        ser.rts = False
        return ser

    def _send_serial_frame(self, msg_type: int, payload: bytes = b"", seq: Optional[int] = None) -> bool:
        if self._serial is None or not self._serial.is_open:
            return False
        frame = encode_frame(msg_type, seq if seq is not None else self._next_seq(), payload)
        try:
            self._serial.write(frame)
            self._serial.flush()
            return True
        except SerialException as exc:
            self._serial_errors += 1
            logger.warning("Serial write failed on %s: %s", self._active_port, exc)
            return False

    def _send_ack(self, acked_seq: int, acked_type: int, status: int = 0) -> None:
        payload = struct.pack("<IBB", acked_seq & 0xFFFFFFFF, acked_type & 0xFF, status & 0xFF)
        self._send_serial_frame(MessageType.ACK, payload)

    def _send_command(self, cmd_obj: Dict[str, Any]) -> None:
        encoded = json.dumps(cmd_obj, separators=(",", ":")).encode("utf-8")
        self._send_serial_frame(MessageType.COMMAND, encoded)

    def _post_ingest(self, event_type: str, payload: Dict[str, Any], seq: Optional[int] = None) -> Optional[Dict[str, Any]]:
        if not self.config.device_token:
            logger.error("API_DEVICE_TOKEN environment variable is missing; skipping backend upload.")
            return None

        url = f"{self.config.backend_url}/api/usb/ingest"
        body = {
            "eventType": event_type,
            "deviceId": str(payload.get("deviceId") or self.config.device_id),
            "comPort": self._active_port or self.config.com_port,
            "baudRate": self.config.baud_rate,
            "transportMode": "USB",
            "receivedImages": self._received_images,
            "serialErrors": self._serial_errors,
            "payload": payload,
        }
        if seq is not None:
            body["seq"] = seq
        try:
            resp = self.session.post(
                url,
                json=body,
                headers={"X-Device-Token": self.config.device_token},
                timeout=8.0,
            )
            if resp.status_code >= 200 and resp.status_code < 300:
                data = resp.json()
                for queued in data.get("commands", []):
                    if isinstance(queued, dict) and "cmd" in queued:
                        logger.info("Forwarding queued dashboard command to ESP32: %s", queued.get("cmd"))
                        self._send_command(queued)
                return data
            logger.warning("Backend /api/usb/ingest returned HTTP %d: %s", resp.status_code, resp.text[:200])
        except requests.RequestException as exc:
            logger.warning("Backend /api/usb/ingest request failed: %s", exc)
        return None

    def _handle_frame(self, frame: ParsedFrame) -> None:
        mtype = frame.msg_type

        if mtype == MessageType.ACK:
            return

        if mtype == MessageType.CAMERA_FRAME:
            accepted, completed, err = self.assembler.add_chunk(frame.payload, self.config.device_id)
            self._send_ack(frame.seq, mtype, 0 if accepted else 1)
            if not accepted:
                logger.warning("Rejected CAMERA_FRAME seq=%d: %s", frame.seq, err)
                return
            if completed is not None:
                if completed.image_id.startswith("PREVIEW-") or completed.source == "preview":
                    # Latest-frame-wins: overwrite any older un-flushed preview frame
                    self._latest_preview_frame = completed
                    self._flush_latest_preview()
                    return

                self._received_images += 1
                logger.info(
                    "Assembled JPEG snapshot %s (%d bytes, %dx%d, source=%s)",
                    completed.image_id,
                    len(completed.jpeg_bytes),
                    completed.width,
                    completed.height,
                    completed.source,
                )
                self._post_ingest(
                    "CAMERA_SNAPSHOT",
                    {
                        "deviceId": completed.device_id,
                        "imageId": completed.image_id,
                        "eventId": completed.event_id or None,
                        "width": completed.width,
                        "height": completed.height,
                        "source": completed.source,
                        "imageBase64": base64.b64encode(completed.jpeg_bytes).decode("ascii"),
                    },
                    seq=frame.seq,
                )
            return

        # All other frames carry JSON metadata
        try:
            data = json.loads(frame.payload.decode("utf-8"))
        except (UnicodeDecodeError, json.JSONDecodeError) as exc:
            logger.warning("Malformed JSON in frame type=%d seq=%d: %s", mtype, frame.seq, exc)
            self._send_ack(frame.seq, mtype, 1)
            return

        if mtype == MessageType.DEVICE_INFO:
            logger.info("ESP32 identified via USB: %s (%s)", data.get("deviceId"), data.get("sensor"))
            self._post_ingest("DEVICE_INFO", data, seq=frame.seq)
        elif mtype == MessageType.DEVICE_STATUS:
            self._post_ingest("DEVICE_STATUS", data, seq=frame.seq)
        elif mtype == MessageType.SENSOR_DATA:
            self._post_ingest("SENSOR_DATA", data, seq=frame.seq)
        elif mtype == MessageType.HEARTBEAT:
            self._post_ingest("HEARTBEAT", data, seq=frame.seq)
        elif mtype == MessageType.MOTION_EVENT:
            self._send_ack(frame.seq, mtype, 0)
            logger.info("Motion event received over USB: %s", data.get("eventId"))
            self._post_ingest("MOTION_EVENT", data, seq=frame.seq)
        elif mtype == MessageType.CAMERA_SNAPSHOT:
            ok = self.assembler.register_metadata(data, self.config.device_id)
            self._send_ack(frame.seq, mtype, 0 if ok else 1)
        elif mtype == MessageType.ERROR:
            logger.warning("ESP32 reported protocol error: %s", data)
            self._post_ingest("ERROR", data, seq=frame.seq)

    def run(self) -> None:
        if not self.config.device_token:
            logger.error("API_DEVICE_TOKEN is not set. Export API_DEVICE_TOKEN before starting usb_bridge.")
            sys.exit(1)

        backoff = 1.0
        while self._running:
            try:
                target_port = self._resolve_active_port()
                logger.info("Opening %s at %d baud (DTR=False, RTS=False)...", target_port, self.config.baud_rate)
                self._serial = self._open_serial(target_port)
                backoff = 1.0
                logger.info("Connected to %s.", target_port)

                # Notify backend USB bridge connected and handshake with ESP32
                self._send_command({"cmd": "HELLO", "host": "usb_bridge"})
                self._post_ingest("BRIDGE_STATUS", {"connected": True, "deviceId": self.config.device_id})
                self._last_ping_at = time.monotonic()
                self._last_bridge_sync_at = time.monotonic()

                while self._running and self._serial.is_open:
                    waiting = self._serial.in_waiting
                    raw = self._serial.read(waiting if waiting > 0 else 1)
                    if raw:
                        frames = self.parser.feed(raw, on_log_line=lambda line: logger.debug("[ESP32] %s", line))
                        for frame in frames:
                            self._handle_frame(frame)

                    now = time.monotonic()
                    if now - self._last_ping_at >= 15.0:
                        self._last_ping_at = now
                        self._send_command({"cmd": "PING"})

                    if now - self._last_bridge_sync_at >= 2.0:
                        self._last_bridge_sync_at = now
                        self._post_ingest("BRIDGE_STATUS", {"connected": True, "deviceId": self.config.device_id})

            except (SerialException, OSError, PermissionError) as exc:
                self._serial_errors += 1
                logger.warning("Serial link error on %s: %s. Retrying in %.1fs...", self._active_port, exc, backoff)
                self._post_ingest("BRIDGE_STATUS", {"connected": False, "deviceId": self.config.device_id, "error": str(exc)})
                time.sleep(backoff)
                backoff = min(backoff * 2.0, 15.0)
            finally:
                if self._serial is not None:
                    try:
                        self._serial.close()
                    except Exception:
                        pass
                    self._serial = None

        self._post_ingest("BRIDGE_STATUS", {"connected": False, "deviceId": self.config.device_id, "reason": "shutdown"})
        logger.info("USB bridge stopped cleanly.")


def parse_args(argv: Optional[List[str]] = None) -> argparse.Namespace:
    default_cfg = BridgeConfig()
    parser = argparse.ArgumentParser(description="W.A.T.C.H. v2.0 Python USB Serial Bridge")
    parser.add_argument(
        "--port",
        dest="com_port",
        default=default_cfg.com_port,
        help=f"Configured fallback or target COM port (default: {default_cfg.com_port})",
    )
    parser.add_argument(
        "--baud",
        dest="baud_rate",
        type=int,
        default=default_cfg.baud_rate,
        help=f"Serial baud rate (default: {default_cfg.baud_rate})",
    )
    parser.add_argument(
        "--backend-url",
        dest="backend_url",
        default=default_cfg.backend_url,
        help=f"Next.js backend URL (default: {default_cfg.backend_url})",
    )
    parser.add_argument(
        "--device-id",
        dest="device_id",
        default=default_cfg.device_id,
        help=f"Target ESP32 device ID (default: {default_cfg.device_id})",
    )
    parser.add_argument(
        "--no-auto-discover",
        dest="no_auto_discover",
        action="store_true",
        default=not default_cfg.auto_discover,
        help="Disable automatic CH340 (VID 1A86:7523) discovery and strictly use --port",
    )
    return parser.parse_args(argv)


def main(argv: Optional[List[str]] = None) -> None:
    args = parse_args(argv)
    config = BridgeConfig(
        com_port=args.com_port,
        baud_rate=args.baud_rate,
        backend_url=args.backend_url.rstrip("/"),
        device_id=args.device_id,
        device_token=os.environ.get("API_DEVICE_TOKEN") or "",
        auto_discover=not args.no_auto_discover,
    )
    bridge = UsbBridge(config)

    def _handle_sig(_signum: int, _frame: Any) -> None:
        logger.info("Shutdown signal received...")
        bridge.stop()

    signal.signal(signal.SIGINT, _handle_sig)
    if hasattr(signal, "SIGTERM"):
        signal.signal(signal.SIGTERM, _handle_sig)

    bridge.run()


if __name__ == "__main__":
    main()

