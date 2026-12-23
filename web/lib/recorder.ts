/**
 * Records the piano, and the player's voice if they want it, to an audio file.
 *
 * The voice goes only to the file, never back out of the speaker, so it cannot
 * howl. The microphone is open only while recording.
 */
export const MAX_SECONDS = 180;

/** iPhones can't open WebM, so prefer AAC and turn WebM into WAV when saving. */
const FORMATS = ["audio/mp4;codecs=mp4a.40.2", "audio/webm;codecs=opus", "audio/mp4", "audio/ogg;codecs=opus"];
export const canRecord = () => typeof MediaRecorder !== "undefined" && FORMATS.some((f) => MediaRecorder.isTypeSupported(f));

export type MicProblem = "blocked" | "missing";
type Nav = Navigator & { audioSession?: { type: string } };

export class Recorder {
  private ctx: AudioContext;
  private source: AudioNode;
  private mix: MediaStreamAudioDestinationNode | null = null;
  private media: MediaRecorder | null = null;
  private mic: MediaStream | null = null;
  private voice: AudioNode[] = [];
  private chunks: Blob[] = [];

  constructor(ctx: AudioContext, source: AudioNode) {
    this.ctx = ctx;
    this.source = source;
  }

  /** Returns a problem if the microphone could not be opened; nothing is recorded in that case. */
  async start(withVoice: boolean): Promise<MicProblem | null> {
    const { ctx } = this;
    this.mix = ctx.createMediaStreamDestination();
    if (withVoice) {
      const problem = await this.openMic(this.mix);
      if (problem) {
        this.close();
        return problem;
      }
    }
    this.source.connect(this.mix);
    this.chunks = [];
    this.media = new MediaRecorder(this.mix.stream, {
      mimeType: FORMATS.find((f) => MediaRecorder.isTypeSupported(f)),
      audioBitsPerSecond: 160000,
    });
    this.media.ondataavailable = (e) => e.data.size && this.chunks.push(e.data);
    this.media.start(1000);
    return null;
  }

  private async openMic(to: AudioNode): Promise<MicProblem | null> {
    const session = (navigator as Nav).audioSession;
    try {
      if (session) session.type = "play-and-record";
      // Echo cancellation keeps the speaker's piano out of the voice track.
      this.mic = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: false },
      });
    } catch (e) {
      return (e as Error).name === "NotAllowedError" ? "blocked" : "missing";
    }
    const input = this.ctx.createMediaStreamSource(this.mic);
    const rumble = this.ctx.createBiquadFilter();
    rumble.type = "highpass";
    rumble.frequency.value = 90;
    const level = this.ctx.createGain();
    level.gain.value = 1.3;
    input.connect(rumble).connect(level).connect(to);
    this.voice = [input, rumble, level];
    return null;
  }

  async stop(): Promise<Blob> {
    const media = this.media!;
    const done = new Promise((ok) => media.addEventListener("stop", ok, { once: true }));
    if (media.state !== "inactive") {
      media.stop();
      await done;
    }
    this.close();
    return new Blob(this.chunks, { type: media.mimeType.split(";")[0] });
  }

  private close() {
    if (this.mix) {
      try {
        this.source.disconnect(this.mix);
      } catch {
        // was never connected
      }
    }
    this.voice.forEach((n) => n.disconnect());
    this.voice = [];
    this.mic?.getTracks().forEach((t) => t.stop());
    this.mic = null;
    this.mix = null;
    this.media = null;
    // Back to full-quality playback on iPhone.
    const session = (navigator as Nav).audioSession;
    if (session) session.type = "playback";
  }
}

/** A file any phone can open. */
export async function toFile(blob: Blob, name: string): Promise<File> {
  if (blob.type === "audio/mp4") return new File([blob], `${name}.m4a`, { type: "audio/mp4" });
  const audio = await new OfflineAudioContext(2, 1, 44100).decodeAudioData(await blob.arrayBuffer());
  return new File([encodeWav([audio.getChannelData(0), audio.getChannelData(audio.numberOfChannels - 1)], 44100)], `${name}.wav`, { type: "audio/wav" });
}

export function encodeWav([left, right]: Float32Array[], rate: number): ArrayBuffer {
  const buf = new ArrayBuffer(44 + left.length * 4);
  const v = new DataView(buf);
  const text = (at: number, s: string) => [...s].forEach((c, i) => v.setUint8(at + i, c.charCodeAt(0)));
  text(0, "RIFF");
  v.setUint32(4, 36 + left.length * 4, true);
  text(8, "WAVEfmt ");
  v.setUint32(16, 16, true);
  v.setUint16(20, 1, true);
  v.setUint16(22, 2, true);
  v.setUint32(24, rate, true);
  v.setUint32(28, rate * 4, true);
  v.setUint16(32, 4, true);
  v.setUint16(34, 16, true);
  text(36, "data");
  v.setUint32(40, left.length * 4, true);
  const pcm = (x: number) => Math.max(-1, Math.min(1, x)) * 32767;
  for (let i = 0; i < left.length; i++) {
    v.setInt16(44 + i * 4, pcm(left[i]), true);
    v.setInt16(46 + i * 4, pcm(right[i]), true);
  }
  return buf;
}
