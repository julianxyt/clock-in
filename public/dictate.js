// Turns speech into text with the phone's own speech recognition.
const Speech = window.SpeechRecognition ?? window.webkitSpeechRecognition;
export const canDictate = !!Speech;
let active = null;
export function stopDictating() {
  if (!active) return;
  active.cancelled = true; // late results must not land on a shift that has moved on
  active.abort();
}

const PROBLEMS = {
  'not-allowed': 'The microphone is blocked. Allow it in your phone’s settings, or use the mic on your keyboard.',
  'service-not-allowed': 'Dictation is turned off on this phone. Use the mic on your keyboard instead.',
  'audio-capture': 'No microphone found.',
  network: 'Dictation needs a connection right now. Type the title instead.',
  'no-speech': 'Didn’t hear anything. Tap the mic and try again.',
};

// Speaking replaces what is in the box, so a second go fixes a bad first one.
export function dictateInto(button, input, { done, problem }) {
  button.addEventListener('click', () => {
    if (active?.button === button) return active.stop();
    stopDictating();
    const before = input.value, rec = new Speech();
    let heard = '';
    rec.button = button;
    rec.lang = navigator.language;
    rec.interimResults = true;
    const show = on => {
      button.setAttribute('aria-pressed', on);
      button.setAttribute('aria-label', on ? 'Stop dictating' : 'Dictate the title');
      input.placeholder = on ? 'Listening' : '';
    };
    rec.onresult = e => {
      if (rec.cancelled) return;
      heard = Array.from(e.results, r => r[0].transcript).join(' ').replace(/\s+/g, ' ').trim().replace(/\.$/, '');
      heard = (heard.charAt(0).toUpperCase() + heard.slice(1)).slice(0, input.maxLength);
      input.value = heard;
    };
    rec.onerror = e => {
      if (rec.cancelled) return;
      if (!heard) input.value = before;
      if (e.error !== 'aborted') problem(PROBLEMS[e.error] ?? 'Dictation didn’t work. Type the title instead.');
    };
    rec.onend = () => { if (active === rec) active = null; show(false); if (heard && !rec.cancelled) done(heard); };
    active = rec;
    show(true);
    try { rec.start(); } catch { rec.onend(); problem('Dictation didn’t start. Tap the mic and try again.'); }
  });
}
export const isDictating = () => !!active;
