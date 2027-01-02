import { useRef, useState } from "react";
import { Pause, Play } from "lucide-react";
import { playTime } from "@/lib/media-text";

// Decoration only: the bars show how far it has played, not the sound itself.
const bars = [
  30, 60, 45, 80, 100, 70, 40, 55, 90, 65, 35, 50, 75, 95, 60, 40, 30, 70, 85,
  50, 45, 65, 35, 55, 25, 40, 60, 30,
];
const speeds = [1, 1.5, 2];

/** As in WhatsApp, only one recording or video plays at a time. */
export function playAlone(playing: HTMLMediaElement) {
  for (const other of document.querySelectorAll<HTMLMediaElement>(
    "audio, video",
  ))
    if (other !== playing) other.pause();
}

/** A voice message or other sound in the chat. */
export function VoicePlayer({
  src,
  label,
  onError,
}: {
  src: string;
  /** What it is, such as "voice message". */
  label: string;
  onError: () => void;
}) {
  const audio = useRef<HTMLAudioElement>(null);
  const [playing, setPlaying] = useState(false);
  const [time, setTime] = useState(0);
  const [length, setLength] = useState(NaN);
  const [speed, setSpeed] = useState(1);
  const total = playTime(length);
  const played = total && length ? time / length : 0;
  return (
    <div className="my-1 flex w-72 max-w-full items-center gap-2.5">
      <audio
        ref={audio}
        src={src}
        preload="metadata"
        onDurationChange={(e) => setLength(e.currentTarget.duration)}
        onTimeUpdate={(e) => setTime(e.currentTarget.currentTime)}
        onPlay={(e) => {
          setPlaying(true);
          playAlone(e.currentTarget);
        }}
        onPause={() => setPlaying(false)}
        onEnded={(e) => {
          e.currentTarget.currentTime = 0;
          setTime(0);
          setPlaying(false);
        }}
        onError={onError}
      />
      <button
        type="button"
        aria-label={`${playing ? "Pause" : "Play"} ${label}`}
        className="grid size-11 shrink-0 cursor-pointer place-items-center rounded-full bg-[#008069] text-white"
        onClick={() => {
          const element = audio.current;
          if (!element) return;
          if (playing) element.pause();
          // A file that cannot play is reported by onError.
          else void element.play().catch(() => {});
        }}
      >
        {playing ? (
          <Pause size={18} className="fill-current" />
        ) : (
          <Play size={18} className="ml-0.5 fill-current" />
        )}
      </button>
      <div className="min-w-0 flex-1">
        <div className="voice-track">
          {bars.map((height, index) => (
            <span
              key={index}
              aria-hidden="true"
              style={{ height: `${height}%` }}
              className={
                index < played * bars.length ? "bg-[#008069]" : "bg-[#b8c2bd]"
              }
            />
          ))}
          <input
            type="range"
            aria-label="Position"
            aria-valuetext={playTime(time)}
            min={0}
            max={total ? length : 0}
            step="any"
            value={time}
            disabled={!total}
            onChange={(e) => {
              const next = Number(e.target.value);
              if (audio.current) audio.current.currentTime = next;
              setTime(next);
            }}
          />
        </div>
        <span className="text-xs text-muted-foreground tabular-nums">
          {playTime(time)}
          {total && ` / ${total}`}
        </span>
      </div>
      <button
        type="button"
        aria-label={`Playback speed ${speed}×`}
        className="min-h-8 w-11 shrink-0 cursor-pointer rounded-full bg-black/5 text-xs font-semibold"
        onClick={() => {
          const next = speeds[(speeds.indexOf(speed) + 1) % speeds.length];
          if (audio.current) audio.current.playbackRate = next;
          setSpeed(next);
        }}
      >
        {speed}×
      </button>
    </div>
  );
}
