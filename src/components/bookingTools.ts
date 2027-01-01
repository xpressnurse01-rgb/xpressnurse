import { useEffect, useRef, useState } from 'react';
import type { ServiceItem } from '../types';

interface Recognition {
  lang: string;
  start(): void;
  abort(): void;
  onresult: (event: {results: ArrayLike<ArrayLike<{transcript:string}>>}) => void;
  onerror: () => void;
  onend: () => void;
}
type Constructor = new () => Recognition;

export function useVoiceAddress(language:string, active:boolean, update:(text:string)=>void) {
  const browser = window as Window & {SpeechRecognition?:Constructor; webkitSpeechRecognition?:Constructor};
  const Engine = browser.SpeechRecognition || browser.webkitSpeechRecognition;
  const session = useRef<Recognition | null>(null);
  const [listening, setListening] = useState(false);
  const [failed, setFailed] = useState(false);
  function stop() {
    const previous = session.current;
    session.current = null;
    previous?.abort();
    setListening(false);
  }
  useEffect(() => {
    setListening(false);
    setFailed(false);
    return () => {
      const previous = session.current;
      session.current = null;
      previous?.abort();
    };
  }, [language, active]);
  function start() {
    if (!Engine || !active) return;
    if (session.current) return stop();
    const speech = new Engine();
    session.current = speech;
    speech.lang = language + '-IN';
    speech.onresult = event => {
      if (session.current === speech) update(event.results[0][0].transcript);
    };
    speech.onerror = () => {
      if (session.current === speech) { setFailed(true); stop(); }
    };
    speech.onend = () => {
      if (session.current === speech) { session.current=null; setListening(false); }
    };
    setFailed(false);
    setListening(true);
    try { speech.start(); } catch { speech.onerror(); }
  }
  return {supported: Boolean(Engine), listening, failed, start};
}

const names: [RegExp,string,string][] = [
  [/multiple visits/i,'एंटीबायोटिक ड्रिप (कई बार)','యాంటీబయాటిక్ డ్రిప్ (పలుసార్లు)'],
  [/infusion|saline/i,'आईवी ड्रिप','ఐవీ డ్రిప్'],
  [/injection/i,'इंजेक्शन','ఇంజెక్షన్'],
  [/vitals/i,'स्वास्थ्य जाँच','ఆరోగ్య తనిఖీ'],
  [/suture|staple/i,'टाँके निकालना','కుట్లు తొలగించడం'],
  [/catheter removal/i,'कैथेटर निकालना','కాథెటర్ తొలగించడం'],
  [/catheter/i,'कैथेटर बदलना','కాథెటర్ మార్చడం'],
  [/ryles|nasogastric/i,'फीडिंग ट्यूब बदलना','ఫీడింగ్ ట్యూబ్ మార్చడం'],
  [/doctor/i,'ऑनलाइन डॉक्टर परामर्श','ఆన్‌లైన్ డాక్టర్ సలహా'],
  [/wound/i,'घाव की ड्रेसिंग','గాయం డ్రెస్సింగ్'],
  [/lab/i,'लैब सैंपल संग्रह','ల్యాబ్ నమూనా సేకరణ']
];
export function translatedService(service:ServiceItem, language:string) {
  const entry = names.find(([pattern]) => pattern.test(service.title));
  return entry && language !== 'en' ? entry[language === 'hi' ? 1 : 2] : service.title;
}
