# ALIENTEK DP100 Web Console

**English** | [日本語](README.ja.md)

A web console that controls and monitors the Alientek DP100 (ATK-DP100) power supply **directly from the browser**.
It talks to the USB-HID device through the WebHID API, so no backend server is needed.

**Live page: <https://takustaqu.github.io/dp100webdash/>** (open it in Chrome or Edge)

The protocol layer is an independent TypeScript implementation informed by
[palzhj/pydp100](https://github.com/palzhj/pydp100),
[lessu/open_dp100](https://github.com/lessu/open_dp100) and
[scottbez1/webdp100](https://github.com/scottbez1/webdp100).
It is tested against real-device captures recorded in pydp100.

## Requirements

- **Chrome / Edge (desktop)**: WebHID is not available in Safari or Firefox
- Served from `http://localhost` or over HTTPS (WebHID requires a secure context)
- Node.js 22.13 or later
- pnpm 11 (with `corepack enable`, the version pinned in `package.json` is used)

## Getting started

```bash
pnpm install
pnpm dev
```

Open the printed `http://localhost:5173` in Chrome or Edge, then:

1. Connect the DP100 to the PC with a **USB-A ↔ USB-A** cable
2. Put the unit in **USBD** mode (double-tap ◀ to switch between USBD and USBH; USBD is the usual default)
3. Click "Connect" and pick `ATK-DP100` in the browser's device chooser

Once granted, the device reconnects automatically whenever the page is opened.

On Linux the HID device is owned by root. Copy `99-atk-dp100.rules` from the pydp100 repository to
`/etc/udev/rules.d/` and run `sudo udevadm control --reload-rules`. macOS and Windows need no setup.

### Other commands

```bash
pnpm test    # verify the protocol layer against real-device captures
pnpm build   # type check + production build (dist/ can be hosted as static files)
```

## Features

| Panel | What it does |
| --- | --- |
| Readings | Output voltage / current / power, input voltage, body temperature, output ceiling, internal 5 V |
| Trend chart | Pick any of output V / A / W, input voltage, output ceiling, internal 5 V, body temperature and temperature 2. Shown together with one axis per unit (V, A, W, ℃). Ranges from 30 s to the whole session |
| CSV log | Records at a chosen interval and downloads as CSV |
| Output settings | Voltage, current limit, OVP and OCP (number fields and sliders), output ON/OFF, output current warning, instant-apply mode |
| Presets | Reads the unit's 10 built-in slots on connect. "Apply" takes effect immediately and keeps the output ON/OFF state. Read-only |
| Device settings | Shows backlight / buzzer / OPP / OTP, under "Settings" in the header. Read-only (see below) |

### Instant-apply mode

Turn on "Apply instantly" in the Output settings header to write changes to the unit without pressing "Apply"
(the choice is saved in localStorage).

- Sliders write the newest position about every 0.2 s while you drag, then confirm the output followed when you release
- Number fields write only when committed: Enter, leaving the field, or the arrow keys. Values typed on the way
  (the "2" on the way to "24", or the "3" on the way to an OVP of "30") are never sent
- Voltages above what the input supports (voMax) and invalid values are never written

### Output current warning and WebApp presets

In Output settings, enable "Output current warning", enter a threshold (A) and press "Apply". When the measured
current stays at or above the threshold for 1 second, the current card in Readings shows a warning. It clears once
the current drops below the threshold. Applying only the warning settings does not write anything to the DP100.

Saving under a name in the "WebApp presets" tab of Presets stores the applied voltage, current limit, OVP and OCP,
plus the warning's on/off state and threshold, in this browser. "Apply" recalls the values and keeps the output
ON/OFF state. Recalling a device preset keeps the browser's current-warning settings.

### Language and theme

"Settings" in the header switches between 日本語 / English and light / dark. Both default to "Auto": the language
follows `navigator.language` and the theme follows `prefers-color-scheme`, reacting to OS changes without a reload.
An explicit choice is saved in localStorage and used from then on.

All strings live in one file, `src/i18n/messages.ts`. The Japanese catalogue defines the keys and the English one is
typed `Record<MessageKey, string>`, so a missing translation is a type error.

## Layout

```
src/
├── dp100/
│   ├── crc16.ts      CRC-16/MODBUS
│   ├── protocol.ts   frame encoding/decoding, payload layout per opcode
│   ├── device.ts     WebHID transport (request serialization, timeouts)
│   └── output.ts     setpoint writes, readback checks, output-follow check
├── composables/
│   ├── useDp100.ts   connection state, polling, trend buffer
│   ├── useLogger.ts  CSV recording
│   └── useTheme.ts   light / dark (follows the system)
├── i18n/             Japanese / English strings (follows the system)
└── components/       Vue components
```

`src/dp100/` does not depend on Vue, so other UIs can reuse it as is.

## Protocol notes

Each exchange is one fixed 64-byte HID report (no report ID) in each direction. Little-endian.

```
| 0         | 1      | 2        | 3   | 4 .. 4+len-1 | +0     | +1     |
| direction | opcode | reserved | len | data         | crc lo | crc hi |
```

- direction: `0xFB` = host → device, `0xFA` = device → host
- CRC-16/MODBUS over everything up to the end of data. A received frame checks out to 0 when the CRC is included
- Main opcodes: `0x10` DEVICE_INFO / `0x30` BASIC_INFO / `0x35` BASIC_SET / `0x40` SYSTEM_INFO

In `BASIC_SET`, the low 4 bits of the first byte (index) are the preset number and the high bits are flags.

| index | Meaning |
| --- | --- |
| `0x80` (len=1) | Read the active preset |
| `0x00`–`0x09` (len=1) | Read the given slot |
| `0x20 \| n` (len=10) | Overwrite slot n (takes effect immediately if it is the active slot) |
| `0xA0 \| n` (len=10) | Overwrite slot n and make it active: **does not work on real hardware** |

**Observed on hardware**: writing with the activation flag (`0x80` / `0xA0`) does not change the running output
(observed before the read-after-write issue below was found, and not re-tested since). Worse, the `0x80` readback
returns the written values, so the readback cannot tell whether anything took effect (the stored value says 15 V
while the output sits at 0 V).

So this implementation applies a preset only by **writing its values to the active slot with `0x20`** (the same
path as the Apply button), which is the only path pydp100 uses to drive the output on real hardware. It never
changes which slot is selected on the unit and offers no way to save into slots (presets are read-only).

**Reading right after a write (important)**: if BASIC_SET is read (`0x35`) within about 20 ms of the ACK for a
`0x20` write, the unit stores the values and the readback returns them, but **the output does not move to them**.
Measured on hardware (no load):

| Gap between write and readback | Output followed |
| --- | --- |
| ~3 ms | 2 / 12 |
| 20 ms | 8 / 10 |
| 50 ms or more | 10 / 10 |
| No readback, or BASIC_INFO (`0x30`) only | 16 / 16 |

The transport in `device.ts` therefore sends a BASIC_SET read **at least 100 ms** after the previous write. It waits
inside the request queue, so every path, polling included, respects the gap. The behaviour once described as
"an accepted write sometimes leaves the output where it was; stepping 1 mV away and back recovers it" was caused
by this read timing.

Other behaviour seen on hardware:

- **Truncation to 10 units**: setpoints are stored truncated to 10 units (9539 mV → 9530 mV). Readback checks
  allow for this, and the form sends voltage and OVP rounded to 10 mV
- **Slow downward steps**: with no load, the output takes up to about 500 ms to come down. `applySettings()`
  checks whether the output followed every 250 ms, up to 4 times, and only then re-latches by stepping 1 mV away
  and back (constant-current operation and an input too low to reach the setpoint are normal and excluded)
- **Output ceiling (voMax)**: the output cannot exceed the voMax set by the input voltage, so higher voltages are
  not written

The first byte of the response to a BASIC_SET write signals accept/reject. Ignoring it makes a rejected write look
like "nothing happened", so the UI reports it as an error.

### Link reliability

- Requests are serialized and handled one exchange at a time (the DP100 answers each request once)
- BASIC_SET reads are sent at least 100 ms after the previous write (see above)
- Responses are matched on the **expected payload length** as well as the opcode. A BASIC_SET read response
  (len=10) and a write ACK (len=1) share opcode 0x35, so a late reply to a timed-out request must not be handed to
  the next request. Mismatched frames are dropped as stale
- While connected, hover the status dot at the top left of the header to see the running totals of CRC errors,
  timeouts and stale drops (CRC / TO / ST)

### Debugging

Set `localStorage.dp100Debug = '1'` in the browser console and reload: every frame sent and received is logged
to the console in hex.

### Open questions

- **SYSTEM_INFO layout**: pydp100 and open_dp100 read it as a packed 6-byte struct (blk\@0, opp\@1, opt\@3,
  vol\@5). The real-device capture has an 8-byte payload, and that reading gives an impossible OPP of 665.6 W.
  Read as `{u8 blk; u16 opp; u16 opt; u8 vol;}` with natural alignment (offsets 0/2/4/6, size 8), OPP comes out at
  105.0 W, which matches the DP100's rated maximum, so this implementation uses that layout. The UI shows the raw
  bytes so you can check against your unit.
- **SYSTEM_SET (0x45)**: no reference implementation has verified its payload on hardware. An implementation that
  assumed the SYSTEM_INFO layout failed to write on the real unit, so the write path was removed and device settings
  are read-only.
- **out_mode / work_st values**: their meanings are unknown, so the UI shows the raw numbers alongside.

## License and acknowledgements

The code in this project is under the [MIT License](LICENSE).

The following projects helped in understanding the protocol. **No code was copied from them**: only factual protocol
information (frame structure, opcodes, field offsets) was used, and this implementation was written independently.

- [lessu/open_dp100](https://github.com/lessu/open_dp100): protocol analysis documents (no license stated)
- [palzhj/pydp100](https://github.com/palzhj/pydp100): Python implementation (no license stated)
- [scottbez1/webdp100](https://github.com/scottbez1/webdp100): WebHID implementation (Apache-2.0 per its README)

The test vectors in `test/protocol.test.ts` use real-device captures (bytes sent by a DP100) recorded in pydp100's
source comments.

No udev rule for Linux is bundled; see `99-atk-dp100.rules` in the pydp100 repository.
