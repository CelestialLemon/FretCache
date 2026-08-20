"use client";

import { useEffect, useRef, useState } from "react";

type ActiveTool = "metronome" | "tuner" | null;
type TunerStatus = "idle" | "requesting" | "listening" | "error";

type PitchReading = {
  frequency: number;
  note: string;
  octave: number;
  cents: number;
};

const NOTE_NAMES = ["C", "C♯", "D", "D♯", "E", "F", "F♯", "G", "G♯", "A", "A♯", "B"];
const GUITAR_STRINGS = [
  { note: "E", octave: 2, label: "6" },
  { note: "A", octave: 2, label: "5" },
  { note: "D", octave: 3, label: "4" },
  { note: "G", octave: 3, label: "3" },
  { note: "B", octave: 3, label: "2" },
  { note: "E", octave: 4, label: "1" },
];

function pitchFromBuffer(buffer: Float32Array, sampleRate: number) {
  const size = Math.min(buffer.length, 2048);
  let mean = 0;
  let squareSum = 0;

  for (let index = 0; index < size; index += 1) mean += buffer[index];
  mean /= size;
  for (let index = 0; index < size; index += 1) {
    const sample = buffer[index] - mean;
    squareSum += sample * sample;
  }
  if (Math.sqrt(squareSum / size) < 0.012) return null;

  const minLag = Math.floor(sampleRate / 1000);
  const maxLag = Math.min(Math.floor(sampleRate / 70), size - 2);
  const correlations = new Float32Array(maxLag + 1);
  let strongest = 0;
  let strongestLag = -1;

  for (let lag = minLag; lag <= maxLag; lag += 1) {
    let product = 0;
    let energyA = 0;
    let energyB = 0;
    const limit = size - lag;
    for (let index = 0; index < limit; index += 1) {
      const first = buffer[index] - mean;
      const second = buffer[index + lag] - mean;
      product += first * second;
      energyA += first * first;
      energyB += second * second;
    }
    const correlation = product / Math.sqrt(energyA * energyB || 1);
    correlations[lag] = correlation;
    if (correlation > strongest) {
      strongest = correlation;
      strongestLag = lag;
    }
  }

  if (strongestLag < 0 || strongest < 0.72) return null;

  let selectedLag = strongestLag;
  const earlyPeakThreshold = Math.max(0.78, strongest * 0.9);
  for (let lag = minLag + 1; lag < strongestLag; lag += 1) {
    if (
      correlations[lag] >= earlyPeakThreshold
      && correlations[lag] > correlations[lag - 1]
      && correlations[lag] >= correlations[lag + 1]
    ) {
      selectedLag = lag;
      break;
    }
  }

  const before = correlations[selectedLag - 1] ?? correlations[selectedLag];
  const peak = correlations[selectedLag];
  const after = correlations[selectedLag + 1] ?? correlations[selectedLag];
  const denominator = before - (2 * peak) + after;
  const adjustment = denominator === 0 ? 0 : 0.5 * (before - after) / denominator;
  return sampleRate / (selectedLag + adjustment);
}

function readingFromFrequency(frequency: number): PitchReading {
  const midi = Math.round(69 + (12 * Math.log2(frequency / 440)));
  const exactMidi = 69 + (12 * Math.log2(frequency / 440));
  return {
    frequency,
    note: NOTE_NAMES[((midi % 12) + 12) % 12],
    octave: Math.floor(midi / 12) - 1,
    cents: Math.round((exactMidi - midi) * 100),
  };
}

