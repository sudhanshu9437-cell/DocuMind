import { APP_NAME } from "@documind/config/web";
import type { Metadata } from "next";
import { Logo } from "@/components/logo";

export const metadata: Metadata = { title: "Your data" };

const SECTIONS = [
  {
    title: "What we keep",
    text: "Your email address and username, your password in a scrambled form that we cannot read, the files you add, the text and facts we find in them, your reminders, your chats and your friend list. We use them only to run this app for you. There are no ads and we do not sell data.",
  },
  {
    title: "Logging in with Google",
    text: "This is optional. If you use it, Google knows that you log in here and gives us your name and email address. We cannot open your Gmail, Drive or anything else in your Google account.",
  },
  {
    title: "ID numbers",
    text: "Aadhaar and PAN numbers, and account and policy numbers we recognise, are shown as their last 4 characters in the text and facts of a document. The full number is stored encrypted, so that Ask can tell it to you. It is never shown to people you share a document with, but they can see what is printed on the page. Bank card numbers are not stored. A number written in an unusual way can be missed.",
  },
  {
    title: "AI service",
    text: "The app can read documents with simple rules on its own server, or with Google’s Gemini service. The window where you add a document says which one is on. With Gemini, the text of your documents, the facts found in them and your questions are sent to Google. Aadhaar, PAN, passport and voter ID numbers are hidden in that text, and a question that only asks for an ID number is answered without Google. For photos and scans the picture itself is sent, so any ID number in the picture is visible to Google.",
  },
  {
    title: "Asking by voice",
    text: "If you use the microphone, your browser turns your speech into text. Many browsers, such as Chrome and Edge, send the sound to their maker for this. We only receive the text. Answers are read aloud on your own device.",
  },
  {
    title: "Who can see your documents",
    text: "Only your account can open them in the app, unless you share one. The person you share a document with sees your name and username, but not your email address. They see the document, its original file and the facts found in it, and can download it or save their own copy, which stays with them when you stop sharing. If you share with an email address, we keep that address until you stop sharing or delete the document. If you send a document with WhatsApp, the original file leaves this app, and WhatsApp and the person you send it to have it from then on. Links to files stop working after 5 minutes. The person who runs this server can technically reach stored data.",
  },
  {
    title: "Who can find you",
    text: "Anyone who is logged in can find you by your name or username and add you as a friend. They see your name and username, never your email address. You are told when someone adds you and can add them back or skip. Being friends does not show anyone your documents. You can change your name and username in your profile.",
  },
  {
    title: "Mistakes",
    text: "Reading by software goes wrong sometimes. Always check dates and amounts against your paper. This app does not give legal, medical or financial advice.",
  },
  {
    title: "Download and delete",
    text: "In Settings you can download everything or delete your account. Deleting removes your files and data from the app. Copies in server backups disappear when those backups expire.",
  },
];

export default function PrivacyPage() {
  return (
    <main className="mx-auto max-w-2xl px-5 py-4 pb-16">
      <Logo />
      <h1 className="mt-8 text-4xl font-semibold">How {APP_NAME} handles your data</h1>
      {SECTIONS.map(({ title, text }) => (
        <section key={title} className="mt-8">
          <h2 className="text-2xl font-semibold">{title}</h2>
          <p className="mt-1 text-lg">{text}</p>
        </section>
      ))}
    </main>
  );
}
