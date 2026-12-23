"use client";

import { useEffect, useRef, useState } from "react";
import { instrument, type Status, type Take } from "@/lib/instrument";
import { MAX_SECONDS, canRecord } from "@/lib/recorder";
import { canShareFile, saveFile, shareFile, shareLink, tuneLink, type Shared } from "@/lib/share";
import { MAX_LINK_NOTES } from "@/lib/tape";

const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;

export function RecordPanel({ status, say }: { status: Status; say: (r: Shared) => void }) {
  const [voice, setVoice] = useState(false);
  const [able, setAble] = useState(true);
  useEffect(() => setAble(canRecord()), []);

  if (!able) return <p className="note">This browser can’t record. Try Chrome or Safari.</p>;
  if (status.recording === "on") {
    return (
      <button className="button recording" onClick={() => void instrument.stopRecording()}>
        Stop <Clock since={status.recordingSince} />
      </button>
    );
  }
  if (status.recording !== "off") return <p className="note">{status.recording === "saving" ? "Saving…" : "Starting…"}</p>;
  if (status.take) return <TakePanel take={status.take} say={say} />;
  return (
    <>
      <button className="button" disabled={status.load !== "ready"} onClick={() => void instrument.record(voice)}>
        <i className="dot" /> Record
      </button>
      <button className="button" aria-pressed={voice} onClick={() => setVoice(!voice)}>With my voice</button>
      {voice && <p className="note">Headphones give the cleanest sound.</p>}
    </>
  );
}

function Clock({ since }: { since: number }) {
  const [now, setNow] = useState(since);
  useEffect(() => {
    const id = setInterval(() => setNow(performance.now()), 250);
    return () => clearInterval(id);
  }, []);
  const s = Math.min(MAX_SECONDS, Math.max(0, (now - since) / 1000));
  return <time>{clock(s)}</time>;
}

function TakePanel({ take, say }: { take: Take; say: (r: Shared) => void }) {
  const audio = useRef<HTMLAudioElement>(null);
  const [playing, setPlaying] = useState(false);
  const { file, tune } = take;
  const linkable = tune.notes.length > 0 && tune.notes.length <= MAX_LINK_NOTES;
  return (
    <>
      <audio ref={audio} src={take.url} onPlay={() => setPlaying(true)} onPause={() => setPlaying(false)} onEnded={() => setPlaying(false)} />
      <button className="button" onClick={() => (playing ? audio.current!.pause() : void audio.current!.play())}>
        {playing ? "Pause" : `Play ${clock(take.seconds)}`}
      </button>
      {file && canShareFile(file) && <button className="button" onClick={async () => say(await shareFile(file))}>Share</button>}
      <button className="button" disabled={!file} onClick={() => file && say(saveFile(file))}>{file ? "Save" : "Preparing…"}</button>
      {linkable && (
        <button className="button" onClick={async () => say(await shareLink(tuneLink(tune), "I played this for you on Sonic Piano"))}>
          {take.voice ? "Send piano as a link" : "Send as a link"}
        </button>
      )}
      <button className="button" onClick={() => instrument.forgetTake()}>Delete</button>
    </>
  );
}