export default function PracticeTools() {
  const [activeTool, setActiveTool] = useState<ActiveTool>(null);
  const [bpm, setBpm] = useState(80);
  const [beatsPerMeasure, setBeatsPerMeasure] = useState(4);
  const [metronomeRunning, setMetronomeRunning] = useState(false);
  const [currentBeat, setCurrentBeat] = useState(0);
  const [tunerStatus, setTunerStatus] = useState<TunerStatus>("idle");
  const [tunerError, setTunerError] = useState("");
  const [reading, setReading] = useState<PitchReading | null>(null);

  const metronomeContext = useRef<AudioContext | null>(null);
  const tapTimes = useRef<number[]>([]);
  const tunerContext = useRef<AudioContext | null>(null);
  const tunerStream = useRef<MediaStream | null>(null);
  const tunerAnimation = useRef<number | null>(null);
  const lastPitchUpdate = useRef(0);

  useEffect(() => {
    if (!metronomeRunning) return;

    const context = metronomeContext.current ?? new AudioContext();
    metronomeContext.current = context;
    void context.resume();
    let nextNoteTime = context.currentTime + 0.05;
    let beat = 0;
    const visualTimers: number[] = [];

    function scheduleClick(time: number, scheduledBeat: number) {
      const oscillator = context.createOscillator();
      const gain = context.createGain();
      oscillator.frequency.value = scheduledBeat === 0 ? 1320 : 940;
      gain.gain.setValueAtTime(scheduledBeat === 0 ? 0.22 : 0.13, time);
      gain.gain.exponentialRampToValueAtTime(0.001, time + 0.045);
      oscillator.connect(gain);
      gain.connect(context.destination);
      oscillator.start(time);
      oscillator.stop(time + 0.05);

      visualTimers.push(window.setTimeout(
        () => setCurrentBeat(scheduledBeat),
        Math.max(0, (time - context.currentTime) * 1000),
      ));
    }

    const scheduler = window.setInterval(() => {
      while (nextNoteTime < context.currentTime + 0.12) {
        scheduleClick(nextNoteTime, beat);
        nextNoteTime += 60 / bpm;
        beat = (beat + 1) % beatsPerMeasure;
      }
    }, 25);

    return () => {
      window.clearInterval(scheduler);
      visualTimers.forEach((timer) => window.clearTimeout(timer));
    };
  }, [metronomeRunning, bpm, beatsPerMeasure]);

  useEffect(() => () => {
    if (tunerAnimation.current !== null) cancelAnimationFrame(tunerAnimation.current);
    tunerStream.current?.getTracks().forEach((track) => track.stop());
    void tunerContext.current?.close();
    void metronomeContext.current?.close();
  }, []);

  function updateBpm(value: number) {
    setBpm(Math.min(240, Math.max(40, Math.round(value))));
  }

  function tapTempo() {
    const now = performance.now();
    const recent = tapTimes.current.filter((time) => now - time < 2400);
    recent.push(now);
    tapTimes.current = recent.slice(-6);
    if (tapTimes.current.length < 2) return;

    const intervals = tapTimes.current.slice(1).map((time, index) => time - tapTimes.current[index]);
    const average = intervals.reduce((sum, interval) => sum + interval, 0) / intervals.length;
    updateBpm(60000 / average);
  }

  function stopTuner(nextStatus: TunerStatus = "idle") {
    if (tunerAnimation.current !== null) cancelAnimationFrame(tunerAnimation.current);
    tunerAnimation.current = null;
    tunerStream.current?.getTracks().forEach((track) => track.stop());
    tunerStream.current = null;
    if (tunerContext.current) void tunerContext.current.close();
    tunerContext.current = null;
    setReading(null);
    setTunerStatus(nextStatus);
  }

  async function startTuner() {
    if (!navigator.mediaDevices?.getUserMedia) {
      setTunerError("Microphone access is not available in this browser.");
      setTunerStatus("error");
      return;
    }

    setTunerStatus("requesting");
    setTunerError("");
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: false, autoGainControl: false, noiseSuppression: false },
      });
      const context = new AudioContext();
      const source = context.createMediaStreamSource(stream);
      const analyser = context.createAnalyser();
      analyser.fftSize = 4096;
      analyser.smoothingTimeConstant = 0;
      source.connect(analyser);

      tunerStream.current = stream;
      tunerContext.current = context;
      const buffer = new Float32Array(analyser.fftSize);
      setTunerStatus("listening");

      function listen(timestamp: number) {
        if (timestamp - lastPitchUpdate.current > 70) {
          analyser.getFloatTimeDomainData(buffer);
          const frequency = pitchFromBuffer(buffer, context.sampleRate);
          setReading(frequency ? readingFromFrequency(frequency) : null);
          lastPitchUpdate.current = timestamp;
        }
        tunerAnimation.current = requestAnimationFrame(listen);
      }
      tunerAnimation.current = requestAnimationFrame(listen);
    } catch {
      setTunerError("Microphone access was blocked. Allow it in your browser settings and try again.");
      stopTuner("error");
    }
  }

  function closeTool() {
    setMetronomeRunning(false);
    setCurrentBeat(0);
    stopTuner();
    setActiveTool(null);
  }

  function toggleMetronome() {
    if (metronomeRunning) setCurrentBeat(0);
    setMetronomeRunning((running) => !running);
  }

  const cents = reading?.cents ?? 0;
  const inTune = reading !== null && Math.abs(cents) <= 5;
  const direction = cents < -5 ? "Tune up" : cents > 5 ? "Tune down" : "In tune";

  return (
    <section className="practice-tools" aria-labelledby="practice-tools-title">
      <div className="section-heading tools-heading">
        <div>
          <p className="section-kicker">PRACTICE UTILITIES</p>
          <h2 id="practice-tools-title">Tune in. Lock on.</h2>
        </div>
        <p>Two fewer excuses. Tragic, really.</p>
      </div>

      <div className="tool-launcher-grid">
        <button className="tool-launcher metronome-launcher" type="button" onClick={() => setActiveTool("metronome")}>
          <span className="tool-icon metronome-icon" aria-hidden="true"><i /></span>
          <span className="tool-launcher-copy">
            <small>TIMEKEEPER</small>
            <strong>Metronome</strong>
            <span>{bpm} BPM · {beatsPerMeasure}/4</span>
          </span>
          <span className="tool-arrow" aria-hidden="true">↗</span>
        </button>
        <button className="tool-launcher tuner-launcher" type="button" onClick={() => setActiveTool("tuner")}>
          <span className="tool-icon tuner-icon" aria-hidden="true">A</span>
          <span className="tool-launcher-copy">
            <small>CHROMATIC</small>
            <strong>Guitar tuner</strong>
            <span>Standard tuning · A4 440 Hz</span>
          </span>
          <span className="tool-arrow" aria-hidden="true">↗</span>
        </button>
      </div>

      {activeTool && (
        <div className="tool-backdrop" role="presentation" onMouseDown={(event) => event.target === event.currentTarget && closeTool()}>
          <section className={`tool-panel ${activeTool}-panel`} role="dialog" aria-modal="true" aria-labelledby={`${activeTool}-title`}>
            <div className="tool-panel-top">
              <div>
                <p className="section-kicker">{activeTool === "metronome" ? "TIMEKEEPER" : "CHROMATIC TUNER"}</p>
                <h2 id={`${activeTool}-title`}>{activeTool === "metronome" ? "Metronome" : "Guitar tuner"}</h2>
              </div>
              <button type="button" onClick={closeTool} aria-label={`Close ${activeTool}`}>×</button>
            </div>

            {activeTool === "metronome" ? (
              <div className="metronome-workspace">
                <div className={`metronome-visual ${metronomeRunning ? "is-running" : ""}`} aria-hidden="true">
                  <div className="tempo-halo" />
                  <div className="pendulum" style={{ animationDuration: `${60 / bpm}s` }}><span /></div>
                  <div className="beat-row">
                    {Array.from({ length: beatsPerMeasure }, (_, beat) => (
                      <i className={metronomeRunning && beat === currentBeat ? "active" : ""} key={beat} />
                    ))}
                  </div>
                </div>

                <div className="tempo-readout">
                  <button type="button" onClick={() => updateBpm(bpm - 1)} aria-label="Decrease tempo">−</button>
                  <label>
                    <span className="tempo-number">{bpm}</span>
                    <span className="tempo-unit">BPM</span>
                    <input type="range" min="40" max="240" value={bpm} onChange={(event) => updateBpm(Number(event.target.value))} aria-label="Tempo" />
                  </label>
                  <button type="button" onClick={() => updateBpm(bpm + 1)} aria-label="Increase tempo">＋</button>
                </div>

                <div className="meter-controls" aria-label="Time signature">
                  {[3, 4, 6].map((beats) => (
                    <button className={beatsPerMeasure === beats ? "active" : ""} type="button" key={beats} onClick={() => setBeatsPerMeasure(beats)}>
                      {beats}/{beats === 6 ? 8 : 4}
                    </button>
                  ))}
                </div>

                <div className="tool-primary-actions">
                  <button className="tap-button" type="button" onClick={tapTempo}>Tap tempo</button>
                  <button className={`play-button ${metronomeRunning ? "active" : ""}`} type="button" onClick={toggleMetronome}>
                    <span aria-hidden="true">{metronomeRunning ? "■" : "▶"}</span>
                    {metronomeRunning ? "Stop" : "Start"}
                  </button>
                </div>
              </div>
            ) : (
              <div className="tuner-workspace">
                <div className={`tuner-gauge ${inTune ? "in-tune" : ""}`}>
                  <div className="gauge-scale" aria-hidden="true">
                    <span>−50</span><i /><i /><i className="target" /><i /><i /><span>+50</span>
                    <b style={{ left: `${Math.min(100, Math.max(0, 50 + cents))}%` }} />
                  </div>
                  <div className="note-readout" aria-live="polite">
                    {reading ? (
                      <>
                        <span className="detected-note">{reading.note}<small>{reading.octave}</small></span>
                        <strong>{direction}</strong>
                        <span className="frequency">{reading.frequency.toFixed(1)} Hz · {cents > 0 ? "+" : ""}{cents} cents</span>
                      </>
                    ) : (
                      <>
                        <span className="detected-note idle-note">—</span>
                        <strong>{tunerStatus === "listening" ? "Play one string" : "Ready when you are"}</strong>
                        <span className="frequency">{tunerStatus === "listening" ? "Listening for a clear note" : "Microphone stays off until you tap start"}</span>
                      </>
                    )}
                  </div>
                </div>

                <div className="string-reference" aria-label="Standard guitar tuning">
                  {GUITAR_STRINGS.map((string) => {
                    const active = reading?.note === string.note && reading.octave === string.octave;
                    return (
                      <div className={active ? "active" : ""} key={`${string.note}${string.octave}`}>
                        <small>{string.label}</small>
                        <strong>{string.note}</strong>
                        <span>{string.octave}</span>
                      </div>
                    );
                  })}
                </div>

                {tunerStatus === "error" && <p className="tuner-error" role="alert">{tunerError}</p>}
                <button
                  className={`listen-button ${tunerStatus === "listening" ? "active" : ""}`}
                  type="button"
                  disabled={tunerStatus === "requesting"}
                  onClick={tunerStatus === "listening" ? () => stopTuner() : startTuner}
                >
                  <span aria-hidden="true">{tunerStatus === "listening" ? "■" : "●"}</span>
                  {tunerStatus === "requesting" ? "Requesting microphone…" : tunerStatus === "listening" ? "Stop listening" : "Start tuning"}
                </button>
                <p className="privacy-note">Audio is analyzed on this device. Nothing is recorded or uploaded.</p>
              </div>
            )}
          </section>
        </div>
      )}
    </section>
  );
}
