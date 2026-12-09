export default function RuleBanner({ rule, label }) {
  if (!rule) return null;
  return (
    <div className="rule-banner">
      {label && <small>{label}</small>}
      <strong>{rule.title}</strong>
      <span>{rule.description}</span>
    </div>
  );
}
