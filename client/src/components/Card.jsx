const fallbackLabels = {
  prompt: "My House My Rules",
  answer: "My House My Rules",
  hidden: "My House My Rules"
};

// onMenu adds a small flag button (report / hide). hiddenByYou blanks the text of a card you chose to hide.
export default function Card({ type = "answer", text, selected = false, hidden = false, hiddenByYou = false, onClick, onMenu, children }) {
  const kind = hidden ? "hidden" : type;
  const src = hidden
    ? "/assets/cards/black-logo-card.jpg"
    : type === "prompt"
      ? "/assets/cards/blank-black-card.jpg"
      : "/assets/cards/blank-white-card.jpg";

  const card = (
    <button
      className={`card card-${kind} ${selected ? "selected" : ""} ${hiddenByYou ? "card-muted" : ""}`}
      onClick={onClick}
      type="button"
      disabled={!onClick}
      aria-pressed={selected}
    >
      <img
        src={src}
        alt=""
        onError={(event) => {
          const fallback = type === "answer"
            ? "/assets/cards/placeholder-white-card.svg"
            : "/assets/cards/placeholder-black-card.svg";
          if (event.currentTarget.src.endsWith(fallback)) {
            event.currentTarget.classList.add("missing");
            return;
          }
          event.currentTarget.src = fallback;
        }}
      />
      <span className="card-fallback">{fallbackLabels[kind]}</span>
      {!hidden && <span className="card-text">{hiddenByYou ? "Hidden card" : text}</span>}
      {children}
    </button>
  );

  if (!onMenu || hidden || !text) return card;
  return (
    <div className={`card-wrap card-wrap-${kind}`}>
      {card}
      <button className="card-flag" type="button" aria-label="Report or hide this card" onClick={onMenu}>⚑</button>
    </div>
  );
}
