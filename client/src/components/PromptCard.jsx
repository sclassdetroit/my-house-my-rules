import Card from "./Card.jsx";

export default function PromptCard({ prompt, onMenu, hiddenByYou }) {
  return <Card type="prompt" text={prompt?.text || "Waiting for the next house prompt..."} onMenu={prompt ? onMenu : undefined} hiddenByYou={hiddenByYou} />;
}
