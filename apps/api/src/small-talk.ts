import { detectLanguage, type Language } from "@documind/shared";

const GREETING =
  /^(hi+|hello|hey|namaste|namaskar?|good (morning|afternoon|evening)|नमस्ते|नमस्कार|ନମସ୍କାର)$/i;
const THANKS =
  /^(thanks?( you)?( so much| a lot)?|ok(ay)?( thanks?| thank you)?|great|धन्यवाद|शुक्रिया|ଧନ୍ୟବାଦ)$/i;
const HELP =
  /^(help|who are you|what can (you|i) (do|ask)( here)?|how (do|does) (you|this) work)$/i;

const REPLIES: Record<
  "greeting" | "thanks" | "help",
  Partial<Record<Language, string>> & { en: string }
> = {
  greeting: {
    en: "Hello! Ask me anything about your family’s documents, such as an ID number, a due date or what a policy covers.",
    hi: "नमस्ते! अपने परिवार के दस्तावेज़ों के बारे में कुछ भी पूछें, जैसे कोई नंबर, आख़िरी तारीख़ या पॉलिसी की जानकारी।",
    or: "ନମସ୍କାର! ଆପଣଙ୍କ ପରିବାରର ଦଲିଲ ବିଷୟରେ ଯାହା ଚାହାଁନ୍ତି ପଚାରନ୍ତୁ, ଯେପରି ନମ୍ବର, ଶେଷ ତାରିଖ କିମ୍ବା ପଲିସି।",
  },
  thanks: {
    en: "You’re welcome. Ask me whenever you need something from your documents.",
    hi: "आपका स्वागत है। जब भी ज़रूरत हो, पूछें।",
    or: "ସ୍ୱାଗତ। ଯେତେବେଳେ ଦରକାର, ପଚାରନ୍ତୁ।",
  },
  help: {
    en: "I read the documents you add and answer from them:\n- **Numbers**: “What is Papa’s PAN number?”\n- **Dates and amounts**: “When is the electricity bill due?”\n- **Details**: “What does the health insurance cover?”\n- **Finding papers**: “Show me Maa’s marksheet”\n\nEvery answer comes with its document, so you can check it.",
    hi: "मैं आपके दस्तावेज़ पढ़कर जवाब देता हूँ:\n- **नंबर**: “पापा का PAN नंबर क्या है?”\n- **तारीख़ और रकम**: “बिजली का बिल कब भरना है?”\n- **दस्तावेज़ ढूँढना**: “माँ की marksheet दिखाओ”",
    or: "ମୁଁ ଆପଣଙ୍କ ଦଲିଲ ପଢ଼ି ଉତ୍ତର ଦିଏ:\n- **ନମ୍ବର**: “ବାପାଙ୍କ PAN ନମ୍ବର କ’ଣ?”\n- **ତାରିଖ ଓ ଟଙ୍କା**: “ବିଜୁଳି ବିଲ କେବେ ଦେବାକୁ ହେବ?”",
  },
};

/** A reply to "Hi" or "Thanks", which no document can answer. */
export function smallTalk(text: string): string | null {
  const plain = text
    .replace(/[!.?,।]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  const kind = GREETING.test(plain)
    ? "greeting"
    : THANKS.test(plain)
      ? "thanks"
      : HELP.test(plain)
        ? "help"
        : null;
  return kind && (REPLIES[kind][detectLanguage(plain)] ?? REPLIES[kind].en);
}
