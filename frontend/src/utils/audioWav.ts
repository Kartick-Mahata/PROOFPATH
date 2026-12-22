export const TARGET_WAV_SAMPLE_RATE = 16000;

export function concatFloat32Chunks(chunks: readonly Float32Array[]): Float32Array {
  let totalLength = 0;
  for (const chunk of chunks) {
    totalLength += chunk.length;
  }
  const combined = new Float32Array(totalLength);
  let offset = 0;
  for (const chunk of chunks) {
    combined.set(chunk, offset);
    offset += chunk.length;
  }
  return combined;
}

export function downsampleTo16kHz(
  samples: Float32Array,
  inputSampleRate: number,
  targetSampleRate: number = TARGET_WAV_SAMPLE_RATE,
): Float32Array {
  if (samples.length === 0) {
    return new Float32Array(0);
  }
  if (!Number.isFinite(inputSampleRate) || inputSampleRate <= 0 || inputSampleRate === targetSampleRate) {
    return samples;
  }

  const ratio = inputSampleRate / targetSampleRate;
  const outputLength = Math.max(1, Math.round(samples.length / ratio));
  const result = new Float32Array(outputLength);

  for (let i = 0; i < outputLength; i++) {
    const srcPos = i * ratio;
    const leftIdx = Math.floor(srcPos);
    const rightIdx = Math.min(samples.length - 1, leftIdx + 1);
    const frac = srcPos - leftIdx;
    result[i] = samples[leftIdx] * (1 - frac) + samples[rightIdx] * frac;
  }
  return result;
}

export function encodePcm16MonoWav(
  samples: Float32Array,
  sampleRate: number = TARGET_WAV_SAMPLE_RATE,
): Uint8Array {
  const numSamples = samples.length;
  const dataByteLength = numSamples * 2;
  const buffer = new ArrayBuffer(44 + dataByteLength);
  const view = new DataView(buffer);

  const writeAscii = (offset: number, value: string): void => {
    for (let i = 0; i < value.length; i++) {
      view.setUint8(offset + i, value.charCodeAt(i));
    }
  };

  // Standard 44-byte RIFF/WAVE PCM header (mono 16-bit)
  writeAscii(0, "RIFF");
  view.setUint32(4, 36 + dataByteLength, true);
  writeAscii(8, "WAVE");
  writeAscii(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); // PCM format = 1
  view.setUint16(22, 1, true); // Mono = 1 channel
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true); // Byte rate = sampleRate * channels * bytesPerSample
  view.setUint16(32, 2, true); // Block align = channels * bytesPerSample
  view.setUint16(34, 16, true); // Bits per sample
  writeAscii(36, "data");
  view.setUint32(40, dataByteLength, true);

  let writeOffset = 44;
  for (let i = 0; i < numSamples; i++) {
    const clamped = Math.max(-1, Math.min(1, samples[i]));
    const pcmSample = clamped < 0 ? Math.round(clamped * 32768) : Math.round(clamped * 32767);
    view.setInt16(writeOffset, pcmSample, true);
    writeOffset += 2;
  }

  return new Uint8Array(buffer);
}

export function createWavFileFromChunks(
  chunks: readonly Float32Array[],
  inputSampleRate: number,
  filename: string = `field_voice_${Date.now()}.wav`,
): File {
  const merged = concatFloat32Chunks(chunks);
  const resampled = downsampleTo16kHz(merged, inputSampleRate, TARGET_WAV_SAMPLE_RATE);
  const wavBytes = encodePcm16MonoWav(resampled, TARGET_WAV_SAMPLE_RATE);
  const safeBuffer = wavBytes.buffer.slice(
    wavBytes.byteOffset,
    wavBytes.byteOffset + wavBytes.byteLength,
  ) as ArrayBuffer;
  return new File([safeBuffer], filename, { type: "audio/wav" });
}
