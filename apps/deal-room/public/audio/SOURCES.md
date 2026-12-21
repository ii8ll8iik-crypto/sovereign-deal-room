# Vault Unlock Audio Sources & Mastering Log

All audio stems in `vault-unlock.mp3` are derived exclusively from verified **CC0 1.0 Public Domain** recordings from Freesound (zero synthesis, zero third-party samples).

## Source Recordings (CC0 1.0)

| Role | Freesound Title / File | Creator | URL | Raw Format | Trimmed Segments Used |
| --- | --- | --- | --- | --- | --- |
| **Stem 1 — Key Seat** | `342705__spacejoe__lock-3-insert-key-2.wav` | `spacejoe` | https://freesound.org/people/spacejoe/sounds/342705/ | 44.1 kHz, 32-bit float, stereo (0.360s) | `0.099s – 0.260s` (`161.0 ms`; internal seat transient at `0.23348s`; Variant B trims end to `0.256s`) |
| **Stem 2A — Lock-Turn Detents** | `370345__zott820__mosin-nagant-bolt-action-cycle.wav` | `zott820` | https://freesound.org/people/zott820/sounds/370345/ | 48 kHz, 16-bit PCM, stereo (14.196s) | D1: `4.860s – 4.906s` (`46.0 ms`)<br>D2: `12.713s – 12.761s` (`48.0 ms`)<br>D3: `12.761s – 12.845s` (`84.0 ms`) |
| **Stem 2B — Deadbolt Release** | `391794__alexbuk__metal-sfx-foley-metal-slide-clunk-and-clink-door-bolt.wav` | `alexbuk` | https://freesound.org/people/alexbuk/sounds/391794/ | 48 kHz, 24-bit PCM, mono (57.357s) | `4.462s – 4.506s` (`44.0 ms`; peak `4.4708s`, 0 clipped samples, primary resonance `1172 Hz`) |
| **Stem 3 — Armored Door Glide** | `509464__c-v__file-cabinet-open-and-close.wav` | `c-v` | https://freesound.org/people/c-v/sounds/509464/ | 48 kHz, 24-bit PCM, stereo (14.042s) | `4.294s – 5.069s` (Cycle 2 opening bearing rail glide; all 4 closing slams at `1.97s`, `5.38s`, `8.79s`, `12.20s` strictly rejected; Variant B trims `4.294s – 5.017s`) |

## Active Master (`vault-unlock.mp3` — Variant A: `A_signature_balanced.mp3`)

- **Format**: 48 kHz, mono, 128 kbps CBR MP3 (`libmp3lame`), synced to `UNLOCK_DURATION_SEC = 2.28` in `OneWayChamber3D.tsx`.
- **Master timeline**:
  - `0.000s – 0.359s`: Pure silence (vault glides toward center; key approaches).
  - `0.359s – 0.540s`: Stem 1 key-seat (`-2.0 st`, HPF 90 Hz 24 dB/oct, LPF 7.6 kHz, peak `-10.0 dBFS` pre-master, seat transient anchored at **`0.510s`**).
  - `0.540s – 0.602s`: Pure micro-pause separating insertion from rotation.
  - `0.602s – 0.911s`: Stem 2A lock-cylinder turn — 3 discrete detents (`-4.5 st`, HPF 110 Hz, LPF 4.9 kHz 24 dB/oct, peaks at `0.616s` / `0.721s` / `0.815s`, ramped `-10.5` / `-9.0` / `-8.0 dBFS` pre-master).
  - `0.945s – 1.028s`: Stem 2B deadbolt release (`-11.0 st`, HPF 80 Hz 24 dB/oct, warm EQ +6 dB @ 250 Hz / +3.5 dB @ 440 Hz, LPF 3.0 kHz 24 dB/oct, peak **`0.962s`**, `-4.5 dBFS` pre-master).
  - `1.100s – 1.970s`: Stem 3 armored door glide (`-2.0 st`, HPF 68 Hz 24 dB/oct, EQ +1.5 dB @ 220 Hz / +2.5 dB @ 780 Hz, LPF 4.2 kHz 24 dB/oct, 220 ms cushioned `qsin` fade-out, peak `-7.0 dBFS` pre-master).
  - `1.970s – 2.280s`: Clean decay to `-inf dB` before `2.250s` (`qsin` master tail fade `2.160s – 2.250s`), matching the veil dissolve (`2.006s – 2.234s`) and `onComplete` (`2.257s`).
- **Master gain**: Clean linear gain `+2.30 dB` (zero limiting), preserving exact inter-stem hierarchy while landing master peak at `-2.20 dBFS` (WAV) / `-2.60 dBFS` (MP3).
