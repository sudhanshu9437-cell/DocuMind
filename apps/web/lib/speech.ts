import type { Language } from "@documind/shared";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";

const LOCALES: Record<Language, string> = { en: "en-IN", hi: "hi-IN", or: "or-IN" };

/** The part of the browser's speech recognition that we use. TypeScript does not know it yet. */
interface Recognition {
  lang: string;
  onresult: ((event: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onerror: ((event: { error: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
}
type RecognitionClass = new () => Recognition;

function recognitionClass() {
  if (typeof window === "undefined") return undefined;
  const w = window as { SpeechRecognition?: RecognitionClass } & {
    webkitSpeechRecognition?: RecognitionClass;
  };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition;
}

/** Turns speech into text. `supported` is false in browsers that cannot do it, such as Firefox. */
export function useDictation(language: Language, onText: (text: string) => void) {
  const active = useRef<Recognition>(null);
  const [listening, setListening] = useState(false);
  const [error, setError] = useState<string>();
  useEffect(() => () => active.current?.abort(), []);

  function toggle() {
    if (listening) return active.current?.stop();
    const Recognition = recognitionClass();
    if (!Recognition) return;
    const recognition = new Recognition();
    recognition.lang = LOCALES[language];
    recognition.onresult = ({ results }) =>
      onText(
        Array.from(results)
          .map((result) => result[0]!.transcript)
          .join(" "),
      );
    recognition.onerror = ({ error: code }) => {
      if (code === "aborted") return;
      setError(
        code === "not-allowed"
          ? "Allow the microphone in your browser to ask by voice."
          : code === "no-speech"
            ? "We did not hear anything. Try again."
            : "Voice typing did not work. Please type your question.",
      );
    };
    recognition.onend = () => setListening(false);
    active.current = recognition;
    setError(undefined);
    setListening(true);
    try {
      recognition.start();
    } catch {
      setListening(false);
    }
  }
  return { supported: Boolean(recognitionClass()), listening, error, toggle };
}

const synth = () => (typeof window === "undefined" ? undefined : window.speechSynthesis);

function subscribeVoices(onChange: () => void) {
  synth()?.addEventListener("voiceschanged", onChange);
  return () => synth()?.removeEventListener("voiceschanged", onChange);
}

/** Reads text aloud. `supported` is false when this device has no voice for the language. */
export function useReadAloud(text: string, language: Language) {
  // Some browser voices send the text to a server. Answers are private, so only use voices that
  // run on the device.
  const find = () =>
    synth()
      ?.getVoices()
      .find((v) => v.localService && v.lang.toLowerCase().startsWith(language));
  const supported = useSyncExternalStore(
    subscribeVoices,
    () => Boolean(find()),
    () => false,
  );
  const [speaking, setSpeaking] = useState(false);
  const speakingNow = useRef(false);
  useEffect(
    () => () => {
      if (speakingNow.current) synth()?.cancel();
    },
    [],
  );

  function done() {
    speakingNow.current = false;
    setSpeaking(false);
  }
  function toggle() {
    synth()?.cancel(); // also stops another answer
    if (speaking) return done();
    const voice = find();
    if (!voice) return;
    const speech = new SpeechSynthesisUtterance(text);
    speech.voice = voice;
    speech.lang = voice.lang;
    speech.onend = done;
    speech.onerror = done;
    speakingNow.current = true;
    setSpeaking(true);
    synth()?.speak(speech);
  }
  return { supported, speaking, toggle };
}
